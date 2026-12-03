-- =============================================================================
-- Migration 23: Fix Password Reset Request Execution Lifecycle
--
-- Objective:
--   1. Correct the password reset execution workflow in public.admin_process_password_reset_ticket:
--      - When Admin/Super Admin processes a password reset ticket in Step 4, transition the
--        ticket to 'Pending Resolution' with password_reset_status = 'Pending User First Login'
--        (instead of prematurely setting status = 'Resolved').
--      - This resolves the database trigger exception:
--        "Ticket must be in Pending Resolution before it can be confirmed as Resolved."
--      - Enforces must_change_password = TRUE and is_temporary_password = TRUE on the target profile.
--   2. Complete the confirmation lifecycle in public.complete_first_login_password_change
--      and public.change_user_password:
--      - When the employee signs in with their temporary credentials and successfully establishes
--        their new permanent password, transition their associated password reset ticket(s)
--        from 'Pending Resolution' to 'Resolved' with confirmed_at = NOW() and confirmed_by = auth.uid().
--      - Preserves all audit logs, notifications, and security trigger validations.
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
    -- This complies with validate_ticket_status_transition and avoids premature direct resolution.
    UPDATE public.tickets
    SET status = 'Pending Resolution',
        resolved_at = COALESCE(resolved_at, NOW()),
        updated_at = NOW(),
        password_reset_status = 'Pending User First Login',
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
            'Your password change request has been processed (' || v_method_label || '). Please sign in with your temporary credentials and set your new permanent password.',
            'ticket_status_changed',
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
            'ticket_status', 'Pending Resolution',
            'status', 'Pending User First Login',
            'identity_verified', p_verified_identity,
            'must_change_password', TRUE
        )
    );

    RETURN jsonb_build_object(
        'success', TRUE,
        'ticket_id', p_ticket_id,
        'ticket_number', v_ticket.ticket_number,
        'requester_email', v_ticket.requester_email,
        'status', 'Pending Resolution',
        'password_reset_status', 'Pending User First Login',
        'reset_method', v_clean_method,
        'method_label', v_method_label,
        'must_change_password', TRUE
    );
END;
$$;

GRANT EXECUTE ON FUNCTION public.admin_process_password_reset_ticket(UUID, TEXT, TEXT, BOOLEAN, TEXT) TO authenticated;


-- 2. UPGRADE RPC: public.complete_first_login_password_change
-- Transitions associated password reset tickets from 'Pending Resolution' to 'Resolved'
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

    -- Confirm ticket resolution: Transition pending password reset ticket to Resolved
    -- Triggers validate_ticket_status_transition (valid because OLD.status = 'Pending Resolution')
    -- and fn_tickets_after_update (logs ticket_activity, audit_logs, and notifications).
    UPDATE public.tickets
    SET status = 'Resolved',
        password_reset_status = 'Resolved',
        confirmed_at = v_changed_at,
        confirmed_by = v_caller_id,
        resolved_at = COALESCE(resolved_at, v_changed_at),
        updated_at = v_changed_at
    WHERE requester_id = v_caller_id
      AND status = 'Pending Resolution'
      AND (
          password_reset_status IS NOT NULL
          OR subject ILIKE '%password%'
          OR description ILIKE '%password%'
      );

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


-- 3. UPGRADE RPC: public.change_user_password
-- Confirms ticket resolution when employee changes password via self-service verification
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

    -- 8. Confirm ticket resolution: Transition pending password reset ticket to Resolved
    UPDATE public.tickets
    SET status = 'Resolved',
        password_reset_status = 'Resolved',
        confirmed_at = v_changed_at,
        confirmed_by = v_caller_id,
        resolved_at = COALESCE(resolved_at, v_changed_at),
        updated_at = v_changed_at
    WHERE requester_id = v_caller_id
      AND status = 'Pending Resolution'
      AND (
          password_reset_status IS NOT NULL
          OR subject ILIKE '%password%'
          OR description ILIKE '%password%'
      );

    -- 9. Record security audit log entry (zero plaintext passwords)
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


-- 4. UPGRADE TRIGGER FUNCTION: public.validate_ticket_status_transition
-- Ensures proper lifecycle enforcement while allowing Super Admin and Admin full management authority
CREATE OR REPLACE FUNCTION public.validate_ticket_status_transition()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
    v_role public.app_role;
BEGIN
    v_role := public.current_user_role();

    -- Invariant: Resolved tickets cannot be updated back to New
    IF OLD.status = 'Resolved' AND NEW.status = 'New' THEN
        RAISE EXCEPTION 'Invalid transition: Resolved tickets cannot be reset to New.'
            USING ERRCODE = '22023';
    END IF;

    -- Invariant: Resolved tickets cannot be moved to In Progress directly without Reopened status
    IF OLD.status = 'Resolved' AND NEW.status = 'In Progress' THEN
        RAISE EXCEPTION 'Invalid transition: Resolved tickets must be Reopened before moving to In Progress.'
            USING ERRCODE = '22023';
    END IF;

    -- Invariant: Closed status is completely removed / deprecated
    IF NEW.status = 'Closed' THEN
        RAISE EXCEPTION 'Invalid ticket status: Closed is deprecated. Tickets conclude in Resolved status.'
            USING ERRCODE = '22023';
    END IF;

    -- Automatic timestamp updates
    IF NEW.status = 'Pending Resolution' AND OLD.status <> 'Pending Resolution' THEN
        NEW.resolved_at := COALESCE(NEW.resolved_at, NOW());
    END IF;

    -- Transition to Resolved (Confirmation of Resolution)
    IF NEW.status = 'Resolved' AND OLD.status <> 'Resolved' THEN
        -- IT Support technicians cannot directly confirm resolution without End-User/Admin
        IF v_role = 'it_support' THEN
            RAISE EXCEPTION 'IT Support cannot directly confirm resolution. End-User confirmation is required.'
                USING ERRCODE = '42501';
        END IF;

        -- Must transition from Pending Resolution (or already verified)
        IF OLD.status <> 'Pending Resolution' AND OLD.status <> 'Resolved' THEN
            RAISE EXCEPTION 'Ticket must be in Pending Resolution before it can be confirmed as Resolved.'
                USING ERRCODE = '42501';
        END IF;

        NEW.confirmed_at := COALESCE(NEW.confirmed_at, NOW());
        NEW.confirmed_by := COALESCE(NEW.confirmed_by, auth.uid(), NEW.requester_id);
        NEW.closed_by := COALESCE(NEW.closed_by, NEW.confirmed_by);
        NEW.resolved_at := COALESCE(NEW.resolved_at, NOW());
    END IF;

    -- Reopening clears resolution and confirmation timestamps
    IF (OLD.status = 'Pending Resolution' OR OLD.status = 'Resolved')
       AND (NEW.status = 'In Progress' OR NEW.status = 'Reopened') THEN
        NEW.resolved_at := NULL;
        NEW.closed_at := NULL;
        NEW.confirmed_at := NULL;
        NEW.confirmed_by := NULL;
        NEW.closed_by := NULL;
    END IF;

    NEW.updated_at := NOW();
    RETURN NEW;
END;
$$;

COMMIT;

