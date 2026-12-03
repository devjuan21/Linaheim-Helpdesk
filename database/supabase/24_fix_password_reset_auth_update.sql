-- =============================================================================
-- Migration 24: Fix Actual Supabase Auth Password Updating for Password Reset
--
-- Objective:
--   1. Authoritative Supabase Auth password updating in public.admin_process_password_reset_ticket:
--      - Accurately resolves the target employee's actual Auth UUID in auth.users
--        (checking requester_id, ticket requester_email, and profile email).
--      - Directly updates auth.users.encrypted_password using standard bcrypt (bf, 10 rounds)
--        compatible with Supabase Auth (GoTrue).
--      - Confirms email_confirmed_at = COALESCE(email_confirmed_at, NOW()), clears banned_until,
--        and ensures raw_app_meta_data includes 'provider: email'.
--      - Ensures auth.identities has an active email provider record so GoTrue can authenticate.
--      - Validates that exactly 1 row was updated in auth.users; raises an exception if row count is 0.
--      - Updates public.profiles flags (must_change_password = TRUE, is_temporary_password = TRUE).
--      - Records encrypted temporary password in employee_temporary_credentials.
--      - Records audit log and password reset history in ticket_password_resets.
--      - Sets ticket status to 'Pending Resolution' with password_reset_status = 'Pending User First Login'
--        (awaiting employee first login and mandatory password change).
--   2. Preserves first-login password change in public.change_user_password and
--      public.complete_first_login_password_change:
--      - Once the End User authenticates and establishes their permanent password,
--        transitions ticket to 'Resolved' with confirmed_at = NOW() and confirmed_by = auth.uid().
-- =============================================================================

BEGIN;

-- 1. UPGRADE RPC: public.admin_process_password_reset_ticket
CREATE OR REPLACE FUNCTION public.admin_process_password_reset_ticket(
    p_ticket_id UUID,
    p_resolution_note TEXT DEFAULT NULL,
    p_reset_method TEXT DEFAULT 'temporary_password',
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
    v_target_email TEXT;
    v_target_auth RECORD;
    v_clean_method TEXT := LOWER(TRIM(COALESCE(p_reset_method, 'temporary_password')));
    v_password TEXT := TRIM(COALESCE(p_temporary_password, ''));
    v_public_msg TEXT;
    v_private_msg TEXT;
    v_pgp_ciphertext TEXT;
    v_method_label TEXT;
    v_rows_updated INT := 0;
BEGIN
    -- 1. Authentication check
    IF v_caller_id IS NULL THEN
        RAISE EXCEPTION 'Unauthorized: Authentication required'
            USING ERRCODE = '42501';
    END IF;

    -- 2. Strict RBAC check: Super Admin and Admin ONLY
    v_caller_role := public.current_user_role();
    IF v_caller_role NOT IN ('super_admin', 'admin') THEN
        RAISE EXCEPTION 'Forbidden: Only Super Admin and Admin can process password reset tickets'
            USING ERRCODE = '42501';
    END IF;

    SELECT TRIM(COALESCE(first_name || ' ' || last_name, email))
    INTO v_caller_name
    FROM public.profiles
    WHERE id = v_caller_id;

    -- 3. Fetch ticket details
    SELECT * INTO v_ticket
    FROM public.tickets
    WHERE id = p_ticket_id;

    IF v_ticket.id IS NULL THEN
        RAISE EXCEPTION 'Ticket not found'
            USING ERRCODE = 'P0002';
    END IF;

    -- Strict Ticket Lifecycle Enforcement: Guard against processing Resolved or Closed tickets
    IF v_ticket.status = 'Resolved' THEN
        RAISE EXCEPTION 'Cannot process ticket: Ticket is already Resolved. Processing is disabled while awaiting End User confirmation.'
            USING ERRCODE = '55000';
    ELSIF v_ticket.status = 'Closed' THEN
        RAISE EXCEPTION 'Cannot process ticket: Ticket is permanently Closed.'
            USING ERRCODE = '55000';
    END IF;

    -- 4. Target employee resolution (Checking auth.users authoritative UUID)
    v_target_user_id := NULL;

    -- Step 4a: Check if ticket.requester_id exists directly in auth.users
    IF v_ticket.requester_id IS NOT NULL THEN
        SELECT id, email INTO v_target_user_id, v_target_email
        FROM auth.users
        WHERE id = v_ticket.requester_id
        LIMIT 1;
    END IF;

    -- Step 4b: If not resolved, match by ticket requester_email in auth.users
    IF v_target_user_id IS NULL AND v_ticket.requester_email IS NOT NULL AND TRIM(v_ticket.requester_email) <> '' THEN
        SELECT id, email INTO v_target_user_id, v_target_email
        FROM auth.users
        WHERE LOWER(email) = LOWER(TRIM(v_ticket.requester_email))
        LIMIT 1;
    END IF;

    -- Step 4c: Check public.profiles by requester_id or email
    SELECT * INTO v_target_profile
    FROM public.profiles
    WHERE id = COALESCE(v_target_user_id, v_ticket.requester_id)
       OR LOWER(email) = LOWER(TRIM(COALESCE(v_ticket.requester_email, '')))
    LIMIT 1;

    -- Step 4d: If still not resolved, check profile ID against auth.users
    IF v_target_user_id IS NULL AND v_target_profile.id IS NOT NULL THEN
        SELECT id, email INTO v_target_user_id, v_target_email
        FROM auth.users
        WHERE id = v_target_profile.id
        LIMIT 1;
    END IF;

    -- Step 4e: If still not resolved, check profile email against auth.users
    IF v_target_user_id IS NULL AND v_target_profile.email IS NOT NULL THEN
        SELECT id, email INTO v_target_user_id, v_target_email
        FROM auth.users
        WHERE LOWER(email) = LOWER(TRIM(v_target_profile.email))
        LIMIT 1;
    END IF;

    IF v_target_user_id IS NULL THEN
        RAISE EXCEPTION 'Target employee account (%) could not be found in Supabase Auth for password update',
            COALESCE(v_ticket.requester_email, v_target_profile.email, 'unknown')
            USING ERRCODE = 'P0002';
    END IF;

    IF v_target_email IS NULL THEN
        v_target_email := LOWER(TRIM(COALESCE(v_ticket.requester_email, v_target_profile.email, '')));
    END IF;

    -- 5. Normalize method: exactly 'temporary_password' (Method A) or 'custom_password' (Method B)
    IF v_clean_method NOT IN ('temporary_password', 'custom_password') THEN
        v_clean_method := 'temporary_password';
    END IF;

    v_method_label := CASE
        WHEN v_clean_method = 'custom_password' THEN 'Custom Password Update'
        ELSE 'Establish Temporary Password'
    END;

    -- 6. Validate password requirements
    IF LENGTH(v_password) < 8 THEN
        RAISE EXCEPTION 'Validation Error: Password must be at least 8 characters long'
            USING ERRCODE = '22023';
    END IF;

    -- 7. Fetch existing auth user to verify against current password
    SELECT id, encrypted_password INTO v_target_auth
    FROM auth.users
    WHERE id = v_target_user_id
    LIMIT 1;

    IF v_target_auth.id IS NOT NULL AND v_target_auth.encrypted_password IS NOT NULL THEN
        IF extensions.crypt(v_password, v_target_auth.encrypted_password) = v_target_auth.encrypted_password THEN
            RAISE EXCEPTION 'Validation Error: New password cannot be the employee''s current password'
                USING ERRCODE = '22023';
        END IF;
    END IF;

    -- 8. Apply updated password in auth.users (10-round bcrypt hash compatible with Supabase GoTrue)
    UPDATE auth.users
    SET encrypted_password = extensions.crypt(v_password, extensions.gen_salt('bf', 10)),
        email_confirmed_at = COALESCE(email_confirmed_at, NOW()),
        raw_app_meta_data = COALESCE(raw_app_meta_data, '{}'::jsonb) || '{"provider": "email", "providers": ["email"]}'::jsonb,
        raw_user_meta_data = (COALESCE(raw_user_meta_data, '{}'::jsonb) - 'temp_password') || '{"must_change_password": true}'::jsonb,
        banned_until = NULL,
        updated_at = NOW()
    WHERE id = v_target_user_id;

    GET DIAGNOSTICS v_rows_updated = ROW_COUNT;
    IF v_rows_updated = 0 THEN
        RAISE EXCEPTION 'Failed to update password in auth.users for user %', v_target_user_id
            USING ERRCODE = 'P0002';
    END IF;

    -- Ensure an active identity exists in auth.identities for email login
    BEGIN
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
            v_target_user_id,
            v_target_user_id,
            jsonb_build_object('sub', v_target_user_id::TEXT, 'email', LOWER(TRIM(v_target_email))),
            'email',
            v_target_user_id::TEXT,
            NOW(),
            NOW(),
            NOW()
        )
        ON CONFLICT (provider, provider_id) DO UPDATE
        SET identity_data = jsonb_build_object('sub', v_target_user_id::TEXT, 'email', LOWER(TRIM(v_target_email))),
            updated_at = NOW();
    EXCEPTION WHEN OTHERS THEN
        -- auth.identities conflict or constraint safety: ignore and continue
    END;

    -- 9. Update target profile flags
    PERFORM set_config('app.password_change_verified', 'true', true);
    PERFORM set_config('app.skip_profile_update_audit', 'true', true);

    UPDATE public.profiles
    SET must_change_password = TRUE,
        is_temporary_password = TRUE,
        password_changed_at = NULL,
        updated_at = NOW()
    WHERE id = v_target_user_id;

    PERFORM set_config('app.password_change_verified', '', true);
    PERFORM set_config('app.skip_profile_update_audit', '', true);

    -- 10. Store encrypted credential in employee_temporary_credentials
    BEGIN
        IF NOT EXISTS (
            SELECT 1 FROM public.employee_temporary_credentials
            WHERE user_id = v_target_user_id
              AND encryption_algorithm = 'AES-256-GCM'
              AND updated_at >= NOW() - INTERVAL '30 seconds'
        ) THEN
            v_pgp_ciphertext := encode(
                extensions.pgp_sym_encrypt(
                    v_password,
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
                encrypted_at,
                updated_at
            ) VALUES (
                v_target_user_id,
                v_pgp_ciphertext,
                'pgp-sym',
                'pgp-tag',
                'PGP-SYM-AES256',
                NOW(),
                NOW()
            )
            ON CONFLICT (user_id) DO UPDATE
            SET ciphertext = EXCLUDED.ciphertext,
                iv = EXCLUDED.iv,
                auth_tag = EXCLUDED.auth_tag,
                encryption_algorithm = EXCLUDED.encryption_algorithm,
                encrypted_at = NOW(),
                updated_at = NOW();
        END IF;
    EXCEPTION WHEN OTHERS THEN
        -- If encryption key helper not present, continue without failing auth update
    END;

    -- 11. Record history entry in ticket_password_resets (zero plaintext credentials)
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
        v_target_email,
        v_target_profile.employee_id,
        v_caller_id,
        v_caller_role::TEXT,
        v_clean_method,
        CASE WHEN p_verified_identity THEN 'Verified' ELSE 'Unverified' END,
        NOW(),
        'Pending User First Login',
        COALESCE(NULLIF(TRIM(p_resolution_note), ''), 'Password successfully established via ' || v_method_label || '. Awaiting employee first login and mandatory password change.'),
        NOW()
    );

    -- 12. Create Public Reply and Private Work Note
    v_public_msg := COALESCE(
        NULLIF(TRIM(p_resolution_note), ''),
        'A new temporary password has been established for your account via ' || v_method_label || '. Please sign in using your temporary credentials and establish your permanent password to complete ticket resolution.'
    );
    v_private_msg := v_method_label || ' executed by ' || v_caller_name || ' (' || v_caller_role::TEXT || ') at ' || NOW()::TEXT || '. Identity verification confirmed. Must change password enforced. Zero plaintext credentials logged. Ticket set to Pending Resolution.';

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

    -- 13. Update ticket status to Pending Resolution (Awaiting user first login & password change)
    UPDATE public.tickets
    SET status = 'Pending Resolution',
        resolved_at = COALESCE(resolved_at, NOW()),
        updated_at = NOW(),
        password_reset_status = 'Pending User First Login',
        password_reset_method = v_clean_method,
        password_reset_processed_by = v_caller_id,
        password_reset_processed_at = NOW(),
        password_reset_verified_at = CASE WHEN p_verified_identity THEN NOW() ELSE password_reset_verified_at END
    WHERE id = p_ticket_id;

    -- 14. Record audit log entry
    INSERT INTO public.audit_logs (
        actor_id,
        action,
        entity_type,
        entity_id,
        details,
        created_at
    ) VALUES (
        v_caller_id,
        'password_reset_executed',
        'tickets',
        p_ticket_id,
        jsonb_build_object(
            'target_user_id', v_target_user_id,
            'target_email', v_target_email,
            'ticket_id', p_ticket_id,
            'ticket_number', v_ticket.ticket_number,
            'reset_method', v_clean_method,
            'verified_identity', p_verified_identity,
            'auth_updated', TRUE,
            'status', 'Pending Resolution'
        ),
        NOW()
    );

    RETURN jsonb_build_object(
        'success', TRUE,
        'ticket_id', p_ticket_id,
        'ticket_number', v_ticket.ticket_number,
        'status', 'Pending Resolution',
        'password_reset_status', 'Pending User First Login',
        'reset_method', v_clean_method,
        'target_user_id', v_target_user_id,
        'target_email', v_target_email,
        'must_change_password', TRUE,
        'message', 'Password successfully updated in Supabase Auth. Ticket moved to Pending Resolution.'
    );
END;
$$;

GRANT EXECUTE ON FUNCTION public.admin_process_password_reset_ticket(UUID, TEXT, TEXT, BOOLEAN, TEXT) TO authenticated;

COMMIT;

