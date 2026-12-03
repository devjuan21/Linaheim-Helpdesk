-- =============================================================================
-- Linaheim IT Helpdesk - Database Migration 11: Custom Employee ID System
-- File: database/supabase/11_custom_employee_id_system.sql
--
-- OBJECTIVE:
--   1. Add permanent, human-readable, role-based Employee IDs for all accounts.
--   2. Preserve existing Supabase Auth UUIDs 100% as permanent internal keys.
--   3. Formats:
--        - Super Admin: LIN-SADM-0001
--        - Admin:       LIN-ADM-0001
--        - IT Support:  LIN-ITS-0001
--        - End-User:    LIN-EMP-0001
--   4. Automatic database-side concurrency-safe sequential generation.
--   5. Backfill all existing accounts according to real database role & created_at.
--   6. Enforce immutability: once assigned, Employee ID NEVER changes, even on role modification.
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- 1. ADD employee_id COLUMN TO public.profiles
-- -----------------------------------------------------------------------------
ALTER TABLE public.profiles
ADD COLUMN IF NOT EXISTS employee_id VARCHAR(50);

-- Unique index / constraint for employee_id
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'uq_profiles_employee_id'
    ) THEN
        ALTER TABLE public.profiles
        ADD CONSTRAINT uq_profiles_employee_id UNIQUE (employee_id);
    END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_profiles_employee_id ON public.profiles(employee_id);

-- -----------------------------------------------------------------------------
-- 2. TRANSACTIONAL COUNTER TABLE FOR CONCURRENCY-SAFE SEQUENCES
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.employee_id_counters (
    role_slug TEXT PRIMARY KEY,
    prefix TEXT NOT NULL,
    last_value INT NOT NULL DEFAULT 0,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Seed counter records for all 4 authoritative roles
INSERT INTO public.employee_id_counters (role_slug, prefix, last_value)
VALUES
    ('super_admin', 'LIN-SADM-', 0),
    ('admin',       'LIN-ADM-',  0),
    ('it_support',  'LIN-ITS-',  0),
    ('end_user',    'LIN-EMP-',  0)
ON CONFLICT (role_slug) DO UPDATE
SET prefix = EXCLUDED.prefix;

-- Enable RLS on counter table (read-only for authenticated, full for service_role)
ALTER TABLE public.employee_id_counters ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS employee_id_counters_select ON public.employee_id_counters;
CREATE POLICY employee_id_counters_select ON public.employee_id_counters
    FOR SELECT TO authenticated, service_role USING (true);

-- -----------------------------------------------------------------------------
-- 3. FUNCTION TO GENERATE NEXT CONCURRENCY-SAFE EMPLOYEE ID
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_generate_employee_id(p_role_slug TEXT)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_prefix TEXT;
    v_next_val INT;
    v_role_slug TEXT := LOWER(TRIM(COALESCE(p_role_slug, 'end_user')));
    v_candidate TEXT;
BEGIN
    -- Determine role prefix and canonical slug
    IF v_role_slug IN ('super_admin', 'superadmin', 'sadmin') THEN
        v_role_slug := 'super_admin';
        v_prefix := 'LIN-SADM-';
    ELSIF v_role_slug IN ('admin', 'administrator', 'adm') THEN
        v_role_slug := 'admin';
        v_prefix := 'LIN-ADM-';
    ELSIF v_role_slug IN ('it_support', 'itsupport', 'tech', 'technician') THEN
        v_role_slug := 'it_support';
        v_prefix := 'LIN-ITS-';
    ELSE
        v_role_slug := 'end_user';
        v_prefix := 'LIN-EMP-';
    END IF;

    -- Concurrency-safe atomic increment with row lock on employee_id_counters
    LOOP
        UPDATE public.employee_id_counters
        SET last_value = last_value + 1,
            updated_at = NOW()
        WHERE role_slug = v_role_slug
        RETURNING last_value INTO v_next_val;

        IF v_next_val IS NULL THEN
            -- If row somehow missing, upsert and retry
            INSERT INTO public.employee_id_counters (role_slug, prefix, last_value, updated_at)
            VALUES (v_role_slug, v_prefix, 1, NOW())
            ON CONFLICT (role_slug) DO UPDATE
                SET last_value = employee_id_counters.last_value + 1,
                    updated_at = NOW()
            RETURNING last_value INTO v_next_val;
        END IF;

        v_candidate := v_prefix || LPAD(v_next_val::TEXT, 4, '0');

        -- Guarantee global uniqueness across profiles
        IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE employee_id = v_candidate) THEN
            EXIT;
        END IF;
    END LOOP;

    RETURN v_candidate;
END;
$$;

GRANT EXECUTE ON FUNCTION public.fn_generate_employee_id(TEXT) TO authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 4. BACKFILL ALL EXISTING PROFILES (ORDER BY created_at ASC, id ASC)
-- -----------------------------------------------------------------------------
DO $$
DECLARE
    r RECORD;
    v_target_role TEXT;
    v_generated_id TEXT;
BEGIN
    FOR r IN (
        SELECT p.id, ro.slug AS role_slug
        FROM public.profiles p
        LEFT JOIN public.roles ro ON ro.id = p.role_id
        WHERE p.employee_id IS NULL OR TRIM(p.employee_id) = ''
        ORDER BY p.created_at ASC, p.id ASC
    ) LOOP
        v_target_role := COALESCE(r.role_slug, 'end_user');
        v_generated_id := public.fn_generate_employee_id(v_target_role);

        UPDATE public.profiles
        SET employee_id = v_generated_id
        WHERE id = r.id;
    END LOOP;
END $$;

-- Synchronize counter last_value to greatest assigned numeric ID
UPDATE public.employee_id_counters c
SET last_value = GREATEST(
    c.last_value,
    COALESCE((
        SELECT MAX(SUBSTRING(p.employee_id FROM LENGTH(c.prefix) + 1)::INT)
        FROM public.profiles p
        WHERE p.employee_id LIKE (c.prefix || '%')
          AND SUBSTRING(p.employee_id FROM LENGTH(c.prefix) + 1) ~ '^[0-9]+$'
    ), 0)
);

-- -----------------------------------------------------------------------------
-- 5. TRIGGER ON PROFILES: AUTOMATIC ASSIGNMENT & IMMUTABILITY ENFORCEMENT
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_profiles_set_employee_id()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_role_slug TEXT;
BEGIN
    -- On INSERT: If employee_id is already provided, preserve it; otherwise generate
    IF TG_OP = 'INSERT' THEN
        IF NEW.employee_id IS NULL OR TRIM(NEW.employee_id) = '' THEN
            IF NEW.role_id IS NOT NULL THEN
                SELECT slug INTO v_role_slug FROM public.roles WHERE id = NEW.role_id;
            END IF;
            NEW.employee_id := public.fn_generate_employee_id(COALESCE(v_role_slug, 'end_user'));
        END IF;
        RETURN NEW;
    END IF;

    -- On UPDATE: Enforce IMMUTABILITY of employee_id
    IF TG_OP = 'UPDATE' THEN
        -- If old record had an employee_id, NEVER change it (even on role modification)
        IF OLD.employee_id IS NOT NULL AND TRIM(OLD.employee_id) <> '' THEN
            NEW.employee_id := OLD.employee_id;
        ELSIF NEW.employee_id IS NULL OR TRIM(NEW.employee_id) = '' THEN
            IF NEW.role_id IS NOT NULL THEN
                SELECT slug INTO v_role_slug FROM public.roles WHERE id = NEW.role_id;
            END IF;
            NEW.employee_id := public.fn_generate_employee_id(COALESCE(v_role_slug, 'end_user'));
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
-- 6. ENHANCE admin_complete_user_provisioning TO RETURN employee_id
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
    PERFORM set_config('app.skip_profile_update_audit', '', true);

    -- Retrieve generated Employee ID
    SELECT employee_id INTO v_employee_id
    FROM public.profiles
    WHERE id = p_new_user_id;

    -- Record Audit Log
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
            'employee_id', v_employee_id,
            'department_id', p_department_id,
            'company_id', v_resolved_company_id,
            'provisioned_by_role', v_actor_role::TEXT,
            'mechanism', 'supabase_auth_admin_api'
        )
    );

    RETURN jsonb_build_object(
        'success', TRUE,
        'user_id', p_new_user_id,
        'email', v_clean_email,
        'role', p_role_slug::TEXT,
        'employee_id', v_employee_id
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
-- 7. ENHANCE admin_update_user_account TO RETURN employee_id & PRESERVE IT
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

    -- Target account verification
    SELECT p.email, r.slug, p.role_id, p.employee_id
    INTO v_target_email, v_target_role, v_target_role_id, v_employee_id
    FROM public.profiles p
    LEFT JOIN public.roles r ON r.id = p.role_id
    WHERE p.id = p_target_user_id;

    IF v_target_email IS NULL THEN
        RAISE EXCEPTION 'Target account not found'
            USING ERRCODE = 'P0002';
    END IF;

    -- RBAC Rules
    IF v_caller_role = 'admin' AND v_target_role IN ('super_admin', 'admin') THEN
        RAISE EXCEPTION 'Forbidden: Admins cannot modify Admin or Super Admin accounts'
            USING ERRCODE = '42501';
    END IF;

    IF p_role_slug IS NOT NULL AND TRIM(p_role_slug) <> '' THEN
        IF v_caller_role <> 'super_admin' THEN
            RAISE EXCEPTION 'Forbidden: Only Super Admins can change user roles'
                USING ERRCODE = '42501';
        END IF;

        SELECT id INTO v_new_role_id
        FROM public.roles
        WHERE slug = p_role_slug;

        IF v_new_role_id IS NULL THEN
            RAISE EXCEPTION 'Invalid target role: %', p_role_slug
                USING ERRCODE = '22023';
        END IF;
    ELSE
        v_new_role_id := v_target_role_id;
    END IF;

    -- Validate department if provided
    IF p_department_id IS NOT NULL THEN
        IF NOT EXISTS (SELECT 1 FROM public.departments WHERE id = p_department_id AND is_active = TRUE) THEN
            RAISE EXCEPTION 'Invalid department ID'
                USING ERRCODE = '23503';
        END IF;
    END IF;

    -- Validate company if provided
    IF p_company_id IS NOT NULL THEN
        IF NOT EXISTS (SELECT 1 FROM public.companies WHERE id = p_company_id) THEN
            RAISE EXCEPTION 'Invalid company ID'
                USING ERRCODE = '23503';
        END IF;
    END IF;

    -- Update profile (NOTE: employee_id is intentionally preserved and guarded by trigger)
    UPDATE public.profiles
    SET first_name = TRIM(p_first_name),
        last_name = TRIM(p_last_name),
        department_id = p_department_id,
        company_id = p_company_id,
        role_id = v_new_role_id,
        updated_at = NOW()
    WHERE id = p_target_user_id;

    -- Record Audit log
    INSERT INTO public.audit_logs (
        actor_id, action, entity_type, entity_id, details
    ) VALUES (
        v_caller_id,
        'account_modified',
        'profiles',
        p_target_user_id::TEXT,
        jsonb_build_object(
            'email', v_target_email,
            'employee_id', v_employee_id,
            'first_name', TRIM(p_first_name),
            'last_name', TRIM(p_last_name),
            'department_id', p_department_id,
            'company_id', p_company_id,
            'role', p_role_slug,
            'updated_by', v_caller_id,
            'caller_role', v_caller_role::TEXT
        )
    );

    RETURN jsonb_build_object(
        'success', TRUE,
        'user_id', p_target_user_id,
        'email', v_target_email,
        'employee_id', v_employee_id,
        'role', p_role_slug
    );
END;
$$;

GRANT EXECUTE ON FUNCTION public.admin_update_user_account(UUID, TEXT, TEXT, INT, INT, TEXT) TO authenticated;

COMMIT;

