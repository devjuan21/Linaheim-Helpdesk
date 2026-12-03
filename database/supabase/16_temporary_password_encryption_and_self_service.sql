-- =============================================================================
-- Linaheim IT Helpdesk - Database Migration 16:
-- Temporary Password Visibility (AES-256-GCM Encrypted Storage) &
-- End-User Self-Service Password Management
-- File: database/supabase/16_temporary_password_encryption_and_self_service.sql
--
-- OBJECTIVES:
--   PART 1 — Temporary Password Visibility in Admin/Super Admin Account View:
--     1. Add is_temporary_password flag to public.profiles (never storing
--        plaintext passwords on profiles).
--     2. Create dedicated server-only table public.employee_temporary_credentials
--        storing AES-256-GCM encrypted temporary password payloads (ciphertext,
--        iv, auth_tag, encryption_algorithm) with RLS enabled and zero direct
--        client access.
--     3. Create public.admin_store_encrypted_temp_password() for the Edge Function
--        to persist AES-256-GCM encrypted temporary credentials.
--     4. Update public.admin_complete_user_provisioning(), public.admin_provision_user(),
--        and public.admin_process_password_reset_ticket() to record encrypted
--        temporary credentials and set must_change_password = TRUE,
--        is_temporary_password = TRUE.
--     5. Create public.admin_get_temporary_password(p_target_user_id) with strict
--        RBAC verification (Super Admin: managed accounts; Admin: it_support &
--        end_user ONLY; IT Support & End-User: strictly forbidden), verifying
--        must_change_password = TRUE and recording 'temporary_password_retrieved'
--        in public.audit_logs without any plaintext password.
--
--   PART 2 & PART 3 — End-User Change Own Password & First-Login Clearing:
--     1. Create public.change_user_password(p_current_password, p_new_password)
--        that verifies the caller's current password against auth.users, enforces
--        minimum 8-character length and non-identical password, updates auth.users,
--        clears public.employee_temporary_credentials, sets must_change_password = FALSE,
--        is_temporary_password = FALSE, password_changed_at = NOW(), and writes an
--        immutable audit log entry ('password_changed').
--     2. Upgrade public.complete_first_login_password_change(p_new_password) to
--        immediately purge public.employee_temporary_credentials, set
--        must_change_password = FALSE, is_temporary_password = FALSE, and update
--        password_changed_at = NOW().
--     3. Add trigger trg_profiles_clear_temp_credentials so any transition to
--        must_change_password = FALSE automatically purges encrypted temporary
--        credentials.
-- =============================================================================

BEGIN;

-- =============================================================================
-- 1. PROFILE METADATA COLUMNS & DEDICATED ENCRYPTED CREDENTIALS TABLE
-- =============================================================================

ALTER TABLE public.profiles
ADD COLUMN IF NOT EXISTS must_change_password BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE public.profiles
ADD COLUMN IF NOT EXISTS password_changed_at TIMESTAMPTZ DEFAULT NULL;

ALTER TABLE public.profiles
ADD COLUMN IF NOT EXISTS is_temporary_password BOOLEAN NOT NULL DEFAULT FALSE;

CREATE TABLE IF NOT EXISTS public.employee_temporary_credentials (
    user_id UUID PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
    ciphertext TEXT NOT NULL,
    iv TEXT DEFAULT NULL,
    auth_tag TEXT DEFAULT NULL,
    encryption_algorithm VARCHAR(40) NOT NULL DEFAULT 'AES-256-GCM',
    is_temporary BOOLEAN NOT NULL DEFAULT TRUE,
    created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.employee_temporary_credentials ENABLE ROW LEVEL SECURITY;

-- Strictly forbid direct table queries from anon or authenticated clients.
-- Access is exclusively mediated by trusted Edge Functions (service_role) and
-- verified SECURITY DEFINER functions.
REVOKE ALL ON TABLE public.employee_temporary_credentials FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.employee_temporary_credentials TO service_role;

-- Internal server-side key derivation helper used only when SQL RPC fallback
-- runs without the Edge Function's AES-256-GCM Web Crypto layer.
CREATE OR REPLACE FUNCTION public.fn_internal_temp_password_key()
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
    v_configured_key TEXT;
BEGIN
    v_configured_key := NULLIF(TRIM(COALESCE(current_setting('app.temp_password_encryption_key', true), '')), '');
    IF v_configured_key IS NOT NULL THEN
        RETURN v_configured_key;
    END IF;

    RETURN encode(
        extensions.digest(
            'linaheim_aes256_temp_credential_secret_v1::' || current_database(),
            'sha256'
        ),
        'hex'
    );
END;
$$;

REVOKE ALL ON FUNCTION public.fn_internal_temp_password_key() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_internal_temp_password_key() TO service_role;

-- 2. TRIGGER TO AUTOMATICALLY PURGE TEMPORARY CREDENTIALS WHEN PASSWORD UPDATED

CREATE OR REPLACE FUNCTION public.fn_profiles_clear_temp_credentials()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    IF NEW.must_change_password = FALSE THEN
        NEW.is_temporary_password := FALSE;
        DELETE FROM public.employee_temporary_credentials
        WHERE user_id = NEW.id;
    ELSIF NEW.must_change_password = TRUE AND OLD.must_change_password IS DISTINCT FROM TRUE THEN
        NEW.is_temporary_password := TRUE;
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_profiles_clear_temp_credentials ON public.profiles;
CREATE TRIGGER trg_profiles_clear_temp_credentials
BEFORE UPDATE ON public.profiles
FOR EACH ROW
EXECUTE FUNCTION public.fn_profiles_clear_temp_credentials();

-- =============================================================================
-- 3. STORE ENCRYPTED TEMPORARY PASSWORD (SERVICE ROLE / EDGE FUNCTION)
-- =============================================================================

CREATE OR REPLACE FUNCTION public.admin_store_encrypted_temp_password(
    p_actor_id UUID,
    p_target_user_id UUID,
    p_ciphertext TEXT,
    p_iv TEXT,
    p_auth_tag TEXT,
    p_algorithm TEXT DEFAULT 'AES-256-GCM'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
BEGIN
    IF COALESCE(auth.role(), '') <> 'service_role'
       AND session_user NOT IN ('postgres', 'supabase_admin') THEN
        RAISE EXCEPTION 'Forbidden: admin_store_encrypted_temp_password requires service_role execution'
            USING ERRCODE = '42501';
    END IF;

    IF p_target_user_id IS NULL OR NULLIF(TRIM(COALESCE(p_ciphertext, '')), '') IS NULL THEN
        RAISE EXCEPTION 'Validation Error: Target user ID and encrypted ciphertext are required'
            USING ERRCODE = '22023';
    END IF;

    PERFORM set_config('app.password_change_verified', 'true', true);
    PERFORM set_config('app.skip_profile_update_audit', 'true', true);

    UPDATE public.profiles
    SET must_change_password = TRUE,
        is_temporary_password = TRUE,
        updated_at = NOW()
    WHERE id = p_target_user_id;

    PERFORM set_config('app.password_change_verified', '', true);
    PERFORM set_config('app.skip_profile_update_audit', '', true);

    INSERT INTO public.employee_temporary_credentials (
        user_id,
        ciphertext,
        iv,
        auth_tag,
        encryption_algorithm,
        is_temporary,
        created_by,
        created_at,
        updated_at
    ) VALUES (
        p_target_user_id,
        TRIM(p_ciphertext),
        NULLIF(TRIM(COALESCE(p_iv, '')), ''),
        NULLIF(TRIM(COALESCE(p_auth_tag, '')), ''),
        COALESCE(NULLIF(TRIM(p_algorithm), ''), 'AES-256-GCM'),
        TRUE,
        p_actor_id,
        NOW(),
        NOW()
    )
    ON CONFLICT (user_id) DO UPDATE SET
        ciphertext = EXCLUDED.ciphertext,
        iv = EXCLUDED.iv,
        auth_tag = EXCLUDED.auth_tag,
        encryption_algorithm = EXCLUDED.encryption_algorithm,
        is_temporary = TRUE,
        created_by = EXCLUDED.created_by,
        updated_at = NOW();

    RETURN jsonb_build_object(
        'success', TRUE,
        'user_id', p_target_user_id,
        'must_change_password', TRUE,
        'is_temporary_password', TRUE,
        'encryption_algorithm', COALESCE(NULLIF(TRIM(p_algorithm), ''), 'AES-256-GCM')
    );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_store_encrypted_temp_password(UUID, UUID, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_store_encrypted_temp_password(UUID, UUID, TEXT, TEXT, TEXT, TEXT) TO service_role;

-- =============================================================================
-- 4. AUTHORIZED TEMPORARY PASSWORD RETRIEVAL RPC (STRICT RBAC + AUDIT LOG)
-- =============================================================================

CREATE OR REPLACE FUNCTION public.admin_get_temporary_password(
    p_target_user_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, extensions
AS $$
DECLARE
    v_caller_id UUID := auth.uid();
    v_caller_role public.app_role;
    v_target_profile RECORD;
    v_target_role public.app_role;
    v_cred RECORD;
    v_decrypted_password TEXT := NULL;
BEGIN
    -- 1. Verify caller is authenticated
    IF v_caller_id IS NULL THEN
        RAISE EXCEPTION 'Unauthorized: Authentication required to view temporary password'
            USING ERRCODE = '42501';
    END IF;

    -- 2. Verify caller's actual database role is Admin or Super Admin
    v_caller_role := public.current_user_role();
    IF v_caller_role IS NULL OR v_caller_role NOT IN ('super_admin', 'admin') THEN
        RAISE EXCEPTION 'Forbidden: Only Admin and Super Admin roles are authorized to retrieve temporary passwords'
            USING ERRCODE = '42501';
    END IF;

    IF p_target_user_id IS NULL THEN
        RAISE EXCEPTION 'Validation Error: Target employee user ID is required'
            USING ERRCODE = '22023';
    END IF;

    -- 3. Fetch target employee profile and role
    SELECT p.*, r.slug AS role_slug
    INTO v_target_profile
    FROM public.profiles p
    LEFT JOIN public.roles r ON r.id = p.role_id
    WHERE p.id = p_target_user_id
    LIMIT 1;

    IF v_target_profile.id IS NULL THEN
        RAISE EXCEPTION 'Target employee account not found'
            USING ERRCODE = 'P0002';
    END IF;

    v_target_role := v_target_profile.role_slug;

    -- 4. Enforce Role-Based Access Control on target account
    -- Super Admin cannot view another Super Admin's temporary password via standard account management
    IF v_target_role = 'super_admin' THEN
        RAISE EXCEPTION 'Forbidden: Super Admin credentials cannot be retrieved via standard account management'
            USING ERRCODE = '42501';
    END IF;

    -- Admin can ONLY view temporary passwords for IT Support and End-User accounts
    IF v_caller_role = 'admin' AND (v_target_role IS NULL OR v_target_role NOT IN ('it_support', 'end_user')) THEN
        RAISE EXCEPTION 'Forbidden: Admins are only authorized to view temporary passwords for IT Support and End-User accounts'
            USING ERRCODE = '42501';
    END IF;

    -- 5. Verify the account still requires a password change
    IF v_target_profile.must_change_password IS DISTINCT FROM TRUE THEN
        RAISE EXCEPTION 'Temporary password is no longer available because the employee has already updated their password'
            USING ERRCODE = 'P0002';
    END IF;

    -- 6. Verify the encrypted temporary password is still available
    SELECT *
    INTO v_cred
    FROM public.employee_temporary_credentials
    WHERE user_id = p_target_user_id
      AND is_temporary = TRUE
    LIMIT 1;

    IF v_cred.user_id IS NULL OR NULLIF(TRIM(COALESCE(v_cred.ciphertext, '')), '') IS NULL THEN
        RAISE EXCEPTION 'Encrypted temporary password is not available for this account'
            USING ERRCODE = 'P0002';
    END IF;

    -- If encrypted via SQL pgcrypto fallback (PGP-AES-256), decrypt server-side
    IF v_cred.encryption_algorithm = 'PGP-AES-256' THEN
        v_decrypted_password := extensions.pgp_sym_decrypt(
            decode(v_cred.ciphertext, 'base64'),
            public.fn_internal_temp_password_key()
        );
    END IF;

    -- 7. Record sensitive password retrieval event in audit_logs (never logging the password)
    INSERT INTO public.audit_logs (
        actor_id,
        action,
        entity_type,
        entity_id,
        details
    ) VALUES (
        v_caller_id,
        'temporary_password_retrieved',
        'profiles',
        p_target_user_id::TEXT,
        jsonb_build_object(
            'target_user_id', p_target_user_id,
            'target_email', v_target_profile.email,
            'employee_id', v_target_profile.employee_id,
            'target_role', v_target_role::TEXT,
            'retrieved_by', v_caller_id,
            'retrieved_by_role', v_caller_role::TEXT,
            'must_change_password', TRUE,
            'encryption_algorithm', v_cred.encryption_algorithm
        )
    );

    RETURN jsonb_build_object(
        'success', TRUE,
        'user_id', p_target_user_id,
        'employee_id', v_target_profile.employee_id,
        'email', v_target_profile.email,
        'must_change_password', TRUE,
        'status', 'Password Change Required',
        'encryption_algorithm', v_cred.encryption_algorithm,
        'ciphertext', CASE WHEN v_cred.encryption_algorithm = 'AES-256-GCM' THEN v_cred.ciphertext ELSE NULL END,
        'iv', v_cred.iv,
        'auth_tag', v_cred.auth_tag,
        'temporary_password', v_decrypted_password
    );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_get_temporary_password(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_get_temporary_password(UUID) TO authenticated, service_role;

-- =============================================================================
-- 5. UPGRADE PROVISIONING RPCs TO STORE ENCRYPTED TEMPORARY PASSWORDS
-- =============================================================================

DROP FUNCTION IF EXISTS public.admin_complete_user_provisioning(
    UUID, UUID, TEXT, TEXT, TEXT, public.app_role, INT, INT, TEXT
);

CREATE OR REPLACE FUNCTION public.admin_complete_user_provisioning(
    p_actor_id UUID,
    p_new_user_id UUID,
    p_email TEXT,
    p_first_name TEXT,
    p_last_name TEXT,
    p_role_slug public.app_role,
    p_department_id INT DEFAULT NULL,
    p_company_id INT DEFAULT NULL,
    p_phone_number TEXT DEFAULT NULL,
    p_temp_password_ciphertext TEXT DEFAULT NULL,
    p_temp_password_iv TEXT DEFAULT NULL,
    p_temp_password_auth_tag TEXT DEFAULT NULL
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

    UPDATE auth.users
    SET email_confirmed_at = COALESCE(email_confirmed_at, NOW()),
        raw_user_meta_data = (COALESCE(raw_user_meta_data, '{}'::jsonb) - 'temp_password') || '{"must_change_password": true}'::jsonb,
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
        must_change_password,
        is_temporary_password,
        password_changed_at,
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
        TRUE,
        TRUE,
        NULL,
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
        must_change_password = TRUE,
        is_temporary_password = TRUE,
        password_changed_at = NULL,
        updated_at = NOW();

    PERFORM set_config('app.provisioning_user_id', '', true);
    PERFORM set_config('app.provisioning_role_slug', '', true);
    PERFORM set_config('app.skip_profile_update_audit', '', true);

    -- If AES-256-GCM encrypted temporary password payload was provided by Edge Function, store it
    IF NULLIF(TRIM(COALESCE(p_temp_password_ciphertext, '')), '') IS NOT NULL THEN
        INSERT INTO public.employee_temporary_credentials (
            user_id,
            ciphertext,
            iv,
            auth_tag,
            encryption_algorithm,
            is_temporary,
            created_by,
            created_at,
            updated_at
        ) VALUES (
            p_new_user_id,
            TRIM(p_temp_password_ciphertext),
            NULLIF(TRIM(COALESCE(p_temp_password_iv, '')), ''),
            NULLIF(TRIM(COALESCE(p_temp_password_auth_tag, '')), ''),
            'AES-256-GCM',
            TRUE,
            p_actor_id,
            NOW(),
            NOW()
        )
        ON CONFLICT (user_id) DO UPDATE SET
            ciphertext = EXCLUDED.ciphertext,
            iv = EXCLUDED.iv,
            auth_tag = EXCLUDED.auth_tag,
            encryption_algorithm = 'AES-256-GCM',
            is_temporary = TRUE,
            created_by = EXCLUDED.created_by,
            updated_at = NOW();
    END IF;

    SELECT employee_id INTO v_employee_id
    FROM public.profiles
    WHERE id = p_new_user_id;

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
            'must_change_password', TRUE,
            'is_temporary_password', TRUE,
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
        'company_id', v_resolved_company_id,
        'must_change_password', TRUE,
        'is_temporary_password', TRUE
    );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_complete_user_provisioning(
    UUID, UUID, TEXT, TEXT, TEXT, public.app_role, INT, INT, TEXT, TEXT, TEXT, TEXT
) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.admin_complete_user_provisioning(
    UUID, UUID, TEXT, TEXT, TEXT, public.app_role, INT, INT, TEXT, TEXT, TEXT, TEXT
) TO service_role;

-- Upgrade server-side fallback RPC public.admin_provision_user to also store encrypted temporary password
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
    v_pgp_ciphertext TEXT;
BEGIN
    IF p_password IS NULL OR LENGTH(p_password) < 8 THEN
        RAISE EXCEPTION 'Validation Error: Password must be at least 8 characters long'
            USING ERRCODE = '22023';
    END IF;

    SELECT id INTO v_existing_auth_id
    FROM auth.users
    WHERE LOWER(email) = v_clean_email
    LIMIT 1;

    IF v_existing_auth_id IS NOT NULL THEN
        SELECT role_id INTO v_existing_role_id
        FROM public.profiles
        WHERE id = v_existing_auth_id;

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
                'company_id', v_resolved_company_id,
                'must_change_password', TRUE
            ),
            NOW(),
            NOW(),
            '',
            '',
            '',
            '',
            '',
            '',
            '',
            '',
            FALSE,
            FALSE
        );

        INSERT INTO auth.identities (
            id,
            user_id,
            provider_id,
            identity_data,
            provider,
            last_sign_in_at,
            created_at,
            updated_at
        ) VALUES (
            extensions.gen_random_uuid(),
            v_new_user_id,
            v_new_user_id::TEXT,
            jsonb_build_object(
                'sub', v_new_user_id::TEXT,
                'email', v_clean_email,
                'email_verified', TRUE,
                'phone_verified', FALSE
            ),
            'email',
            NOW(),
            NOW(),
            NOW()
        );
    ELSE
        v_new_user_id := v_existing_auth_id;
        PERFORM set_config('app.provisioning_user_id', v_new_user_id::TEXT, true);

        UPDATE auth.users
        SET encrypted_password = extensions.crypt(p_password, extensions.gen_salt('bf')),
            email_confirmed_at = COALESCE(email_confirmed_at, NOW()),
            raw_user_meta_data = (COALESCE(raw_user_meta_data, '{}'::jsonb) - 'temp_password') || jsonb_build_object(
                'first_name', v_clean_first_name,
                'last_name', v_clean_last_name,
                'full_name', v_clean_first_name || ' ' || v_clean_last_name,
                'role', p_role_slug::TEXT,
                'department_id', v_resolved_department_id,
                'company_id', v_resolved_company_id,
                'must_change_password', TRUE
            ),
            updated_at = NOW()
        WHERE id = v_new_user_id;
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
        must_change_password,
        is_temporary_password,
        password_changed_at,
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
        TRUE,
        TRUE,
        NULL,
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
        must_change_password = TRUE,
        is_temporary_password = TRUE,
        password_changed_at = NULL,
        updated_at = NOW();

    PERFORM set_config('app.provisioning_user_id', '', true);
    PERFORM set_config('app.provisioning_role_slug', '', true);
    PERFORM set_config('app.skip_profile_update_audit', '', true);

    -- Encrypt and store temporary password using server-side AES-256 pgcrypto key
    v_pgp_ciphertext := encode(
        extensions.pgp_sym_encrypt(
            p_password,
            public.fn_internal_temp_password_key(),
            'cipher-algo=aes256, compress-algo=0'
        ),
        'base64'
    );

    INSERT INTO public.employee_temporary_credentials (
        user_id,
        ciphertext,
        iv,
        auth_tag,
        encryption_algorithm,
        is_temporary,
        created_by,
        created_at,
        updated_at
    ) VALUES (
        v_new_user_id,
        v_pgp_ciphertext,
        NULL,
        NULL,
        'PGP-AES-256',
        TRUE,
        v_caller_id,
        NOW(),
        NOW()
    )
    ON CONFLICT (user_id) DO UPDATE SET
        ciphertext = EXCLUDED.ciphertext,
        iv = NULL,
        auth_tag = NULL,
        encryption_algorithm = 'PGP-AES-256',
        is_temporary = TRUE,
        created_by = EXCLUDED.created_by,
        updated_at = NOW();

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
            'must_change_password', TRUE,
            'is_temporary_password', TRUE,
            'provisioned_by_role', v_caller_role::TEXT,
            'mechanism', 'server_side_rpc',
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
        'company_id', v_resolved_company_id,
        'must_change_password', TRUE,
        'is_temporary_password', TRUE
    );
END;
$$;

GRANT EXECUTE ON FUNCTION public.admin_provision_user(
    TEXT, TEXT, TEXT, TEXT, public.app_role, INT, INT, TEXT
) TO authenticated, service_role;

-- =============================================================================
-- 6. UPGRADE FIRST-LOGIN & SELF-SERVICE PASSWORD CHANGE RPCs
-- =============================================================================

CREATE OR REPLACE FUNCTION public.complete_first_login_password_change(
    p_new_password TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, extensions
AS $$
DECLARE
    v_caller_id UUID := auth.uid();
    v_profile RECORD;
    v_changed_at TIMESTAMPTZ := NOW();
BEGIN
    IF v_caller_id IS NULL THEN
        RAISE EXCEPTION 'Unauthorized: Authentication required'
            USING ERRCODE = '42501';
    END IF;

    SELECT * INTO v_profile
    FROM public.profiles
    WHERE id = v_caller_id
      AND is_active = TRUE;

    IF v_profile.id IS NULL THEN
        RAISE EXCEPTION 'Unauthorized: Active employee profile not found'
            USING ERRCODE = '42501';
    END IF;

    IF p_new_password IS NOT NULL THEN
        IF LENGTH(p_new_password) < 8 THEN
            RAISE EXCEPTION 'Validation Error: New password must be at least 8 characters long'
                USING ERRCODE = '22023';
        END IF;

        UPDATE auth.users
        SET encrypted_password = extensions.crypt(p_new_password, extensions.gen_salt('bf')),
            raw_user_meta_data = (COALESCE(raw_user_meta_data, '{}'::jsonb) - 'temp_password') || '{"must_change_password": false}'::jsonb,
            updated_at = v_changed_at
        WHERE id = v_caller_id;
    ELSE
        UPDATE auth.users
        SET raw_user_meta_data = (COALESCE(raw_user_meta_data, '{}'::jsonb) - 'temp_password') || '{"must_change_password": false}'::jsonb,
            updated_at = v_changed_at
        WHERE id = v_caller_id;
    END IF;

    -- Purge any stored encrypted temporary password immediately
    DELETE FROM public.employee_temporary_credentials
    WHERE user_id = v_caller_id;

    PERFORM set_config('app.password_change_verified', 'true', true);
    PERFORM set_config('app.skip_profile_update_audit', 'true', true);

    UPDATE public.profiles
    SET must_change_password = FALSE,
        is_temporary_password = FALSE,
        password_changed_at = v_changed_at,
        updated_at = v_changed_at
    WHERE id = v_caller_id;

    PERFORM set_config('app.password_change_verified', '', true);
    PERFORM set_config('app.skip_profile_update_audit', '', true);

    INSERT INTO public.audit_logs (
        actor_id,
        action,
        entity_type,
        entity_id,
        details
    ) VALUES (
        v_caller_id,
        'first_login_password_changed',
        'profiles',
        v_caller_id::TEXT,
        jsonb_build_object(
            'email', v_profile.email,
            'employee_id', v_profile.employee_id,
            'must_change_password', FALSE,
            'temporary_password_cleared', TRUE,
            'password_changed_at', v_changed_at
        )
    );

    RETURN jsonb_build_object(
        'success', TRUE,
        'user_id', v_caller_id,
        'must_change_password', FALSE,
        'is_temporary_password', FALSE,
        'password_changed_at', v_changed_at,
        'status', 'Password Updated'
    );
END;
$$;

GRANT EXECUTE ON FUNCTION public.complete_first_login_password_change(TEXT) TO authenticated;

-- End-User / Employee Self-Service Password Change RPC (verifies current password)
CREATE OR REPLACE FUNCTION public.change_user_password(
    p_current_password TEXT,
    p_new_password TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, extensions
AS $$
DECLARE
    v_caller_id UUID := auth.uid();
    v_profile RECORD;
    v_auth_user RECORD;
    v_changed_at TIMESTAMPTZ := NOW();
BEGIN
    -- 1. Verify caller is authenticated
    IF v_caller_id IS NULL THEN
        RAISE EXCEPTION 'Unauthorized: You must be signed in to change your password.'
            USING ERRCODE = '42501';
    END IF;

    -- 2. Verify active employee profile belongs to the authenticated caller
    SELECT * INTO v_profile
    FROM public.profiles
    WHERE id = v_caller_id
      AND is_active = TRUE;

    IF v_profile.id IS NULL THEN
        RAISE EXCEPTION 'Unauthorized: Active employee profile not found.'
            USING ERRCODE = '42501';
    END IF;

    -- 3. Validate inputs
    IF p_current_password IS NULL OR p_current_password = '' THEN
        RAISE EXCEPTION 'Validation Error: Current password is required.'
            USING ERRCODE = '22023';
    END IF;

    IF p_new_password IS NULL OR LENGTH(p_new_password) < 8 THEN
        RAISE EXCEPTION 'Validation Error: New password must be at least 8 characters long.'
            USING ERRCODE = '22023';
    END IF;

    IF p_new_password = p_current_password THEN
        RAISE EXCEPTION 'Validation Error: New password must be different from your current password.'
            USING ERRCODE = '22023';
    END IF;

    -- 4. Verify current password against auth.users.encrypted_password
    SELECT id, encrypted_password
    INTO v_auth_user
    FROM auth.users
    WHERE id = v_caller_id
    LIMIT 1;

    IF v_auth_user.id IS NULL OR v_auth_user.encrypted_password IS NULL THEN
        RAISE EXCEPTION 'Authentication record not found for current user.'
            USING ERRCODE = 'P0002';
    END IF;

    IF extensions.crypt(p_current_password, v_auth_user.encrypted_password) <> v_auth_user.encrypted_password THEN
        RAISE EXCEPTION 'Invalid current password. Please verify your existing password and try again.'
            USING ERRCODE = '28P01';
    END IF;

    -- 5. Update Supabase Auth password and clear temporary password metadata
    UPDATE auth.users
    SET encrypted_password = extensions.crypt(p_new_password, extensions.gen_salt('bf')),
        raw_user_meta_data = (COALESCE(raw_user_meta_data, '{}'::jsonb) - 'temp_password') || '{"must_change_password": false}'::jsonb,
        updated_at = v_changed_at
    WHERE id = v_caller_id;

    -- 6. Purge any stored encrypted temporary password
    DELETE FROM public.employee_temporary_credentials
    WHERE user_id = v_caller_id;

    -- 7. Update profile status flags
    PERFORM set_config('app.password_change_verified', 'true', true);
    PERFORM set_config('app.skip_profile_update_audit', 'true', true);

    UPDATE public.profiles
    SET must_change_password = FALSE,
        is_temporary_password = FALSE,
        password_changed_at = v_changed_at,
        updated_at = v_changed_at
    WHERE id = v_caller_id;

    PERFORM set_config('app.password_change_verified', '', true);
    PERFORM set_config('app.skip_profile_update_audit', '', true);

    -- 8. Record security audit log entry (zero plaintext passwords)
    INSERT INTO public.audit_logs (
        actor_id,
        action,
        entity_type,
        entity_id,
        details
    ) VALUES (
        v_caller_id,
        'password_changed',
        'profiles',
        v_caller_id::TEXT,
        jsonb_build_object(
            'email', v_profile.email,
            'employee_id', v_profile.employee_id,
            'must_change_password', FALSE,
            'temporary_password_cleared', TRUE,
            'password_changed_at', v_changed_at
        )
    );

    RETURN jsonb_build_object(
        'success', TRUE,
        'user_id', v_caller_id,
        'must_change_password', FALSE,
        'is_temporary_password', FALSE,
        'password_changed_at', v_changed_at,
        'status', 'Password Updated'
    );
END;
$$;

REVOKE ALL ON FUNCTION public.change_user_password(TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.change_user_password(TEXT, TEXT) TO authenticated;

-- =============================================================================
-- 7. UPGRADE admin_process_password_reset_ticket TO ALSO STORE ENCRYPTED TEMP PASSWORD
-- =============================================================================

CREATE OR REPLACE FUNCTION public.admin_process_password_reset_ticket(
    p_ticket_id UUID,
    p_resolution_note TEXT DEFAULT NULL,
    p_reset_method TEXT DEFAULT 'recovery_link',
    p_verified_identity BOOLEAN DEFAULT TRUE,
    p_temporary_password TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, extensions
AS $$
DECLARE
    v_caller_id UUID := auth.uid();
    v_caller_role public.app_role;
    v_caller_name TEXT;
    v_ticket RECORD;
    v_target_profile RECORD;
    v_target_user_id UUID;
    v_clean_method TEXT := LOWER(TRIM(COALESCE(p_reset_method, 'recovery_link')));
    v_public_msg TEXT;
    v_private_msg TEXT;
    v_pgp_ciphertext TEXT;
BEGIN
    IF v_caller_id IS NULL THEN
        RAISE EXCEPTION 'Unauthorized: Authentication required'
            USING ERRCODE = '42501';
    END IF;

    v_caller_role := public.current_user_role();
    IF v_caller_role NOT IN ('super_admin', 'admin') THEN
        RAISE EXCEPTION 'Forbidden: Only Super Admin and Admin can process password reset tickets'
            USING ERRCODE = '42501';
    END IF;

    SELECT TRIM(COALESCE(first_name || ' ' || last_name, email))
    INTO v_caller_name
    FROM public.profiles
    WHERE id = v_caller_id;

    SELECT * INTO v_ticket
    FROM public.tickets
    WHERE id = p_ticket_id;

    IF v_ticket.id IS NULL THEN
        RAISE EXCEPTION 'Ticket not found'
            USING ERRCODE = 'P0002';
    END IF;

    SELECT * INTO v_target_profile
    FROM public.profiles
    WHERE id = v_ticket.requester_id
       OR LOWER(email) = LOWER(v_ticket.requester_email)
    LIMIT 1;

    v_target_user_id := COALESCE(v_ticket.requester_id, v_target_profile.id);

    IF v_target_user_id IS NULL THEN
        SELECT id INTO v_target_user_id
        FROM auth.users
        WHERE LOWER(email) = LOWER(v_ticket.requester_email)
        LIMIT 1;
    END IF;

    IF v_clean_method NOT IN ('recovery_link', 'temporary_password') THEN
        v_clean_method := 'recovery_link';
    END IF;

    IF v_clean_method = 'temporary_password' AND p_temporary_password IS NOT NULL AND TRIM(p_temporary_password) <> '' THEN
        IF LENGTH(TRIM(p_temporary_password)) < 8 THEN
            RAISE EXCEPTION 'Validation Error: Temporary password must be at least 8 characters long'
                USING ERRCODE = '22023';
        END IF;

        IF v_target_user_id IS NULL THEN
            RAISE EXCEPTION 'Target employee account could not be found for temporary password assignment'
                USING ERRCODE = 'P0002';
        END IF;

        UPDATE auth.users
        SET encrypted_password = extensions.crypt(TRIM(p_temporary_password), extensions.gen_salt('bf')),
            email_confirmed_at = COALESCE(email_confirmed_at, NOW()),
            raw_user_meta_data = (COALESCE(raw_user_meta_data, '{}'::jsonb) - 'temp_password') || '{"must_change_password": true}'::jsonb,
            updated_at = NOW()
        WHERE id = v_target_user_id;

        PERFORM set_config('app.password_change_verified', 'true', true);
        PERFORM set_config('app.skip_profile_update_audit', 'true', true);

        UPDATE public.profiles
        SET must_change_password = TRUE,
            is_temporary_password = TRUE,
            updated_at = NOW()
        WHERE id = v_target_user_id;

        PERFORM set_config('app.password_change_verified', '', true);
        PERFORM set_config('app.skip_profile_update_audit', '', true);

        -- If Edge Function has not already stored AES-256-GCM ciphertext, store encrypted PGP-AES-256 ciphertext
        IF NOT EXISTS (
            SELECT 1 FROM public.employee_temporary_credentials
            WHERE user_id = v_target_user_id
              AND encryption_algorithm = 'AES-256-GCM'
              AND updated_at >= NOW() - INTERVAL '30 seconds'
        ) THEN
            v_pgp_ciphertext := encode(
                extensions.pgp_sym_encrypt(
                    TRIM(p_temporary_password),
                    public.fn_internal_temp_password_key(),
                    'cipher-algo=aes256, compress-algo=0'
                ),
                'base64'
            );

            INSERT INTO public.employee_temporary_credentials (
                user_id,
                ciphertext,
                iv,
                auth_tag,
                encryption_algorithm,
                is_temporary,
                created_by,
                created_at,
                updated_at
            ) VALUES (
                v_target_user_id,
                v_pgp_ciphertext,
                NULL,
                NULL,
                'PGP-AES-256',
                TRUE,
                v_caller_id,
                NOW(),
                NOW()
            )
            ON CONFLICT (user_id) DO UPDATE SET
                ciphertext = EXCLUDED.ciphertext,
                iv = NULL,
                auth_tag = NULL,
                encryption_algorithm = 'PGP-AES-256',
                is_temporary = TRUE,
                created_by = EXCLUDED.created_by,
                updated_at = NOW();
        END IF;
    END IF;

    INSERT INTO public.ticket_password_resets (
        ticket_id,
        target_user_id,
        target_email,
        employee_id,
        processed_by,
        processor_role,
        reset_method,
        verification_status,
        verified_at,
        processing_status,
        details,
        created_at
    ) VALUES (
        p_ticket_id,
        v_target_user_id,
        v_ticket.requester_email,
        v_target_profile.employee_id,
        v_caller_id,
        v_caller_role::TEXT,
        v_clean_method,
        CASE WHEN p_verified_identity THEN 'Verified' ELSE 'Unverified' END,
        NOW(),
        'Password Reset Completed',
        COALESCE(NULLIF(TRIM(p_resolution_note), ''), 'Password reset successfully executed via authorized administrative procedure.'),
        NOW()
    );

    IF v_clean_method = 'temporary_password' THEN
        v_public_msg := COALESCE(
            NULLIF(TRIM(p_resolution_note), ''),
            'A secure temporary password has been established for your account. Please check your secure corporate communications channel for temporary credentials and establish a new permanent password immediately upon signing in.'
        );
        v_private_msg := 'Temporary password established by ' || v_caller_name || ' (' || v_caller_role::TEXT || ') at ' || NOW()::TEXT || '. Identity verification confirmed. Plaintext credentials are not stored.';
    ELSE
        v_public_msg := COALESCE(
            NULLIF(TRIM(p_resolution_note), ''),
            'A secure password recovery link has been dispatched to your corporate email (' || v_ticket.requester_email || '). Please follow the official link to establish your new password.'
        );
        v_private_msg := 'Official password recovery link dispatched via Supabase Auth by ' || v_caller_name || ' (' || v_caller_role::TEXT || ') at ' || NOW()::TEXT || '. Identity verification confirmed.';
    END IF;

    INSERT INTO public.ticket_messages (
        ticket_id, author_id, author_name, author_role, body, is_internal, created_at
    ) VALUES (
        p_ticket_id,
        v_caller_id,
        v_caller_name,
        CASE WHEN v_caller_role = 'super_admin' THEN 'Super Admin' ELSE 'Admin' END,
        v_public_msg,
        FALSE,
        NOW()
    );

    INSERT INTO public.ticket_messages (
        ticket_id, author_id, author_name, author_role, body, is_internal, created_at
    ) VALUES (
        p_ticket_id,
        v_caller_id,
        v_caller_name,
        CASE WHEN v_caller_role = 'super_admin' THEN 'Super Admin' ELSE 'Admin' END,
        v_private_msg,
        TRUE,
        NOW()
    );

    UPDATE public.tickets
    SET status = 'Resolved',
        resolved_at = NOW(),
        updated_at = NOW(),
        password_reset_status = 'Password Reset Completed',
        password_reset_method = v_clean_method,
        password_reset_processed_by = v_caller_id,
        password_reset_processed_at = NOW(),
        password_reset_verified_at = NOW()
    WHERE id = p_ticket_id;

    IF v_target_user_id IS NOT NULL THEN
        INSERT INTO public.notifications (
            user_id, ticket_id, title, message, type, is_read, created_at
        ) VALUES (
            v_target_user_id,
            p_ticket_id,
            'Password Reset Processed — Ticket ' || v_ticket.ticket_number,
            'Your password change request has been processed (' ||
            CASE WHEN v_clean_method = 'temporary_password'
                 THEN 'Temporary password established'
                 ELSE 'Recovery email link dispatched'
            END || '). Please confirm when your access is restored.',
            'ticket_resolved',
            FALSE,
            NOW()
        );
    END IF;

    INSERT INTO public.audit_logs (
        actor_id, action, entity_type, entity_id, details
    ) VALUES (
        v_caller_id,
        'password_reset_processed',
        'tickets',
        p_ticket_id::TEXT,
        jsonb_build_object(
            'ticket_number', v_ticket.ticket_number,
            'target_user_id', v_target_user_id,
            'target_email', v_ticket.requester_email,
            'employee_id', v_target_profile.employee_id,
            'processed_by', v_caller_id,
            'processor_role', v_caller_role::TEXT,
            'reset_method', v_clean_method,
            'status', 'Password Reset Completed',
            'identity_verified', p_verified_identity
        )
    );

    RETURN jsonb_build_object(
        'success', TRUE,
        'ticket_id', p_ticket_id,
        'ticket_number', v_ticket.ticket_number,
        'requester_email', v_ticket.requester_email,
        'status', 'Resolved',
        'password_reset_status', 'Password Reset Completed',
        'reset_method', v_clean_method
    );
END;
$$;

GRANT EXECUTE ON FUNCTION public.admin_process_password_reset_ticket(UUID, TEXT, TEXT, BOOLEAN, TEXT) TO authenticated;

NOTIFY pgrst, 'reload schema';

COMMIT;
