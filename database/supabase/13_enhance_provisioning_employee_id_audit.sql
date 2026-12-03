-- =============================================================================
-- Linaheim IT Helpdesk - Database Migration 13: Complete Account Provisioning,
-- Role Synchronization, Employee ID Assignment & Security Audit Fix
-- File: database/supabase/13_enhance_provisioning_employee_id_audit.sql
--
-- OBJECTIVES:
--   1. Fix fn_profiles_set_employee_id() so initial skeleton rows created by
--      on_auth_user_created receive the correct role prefix (LIN-EMP, LIN-ITS,
--      LIN-ADM, LIN-SADM) when role_id is assigned, while remaining strictly
--      immutable thereafter.
--   2. Fix fn_profiles_before_update() so Admins can assign 'it_support' or
--      'end_user' role_id to newly created skeleton profiles (OLD.role_id IS NULL).
--   3. Enhance admin_complete_user_provisioning() (for Edge Function service_role)
--      to confirm auth.users.email_confirmed_at, assign role_id from public.roles,
--      retrieve employee_id, and write a complete security audit log.
--   4. Upgrade admin_provision_user() into a complete SECURITY DEFINER server-side
--      provisioning RPC so Super Admin and Admin can create accounts even before
--      the Edge Function is deployed via CLI.
--   5. Fix admin_update_user_account() RBAC so Admins can manage IT Support and
--      End-User accounts while preserving Employee ID immutability.
--   6. Reconcile any existing unconfirmed auth.users or NULL role_id profiles.
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- 1. ENHANCE fn_profiles_set_employee_id() FOR SKELETON PROFILE ROLE ASSIGNMENT
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_profiles_set_employee_id()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_role_slug TEXT;
    v_hint_role_slug TEXT;
    v_expected_prefix TEXT;
BEGIN
    v_hint_role_slug := NULLIF(TRIM(COALESCE(current_setting('app.provisioning_role_slug', true), '')), '');

    -- On INSERT: If employee_id is already provided, preserve it; otherwise generate
    IF TG_OP = 'INSERT' THEN
        IF NEW.employee_id IS NULL OR TRIM(NEW.employee_id) = '' THEN
            IF NEW.role_id IS NOT NULL THEN
                SELECT slug::TEXT INTO v_role_slug FROM public.roles WHERE id = NEW.role_id;
            END IF;
            NEW.employee_id := public.fn_generate_employee_id(
                COALESCE(v_role_slug, v_hint_role_slug, 'end_user')
            );
        END IF;
        RETURN NEW;
    END IF;

    -- On UPDATE: Enforce IMMUTABILITY of employee_id once role_id has been established
    IF TG_OP = 'UPDATE' THEN
        IF NEW.role_id IS NOT NULL THEN
            SELECT slug::TEXT INTO v_role_slug FROM public.roles WHERE id = NEW.role_id;
        END IF;

        -- If the row was an unconfigured skeleton (OLD.role_id IS NULL) and is now
        -- receiving a non-end_user role during initial provisioning, ensure its prefix matches
        IF OLD.role_id IS NULL AND NEW.role_id IS NOT NULL AND v_role_slug IS NOT NULL AND v_role_slug <> 'end_user' THEN
            v_expected_prefix := CASE v_role_slug
                WHEN 'super_admin' THEN 'LIN-SADM-'
                WHEN 'admin'       THEN 'LIN-ADM-'
                WHEN 'it_support'  THEN 'LIN-ITS-'
                ELSE 'LIN-EMP-'
            END;

            IF OLD.employee_id IS NULL OR OLD.employee_id NOT LIKE (v_expected_prefix || '%') THEN
                NEW.employee_id := public.fn_generate_employee_id(v_role_slug);
                RETURN NEW;
            END IF;
        END IF;

        -- Strictly preserve existing employee_id on all normal updates
        IF OLD.employee_id IS NOT NULL AND TRIM(OLD.employee_id) <> '' THEN
            NEW.employee_id := OLD.employee_id;
        ELSIF NEW.employee_id IS NULL OR TRIM(NEW.employee_id) = '' THEN
            NEW.employee_id := public.fn_generate_employee_id(
                COALESCE(v_role_slug, v_hint_role_slug, 'end_user')
            );
        END IF;
        RETURN NEW;
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_profiles_set_employee_id ON public.profiles;
CREATE TRIGGER trg_profiles_set_employee_id
BEFORE INSERT OR UPDATE ON public.profiles
FOR EACH ROW
EXECUTE FUNCTION public.fn_profiles_set_employee_id();

-- -----------------------------------------------------------------------------
-- 2. FIX fn_profiles_before_update() TO PERMIT INITIAL ROLE ASSIGNMENT BY ADMIN
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_profiles_before_update()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
    v_caller_id UUID := auth.uid();
    v_caller_role public.app_role;
    v_old_target_role public.app_role;
    v_new_target_role public.app_role;
    v_is_trusted_service BOOLEAN;
    v_remaining_super_admins INT;
BEGIN
    IF NEW.id <> OLD.id THEN
        RAISE EXCEPTION 'Security Violation: Profile ID is immutable.'
            USING ERRCODE = '42501';
    END IF;

    NEW.created_at := OLD.created_at;

    v_is_trusted_service := (
        v_caller_id IS NULL
        AND COALESCE(auth.role(), '') NOT IN ('anon', 'authenticated')
        AND (
            session_user IN ('supabase_auth_admin', 'postgres', 'supabase_admin')
            OR auth.role() = 'service_role'
        )
    );

    IF v_is_trusted_service OR current_setting('app.provisioning_user_id', true) = NEW.id::TEXT THEN
        NEW.updated_at := NOW();
        RETURN NEW;
    END IF;

    v_caller_role := public.current_user_role();
    IF v_caller_role IS NULL THEN
        RAISE EXCEPTION 'Unauthorized: Active authenticated profile required.'
            USING ERRCODE = '42501';
    END IF;

    v_old_target_role := public.role_slug_by_id(OLD.role_id);
    v_new_target_role := public.role_slug_by_id(NEW.role_id);

    IF LOWER(NEW.email) <> LOWER(OLD.email) AND v_caller_role IS DISTINCT FROM 'super_admin' THEN
        RAISE EXCEPTION 'Unauthorized: Corporate email address can only be changed by a Super Admin.'
            USING ERRCODE = '42501';
    END IF;

    IF NEW.role_id IS DISTINCT FROM OLD.role_id THEN
        IF OLD.id = v_caller_id THEN
            RAISE EXCEPTION 'Unauthorized: Users cannot change or elevate their own role'
                USING ERRCODE = '42501';
        END IF;

        IF v_caller_role NOT IN ('super_admin', 'admin') THEN
            RAISE EXCEPTION 'Unauthorized: Only Admins and Super Admins can change user roles'
                USING ERRCODE = '42501';
        END IF;

        IF v_new_target_role = 'super_admin' THEN
            RAISE EXCEPTION 'Forbidden: Cannot promote accounts to Super Admin via standard profile management'
                USING ERRCODE = '42501';
        END IF;

        IF v_caller_role = 'admin' AND (
            (v_old_target_role IS NOT NULL AND v_old_target_role NOT IN ('it_support', 'end_user'))
            OR v_new_target_role IS NULL
            OR v_new_target_role NOT IN ('it_support', 'end_user')
        ) THEN
            RAISE EXCEPTION 'Forbidden: Admins can only manage IT Support and End-User roles'
                USING ERRCODE = '42501';
        END IF;

        IF v_old_target_role = 'super_admin' AND OLD.is_active = TRUE THEN
            SELECT COUNT(*) INTO v_remaining_super_admins
            FROM public.profiles p
            JOIN public.roles r ON r.id = p.role_id
            WHERE r.slug = 'super_admin'
              AND p.is_active = TRUE
              AND p.id <> OLD.id;

            IF v_remaining_super_admins < 1 THEN
                RAISE EXCEPTION 'Forbidden: Cannot demote the last active Super Admin account.'
                    USING ERRCODE = '42501';
            END IF;
        END IF;
    END IF;

    IF (NEW.is_active IS DISTINCT FROM OLD.is_active)
       OR (NEW.department_id IS DISTINCT FROM OLD.department_id)
       OR (NEW.company_id IS DISTINCT FROM OLD.company_id) THEN

        IF v_caller_role NOT IN ('super_admin', 'admin') THEN
            RAISE EXCEPTION 'Unauthorized: Only Admins and Super Admins can modify account status or directory assignment'
                USING ERRCODE = '42501';
        END IF;

        IF v_caller_role = 'admin'
           AND v_old_target_role IS NOT NULL
           AND v_old_target_role NOT IN ('it_support', 'end_user') THEN
            RAISE EXCEPTION 'Forbidden: Admins cannot modify Admin or Super Admin directory settings or status'
                USING ERRCODE = '42501';
        END IF;

        IF NEW.is_active = FALSE AND OLD.is_active = TRUE THEN
            IF OLD.id = v_caller_id THEN
                RAISE EXCEPTION 'Forbidden: You cannot deactivate your own active account.'
                    USING ERRCODE = '42501';
            END IF;

            IF v_old_target_role = 'super_admin' THEN
                SELECT COUNT(*) INTO v_remaining_super_admins
                FROM public.profiles p
                JOIN public.roles r ON r.id = p.role_id
                WHERE r.slug = 'super_admin'
                  AND p.is_active = TRUE
                  AND p.id <> OLD.id;

                IF v_remaining_super_admins < 1 THEN
                    RAISE EXCEPTION 'Forbidden: Cannot deactivate the last active Super Admin account.'
                        USING ERRCODE = '42501';
                END IF;
            END IF;
        END IF;
    END IF;

    NEW.updated_at := NOW();
    RETURN NEW;
END;
$$;

-- Also update profiles_admin_update RLS policy so Admins can update newly created
-- skeleton profiles (where role_id IS NULL before role synchronization completes)
DROP POLICY IF EXISTS "profiles_admin_update" ON public.profiles;
CREATE POLICY "profiles_admin_update"
ON public.profiles FOR UPDATE
TO authenticated
USING (
    public.current_user_role() = 'super_admin'
    OR (
        public.current_user_role() = 'admin'
        AND (
            role_id IS NULL
            OR public.role_slug_by_id(role_id) IN ('it_support', 'end_user')
        )
    )
)
WITH CHECK (
    public.current_user_role() = 'super_admin'
    OR (
        public.current_user_role() = 'admin'
        AND (
            role_id IS NULL
            OR public.role_slug_by_id(role_id) IN ('it_support', 'end_user')
        )
    )
);

-- -----------------------------------------------------------------------------
-- 3. ENHANCE admin_complete_user_provisioning (USED BY EDGE FUNCTION)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_complete_user_provisioning(
    p_actor_id UUID,
    p_new_user_id UUID,
    p_email TEXT,
    p_first_name TEXT,
    p_last_name TEXT,
    p_role_slug public.app_role,
    p_department_id INT DEFAULT NULL,
    p_company_id INT DEFAULT NULL,
    p_phone_number TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
    v_actor_role public.app_role;
    v_target_role_id INT;
    v_resolved_company_id INT := p_company_id;
    v_clean_email TEXT := LOWER(TRIM(COALESCE(p_email, '')));
    v_clean_first_name TEXT := TRIM(COALESCE(p_first_name, ''));
    v_clean_last_name TEXT := TRIM(COALESCE(p_last_name, ''));
    v_clean_phone TEXT := NULLIF(TRIM(COALESCE(p_phone_number, '')), '');
    v_employee_id TEXT;
BEGIN
    IF COALESCE(auth.role(), '') <> 'service_role'
       AND session_user NOT IN ('postgres', 'supabase_admin') THEN
        RAISE EXCEPTION 'Forbidden: admin_complete_user_provisioning requires trusted service_role execution'
            USING ERRCODE = '42501';
    END IF;

    IF p_actor_id IS NULL OR p_new_user_id IS NULL THEN
        RAISE EXCEPTION 'Validation Error: p_actor_id and p_new_user_id are required'
            USING ERRCODE = '22023';
    END IF;

    IF p_actor_id = p_new_user_id THEN
        RAISE EXCEPTION 'Forbidden: Self-provisioning / self-promotion is not permitted'
            USING ERRCODE = '42501';
    END IF;

    SELECT r.slug INTO v_actor_role
    FROM public.profiles p
    JOIN public.roles r ON r.id = p.role_id
    WHERE p.id = p_actor_id
      AND p.is_active = TRUE
    LIMIT 1;

    IF v_actor_role IS NULL OR v_actor_role NOT IN ('super_admin', 'admin') THEN
        RAISE EXCEPTION 'Forbidden: Provisioning actor is not an active Admin or Super Admin'
            USING ERRCODE = '42501';
    END IF;

    IF p_role_slug IS NULL OR p_role_slug = 'super_admin' THEN
        RAISE EXCEPTION 'Forbidden: Super Admin accounts cannot be created via standard provisioning'
            USING ERRCODE = '42501';
    END IF;

    IF v_actor_role = 'admin' AND p_role_slug NOT IN ('it_support', 'end_user') THEN
        RAISE EXCEPTION 'Forbidden: Admins can only create IT Support and End-User accounts'
            USING ERRCODE = '42501';
    END IF;

    IF v_clean_email = '' OR LENGTH(v_clean_email) > 255 OR v_clean_email !~* '^[^\s@]+@[^\s@]+\.[^\s@]+$' THEN
        RAISE EXCEPTION 'Validation Error: A valid corporate email address is required'
            USING ERRCODE = '22023';
    END IF;

    IF v_clean_first_name = '' OR LENGTH(v_clean_first_name) > 100
       OR v_clean_last_name = '' OR LENGTH(v_clean_last_name) > 100 THEN
        RAISE EXCEPTION 'Validation Error: First name and last name are required (max 100 characters)'
            USING ERRCODE = '22023';
    END IF;

    IF NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = p_new_user_id) THEN
        RAISE EXCEPTION 'Foreign Key Error: auth.users record (%) does not exist', p_new_user_id
            USING ERRCODE = '23503';
    END IF;

    -- Ensure Auth user email is marked confirmed so immediate login succeeds
    UPDATE auth.users
    SET email_confirmed_at = COALESCE(email_confirmed_at, NOW()),
        updated_at = NOW()
    WHERE id = p_new_user_id;

    SELECT id INTO v_target_role_id
    FROM public.roles
    WHERE slug = p_role_slug
    LIMIT 1;

    IF v_target_role_id IS NULL THEN
        RAISE EXCEPTION 'Invalid role configuration for "%"', p_role_slug
            USING ERRCODE = '22023';
    END IF;

    IF v_resolved_company_id IS NULL THEN
        SELECT id INTO v_resolved_company_id
        FROM public.companies
        ORDER BY CASE WHEN code = 'LINA' THEN 0 ELSE 1 END, id
        LIMIT 1;
    ELSE
        IF NOT EXISTS (SELECT 1 FROM public.companies WHERE id = v_resolved_company_id) THEN
            RAISE EXCEPTION 'Validation Error: Selected company_id (%) does not exist', v_resolved_company_id
                USING ERRCODE = '23503';
        END IF;
    END IF;

    IF p_department_id IS NOT NULL THEN
        IF NOT EXISTS (
            SELECT 1 FROM public.departments d
            WHERE d.id = p_department_id
              AND d.is_active = TRUE
              AND (d.company_id IS NULL OR v_resolved_company_id IS NULL OR d.company_id = v_resolved_company_id)
        ) THEN
            RAISE EXCEPTION 'Validation Error: Selected department_id (%) does not exist, is inactive, or belongs to a different company', p_department_id
                USING ERRCODE = '23503';
        END IF;
    END IF;

    PERFORM set_config('app.provisioning_user_id', p_new_user_id::TEXT, true);
    PERFORM set_config('app.provisioning_role_slug', p_role_slug::TEXT, true);
    PERFORM set_config('app.skip_profile_update_audit', 'true', true);

    INSERT INTO public.profiles (
        id,
        email,
        first_name,
        last_name,
        phone_number,
        role_id,
        department_id,
        company_id,
        is_active,
        created_at,
        updated_at
    ) VALUES (
        p_new_user_id,
        v_clean_email,
        v_clean_first_name,
        v_clean_last_name,
        v_clean_phone,
        v_target_role_id,
        p_department_id,
        v_resolved_company_id,
        TRUE,
        NOW(),
        NOW()
    )
    ON CONFLICT (id) DO UPDATE SET
        email = EXCLUDED.email,
        first_name = EXCLUDED.first_name,
        last_name = EXCLUDED.last_name,
        phone_number = EXCLUDED.phone_number,
        role_id = EXCLUDED.role_id,
        department_id = EXCLUDED.department_id,
        company_id = EXCLUDED.company_id,
        is_active = TRUE,
        updated_at = NOW();

    PERFORM set_config('app.provisioning_user_id', '', true);
    PERFORM set_config('app.provisioning_role_slug', '', true);
    PERFORM set_config('app.skip_profile_update_audit', '', true);

    -- Retrieve generated Employee ID
    SELECT employee_id INTO v_employee_id
    FROM public.profiles
    WHERE id = p_new_user_id;

    -- Record comprehensive security audit log
    INSERT INTO public.audit_logs (
        actor_id,
        action,
        entity_type,
        entity_id,
        details
    ) VALUES (
        p_actor_id,
        'account_provisioned',
        'profiles',
        p_new_user_id::TEXT,
        jsonb_build_object(
            'email', v_clean_email,
            'first_name', v_clean_first_name,
            'last_name', v_clean_last_name,
            'role', p_role_slug::TEXT,
            'role_id', v_target_role_id,
            'employee_id', v_employee_id,
            'department_id', p_department_id,
            'company_id', v_resolved_company_id,
            'provisioned_by_role', v_actor_role::TEXT,
            'mechanism', 'supabase_auth_admin_api',
            'result', 'success'
        )
    );

    RETURN jsonb_build_object(
        'success', TRUE,
        'user_id', p_new_user_id,
        'employee_id', v_employee_id,
        'email', v_clean_email,
        'role', p_role_slug::TEXT,
        'role_id', v_target_role_id,
        'department_id', p_department_id,
        'company_id', v_resolved_company_id
    );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_complete_user_provisioning(
    UUID, UUID, TEXT, TEXT, TEXT, public.app_role, INT, INT, TEXT
) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.admin_complete_user_provisioning(
    UUID, UUID, TEXT, TEXT, TEXT, public.app_role, INT, INT, TEXT
) TO service_role;

-- -----------------------------------------------------------------------------
-- 3B. ENHANCE admin_authorize_provision TO ALLOW RECONCILING INCOMPLETE PROFILES
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_authorize_provision(
    p_email TEXT,
    p_first_name TEXT,
    p_last_name TEXT,
    p_role_slug public.app_role,
    p_department_id INT DEFAULT NULL,
    p_company_id INT DEFAULT NULL,
    p_phone_number TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
    v_caller_id UUID := auth.uid();
    v_caller_role public.app_role;
    v_target_role_id INT;
    v_resolved_company_id INT := p_company_id;
    v_resolved_department_id INT := p_department_id;
    v_clean_email TEXT := LOWER(TRIM(COALESCE(p_email, '')));
    v_clean_first_name TEXT := TRIM(COALESCE(p_first_name, ''));
    v_clean_last_name TEXT := TRIM(COALESCE(p_last_name, ''));
    v_clean_phone TEXT := NULLIF(TRIM(COALESCE(p_phone_number, '')), '');
BEGIN
    IF v_caller_id IS NULL THEN
        RAISE EXCEPTION 'Unauthorized: Authentication required'
            USING ERRCODE = '42501';
    END IF;

    v_caller_role := public.current_user_role();

    IF v_caller_role IS NULL OR v_caller_role NOT IN ('super_admin', 'admin') THEN
        RAISE EXCEPTION 'Forbidden: Only active Admins and Super Admins can provision accounts'
            USING ERRCODE = '42501';
    END IF;

    IF p_role_slug IS NULL THEN
        RAISE EXCEPTION 'Validation Error: Target role is required'
            USING ERRCODE = '22023';
    END IF;

    IF p_role_slug = 'super_admin' THEN
        RAISE EXCEPTION 'Forbidden: Super Admin accounts cannot be created via standard provisioning'
            USING ERRCODE = '42501';
    END IF;

    IF v_caller_role = 'admin' AND p_role_slug NOT IN ('it_support', 'end_user') THEN
        RAISE EXCEPTION 'Forbidden: Admins can only create IT Support and End-User accounts'
            USING ERRCODE = '42501';
    END IF;

    IF v_clean_email = '' OR LENGTH(v_clean_email) > 255 OR v_clean_email !~* '^[^\s@]+@[^\s@]+\.[^\s@]+$' THEN
        RAISE EXCEPTION 'Validation Error: A valid corporate email address is required'
            USING ERRCODE = '22023';
    END IF;

    IF v_clean_first_name = '' OR LENGTH(v_clean_first_name) > 100
       OR v_clean_last_name = '' OR LENGTH(v_clean_last_name) > 100 THEN
        RAISE EXCEPTION 'Validation Error: First name and last name are required (max 100 characters)'
            USING ERRCODE = '22023';
    END IF;

    SELECT id INTO v_target_role_id
    FROM public.roles
    WHERE slug = p_role_slug
    LIMIT 1;

    IF v_target_role_id IS NULL THEN
        RAISE EXCEPTION 'Invalid role configuration for "%" — ensure seed data (Migration 04) is applied', p_role_slug
            USING ERRCODE = '22023';
    END IF;

    IF v_resolved_company_id IS NULL THEN
        SELECT id INTO v_resolved_company_id
        FROM public.companies
        ORDER BY CASE WHEN code = 'LINA' THEN 0 ELSE 1 END, id
        LIMIT 1;
    ELSE
        IF NOT EXISTS (SELECT 1 FROM public.companies WHERE id = v_resolved_company_id) THEN
            RAISE EXCEPTION 'Validation Error: Selected company_id (%) does not exist', v_resolved_company_id
                USING ERRCODE = '23503';
        END IF;
    END IF;

    IF v_resolved_department_id IS NOT NULL THEN
        IF NOT EXISTS (
            SELECT 1 FROM public.departments d
            WHERE d.id = v_resolved_department_id
              AND d.is_active = TRUE
              AND (d.company_id IS NULL OR v_resolved_company_id IS NULL OR d.company_id = v_resolved_company_id)
        ) THEN
            RAISE EXCEPTION 'Validation Error: Selected department_id (%) does not exist, is inactive, or belongs to a different company', v_resolved_department_id
                USING ERRCODE = '23503';
        END IF;
    END IF;

    -- Only reject if a configured profile (role_id IS NOT NULL) already exists;
    -- allow reconciling incomplete skeleton rows left behind by prior partial failures.
    IF EXISTS (SELECT 1 FROM public.profiles WHERE LOWER(email) = v_clean_email AND role_id IS NOT NULL) THEN
        RAISE EXCEPTION 'Conflict: An account profile with email "%" already exists', v_clean_email
            USING ERRCODE = '23505';
    END IF;

    RETURN jsonb_build_object(
        'authorized', TRUE,
        'actor_id', v_caller_id,
        'actor_role', v_caller_role::TEXT,
        'email', v_clean_email,
        'first_name', v_clean_first_name,
        'last_name', v_clean_last_name,
        'phone_number', v_clean_phone,
        'role_id', v_target_role_id,
        'role_slug', p_role_slug::TEXT,
        'company_id', v_resolved_company_id,
        'department_id', v_resolved_department_id
    );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_authorize_provision(
    TEXT, TEXT, TEXT, public.app_role, INT, INT, TEXT
) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.admin_authorize_provision(
    TEXT, TEXT, TEXT, public.app_role, INT, INT, TEXT
) TO authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 4. SERVER-SIDE PROVISIONING RPC: public.admin_provision_user
--    Allows Super Admin and Admin to provision complete, confirmed Auth + Profile
--    accounts directly on the server with strict RBAC and Employee ID generation.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_provision_user(
    p_email TEXT,
    p_password TEXT,
    p_first_name TEXT,
    p_last_name TEXT,
    p_role_slug public.app_role,
    p_department_id INT DEFAULT NULL,
    p_company_id INT DEFAULT NULL,
    p_phone_number TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, extensions
AS $$
DECLARE
    v_caller_id UUID := auth.uid();
    v_caller_role public.app_role;
    v_authz JSONB;
    v_target_role_id INT;
    v_resolved_company_id INT;
    v_resolved_department_id INT;
    v_clean_email TEXT := LOWER(TRIM(COALESCE(p_email, '')));
    v_clean_first_name TEXT := TRIM(COALESCE(p_first_name, ''));
    v_clean_last_name TEXT := TRIM(COALESCE(p_last_name, ''));
    v_clean_phone TEXT := NULLIF(TRIM(COALESCE(p_phone_number, '')), '');
    v_instance_id UUID := '00000000-0000-0000-0000-000000000000'::UUID;
    v_new_user_id UUID;
    v_existing_auth_id UUID;
    v_existing_role_id INT;
    v_employee_id TEXT;
BEGIN
    IF p_password IS NULL OR LENGTH(p_password) < 8 THEN
        RAISE EXCEPTION 'Validation Error: Password must be at least 8 characters long'
            USING ERRCODE = '22023';
    END IF;

    -- Check if an auth.users record already exists with an unconfigured skeleton profile
    SELECT id INTO v_existing_auth_id
    FROM auth.users
    WHERE LOWER(email) = v_clean_email
    LIMIT 1;

    IF v_existing_auth_id IS NOT NULL THEN
        SELECT role_id INTO v_existing_role_id
        FROM public.profiles
        WHERE id = v_existing_auth_id;

        -- If a fully configured profile with a role already exists, delegate to admin_authorize_provision to raise 23505 Conflict
        IF v_existing_role_id IS NOT NULL THEN
            PERFORM public.admin_authorize_provision(
                p_email => p_email,
                p_first_name => p_first_name,
                p_last_name => p_last_name,
                p_role_slug => p_role_slug,
                p_department_id => p_department_id,
                p_company_id => p_company_id,
                p_phone_number => p_phone_number
            );
        END IF;
    END IF;

    -- Validate caller RBAC, role lookup, company, and department
    IF v_caller_id IS NULL THEN
        RAISE EXCEPTION 'Unauthorized: Authentication required'
            USING ERRCODE = '42501';
    END IF;

    v_caller_role := public.current_user_role();
    IF v_caller_role IS NULL OR v_caller_role NOT IN ('super_admin', 'admin') THEN
        RAISE EXCEPTION 'Forbidden: Only active Admins and Super Admins can provision accounts'
            USING ERRCODE = '42501';
    END IF;

    IF p_role_slug IS NULL THEN
        RAISE EXCEPTION 'Validation Error: Target role is required'
            USING ERRCODE = '22023';
    END IF;

    IF p_role_slug = 'super_admin' THEN
        RAISE EXCEPTION 'Forbidden: Super Admin accounts cannot be created via standard provisioning'
            USING ERRCODE = '42501';
    END IF;

    IF v_caller_role = 'admin' AND p_role_slug NOT IN ('it_support', 'end_user') THEN
        RAISE EXCEPTION 'Forbidden: Admins can only create IT Support and End-User accounts'
            USING ERRCODE = '42501';
    END IF;

    IF v_clean_email = '' OR LENGTH(v_clean_email) > 255 OR v_clean_email !~* '^[^\s@]+@[^\s@]+\.[^\s@]+$' THEN
        RAISE EXCEPTION 'Validation Error: A valid corporate email address is required'
            USING ERRCODE = '22023';
    END IF;

    IF v_clean_first_name = '' OR LENGTH(v_clean_first_name) > 100
       OR v_clean_last_name = '' OR LENGTH(v_clean_last_name) > 100 THEN
        RAISE EXCEPTION 'Validation Error: First name and last name are required (max 100 characters)'
            USING ERRCODE = '22023';
    END IF;

    SELECT id INTO v_target_role_id
    FROM public.roles
    WHERE slug = p_role_slug
    LIMIT 1;

    IF v_target_role_id IS NULL THEN
        RAISE EXCEPTION 'Invalid role configuration for "%"', p_role_slug
            USING ERRCODE = '22023';
    END IF;

    v_resolved_company_id := p_company_id;
    IF v_resolved_company_id IS NULL THEN
        SELECT id INTO v_resolved_company_id
        FROM public.companies
        ORDER BY CASE WHEN code = 'LINA' THEN 0 ELSE 1 END, id
        LIMIT 1;
    ELSE
        IF NOT EXISTS (SELECT 1 FROM public.companies WHERE id = v_resolved_company_id) THEN
            RAISE EXCEPTION 'Validation Error: Selected company_id (%) does not exist', v_resolved_company_id
                USING ERRCODE = '23503';
        END IF;
    END IF;

    v_resolved_department_id := p_department_id;
    IF v_resolved_department_id IS NOT NULL THEN
        IF NOT EXISTS (
            SELECT 1 FROM public.departments d
            WHERE d.id = v_resolved_department_id
              AND d.is_active = TRUE
              AND (d.company_id IS NULL OR v_resolved_company_id IS NULL OR d.company_id = v_resolved_company_id)
        ) THEN
            RAISE EXCEPTION 'Validation Error: Selected department_id (%) does not exist, is inactive, or belongs to a different company', v_resolved_department_id
                USING ERRCODE = '23503';
        END IF;
    END IF;

    SELECT COALESCE(
        (SELECT instance_id FROM auth.users WHERE instance_id IS NOT NULL LIMIT 1),
        '00000000-0000-0000-0000-000000000000'::UUID
    ) INTO v_instance_id;

    PERFORM set_config('app.provisioning_role_slug', p_role_slug::TEXT, true);

    IF v_existing_auth_id IS NULL THEN
        v_new_user_id := extensions.gen_random_uuid();
        PERFORM set_config('app.provisioning_user_id', v_new_user_id::TEXT, true);

        INSERT INTO auth.users (
            instance_id,
            id,
            aud,
            role,
            email,
            encrypted_password,
            email_confirmed_at,
            raw_app_meta_data,
            raw_user_meta_data,
            created_at,
            updated_at,
            confirmation_token,
            recovery_token,
            email_change_token_new,
            email_change,
            email_change_token_current,
            phone_change,
            phone_change_token,
            reauthentication_token,
            is_sso_user,
            is_anonymous
        ) VALUES (
            v_instance_id,
            v_new_user_id,
            'authenticated',
            'authenticated',
            v_clean_email,
            extensions.crypt(p_password, extensions.gen_salt('bf')),
            NOW(),
            '{"provider": "email", "providers": ["email"]}'::jsonb,
            jsonb_build_object(
                'first_name', v_clean_first_name,
                'last_name', v_clean_last_name,
                'full_name', v_clean_first_name || ' ' || v_clean_last_name,
                'role', p_role_slug::TEXT,
                'department_id', v_resolved_department_id,
                'company_id', v_resolved_company_id
            ),
            NOW(),
            NOW(),
            '', '', '', '', '', '', '', '',
            FALSE,
            FALSE
        );

        INSERT INTO auth.identities (
            id,
            user_id,
            identity_data,
            provider,
            provider_id,
            last_sign_in_at,
            created_at,
            updated_at
        ) VALUES (
            v_new_user_id,
            v_new_user_id,
            jsonb_build_object(
                'sub', v_new_user_id::TEXT,
                'email', v_clean_email,
                'email_verified', TRUE,
                'phone_verified', FALSE
            ),
            'email',
            v_clean_email,
            NOW(),
            NOW(),
            NOW()
        )
        ON CONFLICT DO NOTHING;
    ELSE
        v_new_user_id := v_existing_auth_id;
        PERFORM set_config('app.provisioning_user_id', v_new_user_id::TEXT, true);

        UPDATE auth.users
        SET encrypted_password = extensions.crypt(p_password, extensions.gen_salt('bf')),
            email_confirmed_at = COALESCE(email_confirmed_at, NOW()),
            raw_user_meta_data = COALESCE(raw_user_meta_data, '{}'::jsonb) || jsonb_build_object(
                'first_name', v_clean_first_name,
                'last_name', v_clean_last_name,
                'full_name', v_clean_first_name || ' ' || v_clean_last_name,
                'role', p_role_slug::TEXT,
                'department_id', v_resolved_department_id,
                'company_id', v_resolved_company_id
            ),
            confirmation_token = COALESCE(confirmation_token, ''),
            recovery_token = COALESCE(recovery_token, ''),
            email_change_token_new = COALESCE(email_change_token_new, ''),
            email_change = COALESCE(email_change, ''),
            updated_at = NOW()
        WHERE id = v_new_user_id;

        INSERT INTO auth.identities (
            id,
            user_id,
            identity_data,
            provider,
            provider_id,
            last_sign_in_at,
            created_at,
            updated_at
        ) VALUES (
            v_new_user_id,
            v_new_user_id,
            jsonb_build_object(
                'sub', v_new_user_id::TEXT,
                'email', v_clean_email,
                'email_verified', TRUE,
                'phone_verified', FALSE
            ),
            'email',
            v_clean_email,
            NOW(),
            NOW(),
            NOW()
        )
        ON CONFLICT DO NOTHING;
    END IF;

    PERFORM set_config('app.skip_profile_update_audit', 'true', true);

    INSERT INTO public.profiles (
        id,
        email,
        first_name,
        last_name,
        phone_number,
        role_id,
        department_id,
        company_id,
        is_active,
        created_at,
        updated_at
    ) VALUES (
        v_new_user_id,
        v_clean_email,
        v_clean_first_name,
        v_clean_last_name,
        v_clean_phone,
        v_target_role_id,
        v_resolved_department_id,
        v_resolved_company_id,
        TRUE,
        NOW(),
        NOW()
    )
    ON CONFLICT (id) DO UPDATE SET
        email = EXCLUDED.email,
        first_name = EXCLUDED.first_name,
        last_name = EXCLUDED.last_name,
        phone_number = EXCLUDED.phone_number,
        role_id = EXCLUDED.role_id,
        department_id = EXCLUDED.department_id,
        company_id = EXCLUDED.company_id,
        is_active = TRUE,
        updated_at = NOW();

    PERFORM set_config('app.provisioning_user_id', '', true);
    PERFORM set_config('app.provisioning_role_slug', '', true);
    PERFORM set_config('app.skip_profile_update_audit', '', true);

    SELECT employee_id INTO v_employee_id
    FROM public.profiles
    WHERE id = v_new_user_id;

    INSERT INTO public.audit_logs (
        actor_id,
        action,
        entity_type,
        entity_id,
        details
    ) VALUES (
        v_caller_id,
        'account_provisioned',
        'profiles',
        v_new_user_id::TEXT,
        jsonb_build_object(
            'email', v_clean_email,
            'first_name', v_clean_first_name,
            'last_name', v_clean_last_name,
            'role', p_role_slug::TEXT,
            'role_id', v_target_role_id,
            'employee_id', v_employee_id,
            'department_id', v_resolved_department_id,
            'company_id', v_resolved_company_id,
            'provisioned_by_role', v_caller_role::TEXT,
            'mechanism', 'supabase_rpc_security_definer',
            'result', 'success'
        )
    );

    RETURN jsonb_build_object(
        'success', TRUE,
        'user_id', v_new_user_id,
        'employee_id', v_employee_id,
        'email', v_clean_email,
        'role', p_role_slug::TEXT,
        'role_id', v_target_role_id,
        'department_id', v_resolved_department_id,
        'company_id', v_resolved_company_id
    );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_provision_user(
    TEXT, TEXT, TEXT, TEXT, public.app_role, INT, INT, TEXT
) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.admin_provision_user(
    TEXT, TEXT, TEXT, TEXT, public.app_role, INT, INT, TEXT
) TO authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 5. FIX admin_update_user_account TO ALLOW ADMIN ROLE ASSIGNMENT FOR ITS/EMP
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_update_user_account(
    p_target_user_id UUID,
    p_first_name TEXT,
    p_last_name TEXT,
    p_department_id INT DEFAULT NULL,
    p_company_id INT DEFAULT NULL,
    p_role_slug TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
    v_caller_id UUID := auth.uid();
    v_caller_role public.app_role;
    v_target_role public.app_role;
    v_target_email TEXT;
    v_target_role_id INT;
    v_new_role_id INT := NULL;
    v_employee_id TEXT;
BEGIN
    IF v_caller_id IS NULL THEN
        RAISE EXCEPTION 'Unauthorized: Authentication required'
            USING ERRCODE = '42501';
    END IF;

    v_caller_role := public.current_user_role();
    IF v_caller_role NOT IN ('super_admin', 'admin') THEN
        RAISE EXCEPTION 'Forbidden: Only Admins and Super Admins can manage account profiles'
            USING ERRCODE = '42501';
    END IF;

    SELECT p.email, r.slug, p.role_id, p.employee_id
    INTO v_target_email, v_target_role, v_target_role_id, v_employee_id
    FROM public.profiles p
    LEFT JOIN public.roles r ON r.id = p.role_id
    WHERE p.id = p_target_user_id;

    IF v_target_email IS NULL THEN
        RAISE EXCEPTION 'Target account not found'
            USING ERRCODE = 'P0002';
    END IF;

    IF v_caller_role = 'admin' AND v_target_role IN ('super_admin', 'admin') THEN
        RAISE EXCEPTION 'Forbidden: Admins cannot modify Admin or Super Admin accounts'
            USING ERRCODE = '42501';
    END IF;

    IF p_role_slug IS NOT NULL AND TRIM(p_role_slug) <> '' THEN
        IF p_role_slug = 'super_admin' AND v_caller_role <> 'super_admin' THEN
            RAISE EXCEPTION 'Forbidden: Cannot assign Super Admin role'
                USING ERRCODE = '42501';
        END IF;

        IF v_caller_role = 'admin' AND p_role_slug NOT IN ('it_support', 'end_user') THEN
            RAISE EXCEPTION 'Forbidden: Admins can only assign IT Support or End-User roles'
                USING ERRCODE = '42501';
        END IF;

        SELECT id INTO v_new_role_id
        FROM public.roles
        WHERE slug::TEXT = TRIM(p_role_slug);

        IF v_new_role_id IS NULL THEN
            RAISE EXCEPTION 'Invalid target role: %', p_role_slug
                USING ERRCODE = '22023';
        END IF;
    ELSE
        v_new_role_id := v_target_role_id;
    END IF;

    IF p_department_id IS NOT NULL THEN
        IF NOT EXISTS (SELECT 1 FROM public.departments WHERE id = p_department_id AND is_active = TRUE) THEN
            RAISE EXCEPTION 'Invalid department ID'
                USING ERRCODE = '23503';
        END IF;
    END IF;

    IF p_company_id IS NOT NULL THEN
        IF NOT EXISTS (SELECT 1 FROM public.companies WHERE id = p_company_id) THEN
            RAISE EXCEPTION 'Invalid company ID'
                USING ERRCODE = '23503';
        END IF;
    END IF;

    UPDATE public.profiles
    SET first_name = TRIM(COALESCE(p_first_name, first_name)),
        last_name = TRIM(COALESCE(p_last_name, last_name)),
        department_id = COALESCE(p_department_id, department_id),
        company_id = COALESCE(p_company_id, company_id),
        role_id = v_new_role_id,
        updated_at = NOW()
    WHERE id = p_target_user_id
    RETURNING employee_id INTO v_employee_id;

    INSERT INTO public.audit_logs (
        actor_id, action, entity_type, entity_id, details
    ) VALUES (
        v_caller_id,
        'account_updated',
        'profiles',
        p_target_user_id::TEXT,
        jsonb_build_object(
            'email', v_target_email,
            'employee_id', v_employee_id,
            'first_name', TRIM(p_first_name),
            'last_name', TRIM(p_last_name),
            'department_id', p_department_id,
            'company_id', p_company_id,
            'role_slug', COALESCE(p_role_slug, v_target_role::TEXT)
        )
    );

    RETURN jsonb_build_object(
        'success', TRUE,
        'user_id', p_target_user_id,
        'employee_id', v_employee_id,
        'email', v_target_email,
        'role', COALESCE(p_role_slug, v_target_role::TEXT)
    );
END;
$$;

GRANT EXECUTE ON FUNCTION public.admin_update_user_account(
    UUID, TEXT, TEXT, INT, INT, TEXT
) TO authenticated;

-- -----------------------------------------------------------------------------
-- 6. ALLOW ADMIN & SUPER ADMIN TO DELETE ACCOUNTS (EXCEPT SUPER ADMIN ACCOUNTS)
-- -----------------------------------------------------------------------------
-- Drop any legacy delete-blocker triggers on public.profiles
DO $$
DECLARE
    r RECORD;
BEGIN
    FOR r IN
        SELECT t.tgname AS trigger_name
        FROM pg_trigger t
        JOIN pg_class c ON c.oid = t.tgrelid
        JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE NOT t.tgisinternal
          AND n.nspname = 'public'
          AND c.relname = 'profiles'
          AND (t.tgtype & 8) = 8
          AND t.tgname <> 'trg_profiles_before_delete'
    LOOP
        EXECUTE format('DROP TRIGGER IF EXISTS %I ON public.profiles;', r.trigger_name);
    END LOOP;
END $$;

CREATE OR REPLACE FUNCTION public.fn_profiles_before_delete()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
    v_caller_id UUID := auth.uid();
    v_caller_role public.app_role;
    v_target_role public.app_role;
    v_is_trusted_service BOOLEAN;
    v_remaining_super_admins INT;
    v_actor_profile_id UUID := NULL;
BEGIN
    v_target_role := public.role_slug_by_id(OLD.role_id);

    IF v_target_role = 'super_admin' AND OLD.is_active = TRUE THEN
        SELECT COUNT(*) INTO v_remaining_super_admins
        FROM public.profiles p
        JOIN public.roles r ON r.id = p.role_id
        WHERE r.slug = 'super_admin'
          AND p.is_active = TRUE
          AND p.id <> OLD.id;

        IF v_remaining_super_admins < 1 THEN
            RAISE EXCEPTION 'Forbidden: Cannot delete the last active Super Admin account.'
                USING ERRCODE = 'P0001';
        END IF;
    END IF;

    v_is_trusted_service := (
        v_caller_id IS NULL
        AND COALESCE(auth.role(), '') NOT IN ('anon', 'authenticated')
        AND (
            session_user IN ('supabase_auth_admin', 'postgres', 'supabase_admin')
            OR auth.role() = 'service_role'
        )
    );

    IF NOT v_is_trusted_service THEN
        IF v_caller_id IS NULL THEN
            RAISE EXCEPTION 'You are not authorized to delete this profile.'
                USING ERRCODE = 'P0001';
        END IF;

        IF OLD.id = v_caller_id THEN
            RAISE EXCEPTION 'Forbidden: You cannot delete your own active account.'
                USING ERRCODE = 'P0001';
        END IF;

        v_caller_role := public.current_user_role();

        IF v_caller_role IS NULL OR v_caller_role NOT IN ('super_admin', 'admin') THEN
            RAISE EXCEPTION 'You are not authorized to delete this profile.'
                USING ERRCODE = 'P0001';
        END IF;

        IF v_caller_role = 'admin' AND v_target_role = 'super_admin' THEN
            RAISE EXCEPTION 'Forbidden: Admins cannot delete Super Admin accounts.'
                USING ERRCODE = 'P0001';
        END IF;

        IF current_setting('app.authorized_auth_delete', true) IS DISTINCT FROM 'true' THEN
            RAISE EXCEPTION 'Direct profile deletion is prohibited to prevent orphaned Auth accounts. Use the Supabase Auth Admin API deletion workflow.'
                USING ERRCODE = 'P0001';
        END IF;

        SELECT id INTO v_actor_profile_id
        FROM public.profiles
        WHERE id = v_caller_id
          AND id <> OLD.id;
    ELSE
        BEGIN
            IF NULLIF(current_setting('app.audit_actor_id', true), '') IS NOT NULL THEN
                SELECT id INTO v_actor_profile_id
                FROM public.profiles
                WHERE id = NULLIF(current_setting('app.audit_actor_id', true), '')::UUID
                  AND id <> OLD.id;
            END IF;
        EXCEPTION
            WHEN invalid_text_representation THEN
                v_actor_profile_id := NULL;
        END;
    END IF;

    INSERT INTO public.audit_logs (
        actor_id,
        action,
        entity_type,
        entity_id,
        details
    ) VALUES (
        v_actor_profile_id,
        'account_deleted',
        'profiles',
        OLD.id::TEXT,
        jsonb_build_object(
            'email', OLD.email,
            'employee_id', OLD.employee_id,
            'first_name', OLD.first_name,
            'last_name', OLD.last_name,
            'deleted_role', v_target_role::TEXT,
            'was_active', OLD.is_active,
            'deleted_by_role', COALESCE(v_caller_role::TEXT, session_user),
            'reason', NULLIF(current_setting('app.audit_reason', true), '')
        )
    );

    RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS trg_profiles_before_delete ON public.profiles;
CREATE TRIGGER trg_profiles_before_delete
BEFORE DELETE ON public.profiles
FOR EACH ROW
EXECUTE FUNCTION public.fn_profiles_before_delete();

CREATE OR REPLACE FUNCTION public.admin_authorize_user_deletion(
    p_target_user_id UUID,
    p_reason TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
    v_caller_id UUID := auth.uid();
    v_caller_role public.app_role;
    v_target_role public.app_role;
    v_target_email TEXT;
    v_target_active BOOLEAN;
    v_remaining_super_admins INT;
BEGIN
    IF v_caller_id IS NULL THEN
        RAISE EXCEPTION 'You are not authorized to delete this profile.'
            USING ERRCODE = 'P0001';
    END IF;

    v_caller_role := public.current_user_role();
    IF v_caller_role IS NULL OR v_caller_role NOT IN ('super_admin', 'admin') THEN
        RAISE EXCEPTION 'You are not authorized to delete this profile.'
            USING ERRCODE = 'P0001';
    END IF;

    IF p_target_user_id IS NULL THEN
        RAISE EXCEPTION 'Validation Error: p_target_user_id is required'
            USING ERRCODE = '22023';
    END IF;

    IF p_target_user_id = v_caller_id THEN
        RAISE EXCEPTION 'Forbidden: You cannot delete your own active account.'
            USING ERRCODE = 'P0001';
    END IF;

    SELECT r.slug, p.email, p.is_active
    INTO v_target_role, v_target_email, v_target_active
    FROM public.profiles p
    LEFT JOIN public.roles r ON r.id = p.role_id
    WHERE p.id = p_target_user_id;

    IF v_target_email IS NULL THEN
        RAISE EXCEPTION 'Target account profile not found'
            USING ERRCODE = 'P0002';
    END IF;

    IF v_caller_role = 'admin' AND v_target_role = 'super_admin' THEN
        RAISE EXCEPTION 'Forbidden: Admins cannot delete Super Admin accounts.'
            USING ERRCODE = 'P0001';
    END IF;

    IF v_target_role = 'super_admin' AND v_target_active = TRUE THEN
        SELECT COUNT(*) INTO v_remaining_super_admins
        FROM public.profiles p
        JOIN public.roles r ON r.id = p.role_id
        WHERE r.slug = 'super_admin'
          AND p.is_active = TRUE
          AND p.id <> p_target_user_id;

        IF v_remaining_super_admins < 1 THEN
            RAISE EXCEPTION 'Forbidden: Cannot delete the last active Super Admin account.'
                USING ERRCODE = 'P0001';
        END IF;
    END IF;

    RETURN jsonb_build_object(
        'authorized', TRUE,
        'actor_id', v_caller_id,
        'target_user_id', p_target_user_id,
        'email', v_target_email,
        'role', v_target_role::TEXT,
        'reason', NULLIF(TRIM(COALESCE(p_reason, '')), '')
    );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_authorize_user_deletion(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_authorize_user_deletion(UUID, TEXT) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.admin_delete_user(
    p_target_user_id UUID,
    p_reason TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
    v_authz JSONB;
    v_caller_id UUID := auth.uid();
BEGIN
    v_authz := public.admin_authorize_user_deletion(
        p_target_user_id => p_target_user_id,
        p_reason => p_reason
    );

    PERFORM set_config('app.authorized_auth_delete', 'true', true);
    PERFORM set_config('app.audit_actor_id', COALESCE(v_caller_id::TEXT, ''), true);
    PERFORM set_config('app.audit_reason', COALESCE(NULLIF(TRIM(COALESCE(p_reason, '')), ''), ''), true);

    -- Preserve all historical ticket, message, assignment, and audit records by nullifying references
    UPDATE public.tickets SET requester_id = NULL WHERE requester_id = p_target_user_id;
    UPDATE public.tickets SET assigned_to = NULL WHERE assigned_to = p_target_user_id;
    IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'tickets' AND column_name = 'assigned_by'
    ) THEN
        EXECUTE 'UPDATE public.tickets SET assigned_by = NULL WHERE assigned_by = $1' USING p_target_user_id;
    END IF;

    UPDATE public.ticket_messages SET author_id = NULL WHERE author_id = p_target_user_id;
    UPDATE public.ticket_attachments SET uploaded_by = NULL WHERE uploaded_by = p_target_user_id;
    UPDATE public.ticket_activity SET actor_id = NULL WHERE actor_id = p_target_user_id;
    UPDATE public.audit_logs SET actor_id = NULL WHERE actor_id = p_target_user_id;
    UPDATE public.system_settings SET updated_by = NULL WHERE updated_by = p_target_user_id;

    IF to_regclass('public.ticket_assignments') IS NOT NULL THEN
        EXECUTE 'UPDATE public.ticket_assignments SET technician_id = NULL WHERE technician_id = $1' USING p_target_user_id;
        EXECUTE 'UPDATE public.ticket_assignments SET assigned_by = NULL WHERE assigned_by = $1' USING p_target_user_id;
    END IF;

    IF to_regclass('public.password_reset_logs') IS NOT NULL THEN
        EXECUTE 'UPDATE public.password_reset_logs SET requester_id = NULL WHERE requester_id = $1' USING p_target_user_id;
        EXECUTE 'UPDATE public.password_reset_logs SET processed_by = NULL WHERE processed_by = $1' USING p_target_user_id;
    END IF;

    DELETE FROM public.notifications WHERE user_id = p_target_user_id;
    DELETE FROM public.profiles WHERE id = p_target_user_id;
    DELETE FROM auth.identities WHERE user_id = p_target_user_id;
    DELETE FROM auth.users WHERE id = p_target_user_id;

    PERFORM set_config('app.authorized_auth_delete', '', true);
    PERFORM set_config('app.audit_actor_id', '', true);
    PERFORM set_config('app.audit_reason', '', true);

    RETURN jsonb_build_object(
        'success', TRUE,
        'deleted_user_id', p_target_user_id,
        'email', v_authz->>'email',
        'role', v_authz->>'role'
    );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_delete_user(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_delete_user(UUID, TEXT) TO authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 7. RECONCILE EXISTING UNCONFIRMED AUTH ACCOUNTS & NULL ROLE_ID PROFILES
-- -----------------------------------------------------------------------------
DO $$
DECLARE
    v_end_user_role_id INT;
    v_default_comp_id INT;
    v_default_dept_id INT;
BEGIN
    SELECT id INTO v_end_user_role_id FROM public.roles WHERE slug = 'end_user' LIMIT 1;
    SELECT id INTO v_default_comp_id FROM public.companies ORDER BY CASE WHEN code = 'LINA' THEN 0 ELSE 1 END, id LIMIT 1;
    SELECT id INTO v_default_dept_id FROM public.departments WHERE is_active = TRUE ORDER BY id LIMIT 1;

    -- Confirm email_confirmed_at for all auth.users linked to an active profile
    UPDATE auth.users u
    SET email_confirmed_at = COALESCE(u.email_confirmed_at, NOW()),
        confirmation_token = COALESCE(u.confirmation_token, ''),
        recovery_token = COALESCE(u.recovery_token, ''),
        email_change_token_new = COALESCE(u.email_change_token_new, ''),
        email_change = COALESCE(u.email_change, '')
    FROM public.profiles p
    WHERE p.id = u.id
      AND p.is_active = TRUE
      AND u.email_confirmed_at IS NULL;

    -- Ensure any profile with NULL role_id receives end_user role_id
    IF v_end_user_role_id IS NOT NULL THEN
        UPDATE public.profiles
        SET role_id = v_end_user_role_id,
            company_id = COALESCE(company_id, v_default_comp_id),
            department_id = COALESCE(department_id, v_default_dept_id)
        WHERE role_id IS NULL;
    END IF;
END $$;

NOTIFY pgrst, 'reload schema';

COMMIT;
