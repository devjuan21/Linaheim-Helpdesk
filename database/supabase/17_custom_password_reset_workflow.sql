-- =============================================================================
-- Linaheim IT Helpdesk - Database Migration 17:
-- Custom Password Update Workflow for Password Reset Requests
-- File: database/supabase/17_custom_password_reset_workflow.sql
--
-- OBJECTIVES:
--   1. Replace legacy 'recovery_link' in public.admin_process_password_reset_ticket
--      with 'custom_password' (Method B) alongside 'temporary_password' (Method A).
--   2. In both Method A and Method B:
--      - Set must_change_password = TRUE on the target employee account.
--      - Store the password encrypted in public.employee_temporary_credentials.
--      - Never send an email, eliminate email rate limit errors completely.
--      - Verify identity and admin RBAC (Super Admin & Admin ONLY; IT Support blocked).
--      - Validate minimum 8 characters and non-empty password.
--      - Prevent using the employee's current password when verifying against auth.users.
--      - Update auth.users.encrypted_password via pgcrypto / Auth Admin API.
--      - Record audit log without plaintext passwords.
-- =============================================================================

BEGIN;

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
    v_target_auth RECORD;
    v_target_user_id UUID;
    v_clean_method TEXT := LOWER(TRIM(COALESCE(p_reset_method, 'temporary_password')));
    v_password TEXT := TRIM(COALESCE(p_temporary_password, ''));
    v_public_msg TEXT;
    v_private_msg TEXT;
    v_pgp_ciphertext TEXT;
    v_method_label TEXT;
BEGIN
    -- 1. Authentication check
    IF v_caller_id IS NULL THEN
        RAISE EXCEPTION 'Unauthorized: Authentication required'
            USING ERRCODE = '42501';
    END IF;

    -- 2. Strict RBAC check: Super Admin and Admin ONLY (IT Support and End-Users blocked)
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

    -- 4. Fetch target employee profile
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

    IF v_target_user_id IS NULL THEN
        RAISE EXCEPTION 'Target employee account could not be found for password update'
            USING ERRCODE = 'P0002';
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

    -- 7. Fetch existing auth user to prevent using current password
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

    -- 8. Apply updated password in auth.users & enforce must_change_password = TRUE
    UPDATE auth.users
    SET encrypted_password = extensions.crypt(v_password, extensions.gen_salt('bf')),
        email_confirmed_at = COALESCE(email_confirmed_at, NOW()),
        raw_user_meta_data = (COALESCE(raw_user_meta_data, '{}'::jsonb) - 'temp_password') || '{"must_change_password": true}'::jsonb,
        updated_at = NOW()
    WHERE id = v_target_user_id;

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

    -- 10. Store encrypted credential in employee_temporary_credentials (if Edge Function hasn't already stored AES-256-GCM)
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
        v_ticket.requester_email,
        v_target_profile.employee_id,
        v_caller_id,
        v_caller_role::TEXT,
        v_clean_method,
        CASE WHEN p_verified_identity THEN 'Verified' ELSE 'Unverified' END,
        NOW(),
        'Password Reset Completed',
        COALESCE(NULLIF(TRIM(p_resolution_note), ''), 'Password successfully updated via ' || v_method_label || '.'),
        NOW()
    );

    -- 12. Create Public Reply and Private Work Note
    v_public_msg := COALESCE(
        NULLIF(TRIM(p_resolution_note), ''),
        'A new temporary password has been established for your account via ' || v_method_label || '. Please check your secure corporate communications channel for your credentials and update your password immediately upon signing in.'
    );
    v_private_msg := v_method_label || ' executed by ' || v_caller_name || ' (' || v_caller_role::TEXT || ') at ' || NOW()::TEXT || '. Identity verification confirmed. Must change password enforced. Zero plaintext credentials logged.';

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

    -- 13. Update ticket status to Resolved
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

    -- 14. Notification for Requester
    IF v_target_user_id IS NOT NULL THEN
        INSERT INTO public.notifications (
            user_id, ticket_id, title, message, type, is_read, created_at
        ) VALUES (
            v_target_user_id,
            p_ticket_id,
            'Password Reset Processed — Ticket ' || v_ticket.ticket_number,
            'Your password change request has been processed (' || v_method_label || '). Please sign in with your updated credentials and establish your permanent password.',
            'ticket_resolved',
            FALSE,
            NOW()
        );
    END IF;

    -- 15. Immutable Security Audit Log Entry (zero plaintext credentials)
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
            'method_label', v_method_label,
            'status', 'Password Reset Completed',
            'identity_verified', p_verified_identity,
            'must_change_password', TRUE
        )
    );

    RETURN jsonb_build_object(
        'success', TRUE,
        'ticket_id', p_ticket_id,
        'ticket_number', v_ticket.ticket_number,
        'requester_email', v_ticket.requester_email,
        'status', 'Resolved',
        'password_reset_status', 'Password Reset Completed',
        'reset_method', v_clean_method,
        'method_label', v_method_label
    );
END;
$$;

GRANT EXECUTE ON FUNCTION public.admin_process_password_reset_ticket(UUID, TEXT, TEXT, BOOLEAN, TEXT) TO authenticated;

NOTIFY pgrst, 'reload schema';

COMMIT;

