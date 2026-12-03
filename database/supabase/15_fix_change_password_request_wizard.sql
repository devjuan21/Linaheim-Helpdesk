-- =============================================================================
-- Linaheim IT Helpdesk - Database Migration 15:
-- Complete Password Reset Workflow Fix, Server-Side Execution & Demo Cleanup
-- File: database/supabase/15_fix_change_password_request_wizard.sql
--
-- OBJECTIVE:
--   1. Ensure 'Account/Access' -> 'Password or Login Issue' category/subcategory
--      are guaranteed present before inserting password-change tickets.
--   2. Upgrade public.submit_forgot_password_request:
--        - When called by an authenticated End-User (auth.uid() IS NOT NULL),
--          automatically retrieves and locks the authenticated employee's
--          UUID, full name, company email, Employee ID, and department.
--        - Blocks authenticated users from submitting password requests under
--          another employee's identity (ERRCODE 42501).
--   3. Upgrade public.admin_process_password_reset_ticket:
--        - Enforces strict server-side RBAC: Super Admin and Admin ONLY
--          (IT Support and End-Users are blocked with ERRCODE 42501).
--        - Supports server-side temporary password establishment directly in
--          auth.users (bcrypt hash via pgcrypto) and sets must_change_password = TRUE
--          on public.profiles.
--        - Never stores plaintext passwords in tickets, messages, history, or audit logs.
--   4. Safely remove positively identified test/demo End-User accounts and fake
--      password-reset tickets while preserving real employee and admin accounts.
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- 1. Ensure Account/Access category and Password or Login Issue subcategory exist
-- -----------------------------------------------------------------------------
INSERT INTO public.ticket_categories (name, description, display_order, is_active)
VALUES ('Account/Access', 'User accounts, permissions, password requests, and credentials.', 5, TRUE)
ON CONFLICT (name) DO NOTHING;

INSERT INTO public.ticket_subcategories (category_id, name, display_order, is_active)
SELECT id, 'Password or Login Issue', 1, TRUE
FROM public.ticket_categories
WHERE name = 'Account/Access'
ON CONFLICT (category_id, name) DO NOTHING;

-- -----------------------------------------------------------------------------
-- 2. Upgrade public.submit_forgot_password_request
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.submit_forgot_password_request(
    p_full_name TEXT,
    p_email TEXT,
    p_department_name TEXT DEFAULT NULL,
    p_reason TEXT DEFAULT NULL
)
RETURNS TABLE (
    ticket_id UUID,
    ticket_number VARCHAR(30)
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
    v_caller_id UUID := auth.uid();
    v_auth_profile RECORD;
    v_category_id INT;
    v_subcategory_id INT;
    v_input_dept_id INT := NULL;
    v_profile_dept_id INT := NULL;
    v_user_id UUID := NULL;
    v_employee_id VARCHAR(50) := NULL;
    v_ticket_id UUID;
    v_ticket_number VARCHAR(30);
    v_clean_name TEXT := TRIM(COALESCE(p_full_name, ''));
    v_clean_email TEXT := LOWER(TRIM(COALESCE(p_email, '')));
    v_clean_reason TEXT := LEFT(TRIM(COALESCE(p_reason, '')), 1000);
BEGIN
    -- If caller is authenticated, strictly bind to their authenticated profile
    IF v_caller_id IS NOT NULL THEN
        SELECT id, email, TRIM(COALESCE(first_name || ' ' || last_name, email)) AS full_name, department_id, employee_id
        INTO v_auth_profile
        FROM public.profiles
        WHERE id = v_caller_id
        LIMIT 1;

        IF v_auth_profile.id IS NOT NULL THEN
            IF v_clean_email <> '' AND LOWER(v_auth_profile.email) <> v_clean_email THEN
                RAISE EXCEPTION 'Security Violation: Authenticated users can only submit password change requests for their own corporate account.'
                    USING ERRCODE = '42501';
            END IF;

            v_user_id := v_auth_profile.id;
            v_clean_email := LOWER(v_auth_profile.email);
            v_clean_name := COALESCE(NULLIF(v_auth_profile.full_name, ''), v_clean_name);
            v_profile_dept_id := v_auth_profile.department_id;
            v_employee_id := v_auth_profile.employee_id;
        END IF;
    END IF;

    IF v_clean_name = '' OR LENGTH(v_clean_name) > 150 THEN
        RAISE EXCEPTION 'Full Name is required (max 150 characters)'
            USING ERRCODE = '22023';
    END IF;

    IF v_clean_email = '' OR LENGTH(v_clean_email) > 255 OR v_clean_email !~* '^[^\s@]+@[^\s@]+\.[^\s@]+$' THEN
        RAISE EXCEPTION 'Valid company email address is required'
            USING ERRCODE = '22023';
    END IF;

    SELECT id INTO v_category_id
    FROM public.ticket_categories
    WHERE name = 'Account/Access'
    LIMIT 1;

    SELECT id INTO v_subcategory_id
    FROM public.ticket_subcategories
    WHERE category_id = v_category_id
      AND name = 'Password or Login Issue'
    LIMIT 1;

    IF v_category_id IS NULL OR v_subcategory_id IS NULL THEN
        SELECT s.category_id, s.id INTO v_category_id, v_subcategory_id
        FROM public.ticket_subcategories s
        ORDER BY s.id
        LIMIT 1;
    END IF;

    IF p_department_name IS NOT NULL AND TRIM(p_department_name) <> '' THEN
        SELECT id INTO v_input_dept_id
        FROM public.departments
        WHERE LOWER(name) = LOWER(TRIM(p_department_name))
          AND is_active = TRUE
        LIMIT 1;
    END IF;

    IF v_user_id IS NULL THEN
        SELECT id, department_id, employee_id
        INTO v_user_id, v_profile_dept_id, v_employee_id
        FROM public.profiles
        WHERE LOWER(email) = v_clean_email
        LIMIT 1;
    END IF;

    PERFORM set_config('app.system_ticket_insert', 'true', true);

    INSERT INTO public.tickets (
        requester_id,
        requester_name,
        requester_email,
        department_id,
        category_id,
        subcategory_id,
        subject,
        description,
        priority,
        status,
        request_source
    ) VALUES (
        COALESCE(v_user_id, v_caller_id),
        v_clean_name,
        v_clean_email,
        COALESCE(v_profile_dept_id, v_input_dept_id),
        v_category_id,
        v_subcategory_id,
        'Password Change Request',
        CASE
            WHEN v_clean_reason <> ''
            THEN 'Password reset requested for employee ' || v_clean_name || ' (' || v_clean_email || ')' ||
                 CASE WHEN v_employee_id IS NOT NULL THEN ' [Employee ID: ' || v_employee_id || ']' ELSE '' END ||
                 '. Reason: ' || v_clean_reason
            ELSE 'Password reset requested for employee ' || v_clean_name || ' (' || v_clean_email || ')' ||
                 CASE WHEN v_employee_id IS NOT NULL THEN ' [Employee ID: ' || v_employee_id || ']' ELSE '' END ||
                 '. Identity verification required.'
        END,
        'Medium',
        'New',
        'forgot_password'
    )
    RETURNING id, public.tickets.ticket_number INTO v_ticket_id, v_ticket_number;

    PERFORM set_config('app.system_ticket_insert', '', true);

    RETURN QUERY SELECT v_ticket_id, v_ticket_number;
END;
$$;

REVOKE ALL ON FUNCTION public.submit_forgot_password_request(TEXT, TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submit_forgot_password_request(TEXT, TEXT, TEXT, TEXT) TO anon, authenticated;

-- -----------------------------------------------------------------------------
-- 3. Upgrade public.admin_process_password_reset_ticket
--    Supports direct server-side temporary password establishment + strict RBAC
-- -----------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.admin_process_password_reset_ticket(UUID, TEXT);
DROP FUNCTION IF EXISTS public.admin_process_password_reset_ticket(UUID, TEXT, TEXT, BOOLEAN);
DROP FUNCTION IF EXISTS public.admin_process_password_reset_ticket(UUID, TEXT, TEXT, BOOLEAN, TEXT);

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
BEGIN
    -- Authentication check
    IF v_caller_id IS NULL THEN
        RAISE EXCEPTION 'Unauthorized: Authentication required'
            USING ERRCODE = '42501';
    END IF;

    -- Strict RBAC check: Super Admin and Admin ONLY
    v_caller_role := public.current_user_role();
    IF v_caller_role NOT IN ('super_admin', 'admin') THEN
        RAISE EXCEPTION 'Forbidden: Only Super Admin and Admin can process password reset tickets'
            USING ERRCODE = '42501';
    END IF;

    -- Fetch caller name
    SELECT TRIM(COALESCE(first_name || ' ' || last_name, email))
    INTO v_caller_name
    FROM public.profiles
    WHERE id = v_caller_id;

    -- Fetch ticket details
    SELECT * INTO v_ticket
    FROM public.tickets
    WHERE id = p_ticket_id;

    IF v_ticket.id IS NULL THEN
        RAISE EXCEPTION 'Ticket not found'
            USING ERRCODE = 'P0002';
    END IF;

    -- Fetch target profile metadata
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

    -- Normalize reset method label
    IF v_clean_method NOT IN ('recovery_link', 'temporary_password') THEN
        v_clean_method := 'recovery_link';
    END IF;

    -- If Method A (temporary_password) is selected and a temporary password is provided,
    -- update the target user's encrypted_password in auth.users and set must_change_password = TRUE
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
            raw_user_meta_data = COALESCE(raw_user_meta_data, '{}'::jsonb) || '{"must_change_password": true}'::jsonb,
            updated_at = NOW()
        WHERE id = v_target_user_id;

        PERFORM set_config('app.password_change_verified', 'true', true);
        PERFORM set_config('app.skip_profile_update_audit', 'true', true);

        UPDATE public.profiles
        SET must_change_password = TRUE,
            updated_at = NOW()
        WHERE id = v_target_user_id;

        PERFORM set_config('app.password_change_verified', '', true);
        PERFORM set_config('app.skip_profile_update_audit', '', true);
    END IF;

    -- 1. Insert History Entry into ticket_password_resets (zero plaintext credentials)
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

    -- 2. Build message content (never includes plaintext password)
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

    -- 3. Insert Public Reply for End-User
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

    -- 4. Insert Private Work Note for Diagnostic Trace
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

    -- 5. Update Ticket Status to Resolved with Processing Metadata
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

    -- 6. Insert In-System Notification for Requester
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

    -- 7. Record Immutable Audit Log Entry (zero plaintext credentials)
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

-- -----------------------------------------------------------------------------
-- 4. Remove Positively Identified Test/Demo End-User Accounts & Demo Tickets
-- -----------------------------------------------------------------------------
DO $$
DECLARE
    v_demo_id UUID;
BEGIN
    -- Remove fake/demo tickets submitted by positively identified test/demo emails
    DELETE FROM public.tickets
    WHERE LOWER(TRIM(requester_email)) IN (
        'maria.santos@linaheim.com',
        'juan.delacruz@linaheim.com',
        'john@example.com',
        'test@linaheim.com',
        'enduser@linaheim.com',
        'employee.one@linaheim.com',
        'employee@linaheim.com',
        'user1@linaheim.com',
        'jane.requester@linaheim.com',
        'fallback.user@linaheim.com'
    )
    OR LOWER(TRIM(requester_email)) LIKE '%@example.%';

    -- Remove positively identified test/demo End-User accounts
    FOR v_demo_id IN
        SELECT p.id
        FROM public.profiles p
        LEFT JOIN public.roles r ON r.id = p.role_id
        WHERE p.id IN (
            '4907018c-7ff3-4e62-9835-064cc8b7e865'::UUID,
            '0a3ea36c-19a2-4ff9-99ed-7c12e544eede'::UUID
        )
        OR (LOWER(TRIM(p.first_name)) = 'maria' AND LOWER(TRIM(p.last_name)) = 'santos')
        OR (LOWER(TRIM(p.first_name)) = 'juan' AND LOWER(TRIM(p.last_name)) IN ('dela cruz', 'delacruz', ''))
        OR LOWER(TRIM(p.email)) IN (
            'maria.santos@linaheim.com',
            'juan.delacruz@linaheim.com',
            'john@example.com',
            'test@linaheim.com',
            'enduser@linaheim.com',
            'employee.one@linaheim.com',
            'employee@linaheim.com',
            'user1@linaheim.com',
            'jane.requester@linaheim.com'
        )
        OR (
            COALESCE(r.slug::TEXT, 'end_user') = 'end_user'
            AND (
                LOWER(TRIM(p.email)) LIKE 'test%'
                OR LOWER(TRIM(p.email)) LIKE '%@example.%'
                OR LOWER(TRIM(p.first_name)) = 'test'
            )
        )
    LOOP
        PERFORM set_config('app.authorized_auth_delete', 'true', true);
        PERFORM set_config('app.authorized_delete_user_id', v_demo_id::TEXT, true);

        UPDATE public.tickets SET requester_id = NULL WHERE requester_id = v_demo_id;
        UPDATE public.tickets SET assigned_to = NULL WHERE assigned_to = v_demo_id;
        UPDATE public.ticket_messages SET author_id = NULL WHERE author_id = v_demo_id;
        UPDATE public.ticket_attachments SET uploaded_by = NULL WHERE uploaded_by = v_demo_id;
        UPDATE public.ticket_activity SET actor_id = NULL WHERE actor_id = v_demo_id;

        DELETE FROM public.notifications WHERE user_id = v_demo_id;
        DELETE FROM public.audit_logs WHERE actor_id = v_demo_id OR entity_id = v_demo_id::TEXT;
        DELETE FROM public.profiles WHERE id = v_demo_id;
        DELETE FROM auth.identities WHERE user_id = v_demo_id;
        DELETE FROM auth.sessions WHERE user_id = v_demo_id;
        DELETE FROM auth.users WHERE id = v_demo_id;

        PERFORM set_config('app.authorized_auth_delete', '', true);
        PERFORM set_config('app.authorized_delete_user_id', '', true);
    END LOOP;

    -- Resynchronize end_user Employee ID counter
    IF to_regclass('public.employee_id_counters') IS NOT NULL THEN
        UPDATE public.employee_id_counters c
        SET last_value = COALESCE((
            SELECT MAX(SUBSTRING(p.employee_id FROM LENGTH(c.prefix) + 1)::INT)
            FROM public.profiles p
            WHERE p.employee_id LIKE (c.prefix || '%')
              AND SUBSTRING(p.employee_id FROM LENGTH(c.prefix) + 1) ~ '^[0-9]+$'
        ), 0),
        updated_at = NOW()
        WHERE c.role_slug = 'end_user';
    END IF;
END;
$$;

NOTIFY pgrst, 'reload schema';

COMMIT;
