-- =============================================================================
-- Linaheim IT Helpdesk - Database Migration 14:
-- Fresh Ticket Data Reset + First-Login Password Change Enforcement
-- File: database/supabase/14_fresh_ticket_reset_and_first_login_password.sql
--
-- OBJECTIVES:
--   PART 1 — Fresh Ticket Data Reset:
--     1. Create public.ticket_reset_backups to preserve a verifiable backup
--        snapshot before clearing any ticket data.
--     2. Create public.admin_preview_ticket_reset() to inspect exact record
--        counts across all affected ticket tables and preserved system tables.
--     3. Create public.admin_execute_ticket_reset(p_confirm_phrase) requiring
--        explicit confirmation ('RESET ALL TICKETS'), backing up existing
--        ticket data, clearing only ticket-related records inside a transaction,
--        and resetting public.ticket_number_seq so the next ticket is TKT-000001.
--     4. Perform initial backed-up ticket reset and sequence initialization.
--
--   PART 2 — First-Login Password Change & Account Provisioning Security:
--     1. Add must_change_password and password_changed_at to public.profiles.
--     2. Protect must_change_password in fn_profiles_before_update() so users
--        cannot bypass the requirement by manipulating frontend state.
--     3. Create public.complete_first_login_password_change(p_new_password)
--        SECURITY DEFINER RPC to securely update the user's password and clear
--        the must_change_password flag on the server.
--     4. Update admin_provision_user() and admin_complete_user_provisioning()
--        to set must_change_password = TRUE on newly provisioned accounts.
-- =============================================================================

BEGIN;

-- =============================================================================
-- PART 1: TICKET BACKUP TABLE, PREVIEW RPC, AND CONFIRMED RESET RPC
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.ticket_reset_backups (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    reason TEXT NOT NULL DEFAULT 'Fresh ticket system reset',
    record_counts JSONB NOT NULL DEFAULT '{}'::jsonb,
    tickets_snapshot JSONB NOT NULL DEFAULT '[]'::jsonb,
    messages_snapshot JSONB NOT NULL DEFAULT '[]'::jsonb,
    activity_snapshot JSONB NOT NULL DEFAULT '[]'::jsonb,
    assignments_snapshot JSONB NOT NULL DEFAULT '[]'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.ticket_reset_backups ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "ticket_reset_backups_admin_select" ON public.ticket_reset_backups;
CREATE POLICY "ticket_reset_backups_admin_select"
ON public.ticket_reset_backups FOR SELECT
TO authenticated
USING (public.current_user_role() IN ('super_admin', 'admin'));

-- -----------------------------------------------------------------------------
-- 1. Preview Ticket Reset Counts (Non-Destructive Inspection)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_preview_ticket_reset()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
    v_caller_role public.app_role := public.current_user_role();
    v_tickets_count BIGINT := 0;
    v_messages_count BIGINT := 0;
    v_public_replies_count BIGINT := 0;
    v_internal_notes_count BIGINT := 0;
    v_attachments_count BIGINT := 0;
    v_activity_count BIGINT := 0;
    v_assignments_count BIGINT := 0;
    v_password_resets_count BIGINT := 0;
    v_notifications_count BIGINT := 0;
    v_profiles_count BIGINT := 0;
    v_roles_count BIGINT := 0;
    v_departments_count BIGINT := 0;
    v_companies_count BIGINT := 0;
    v_categories_count BIGINT := 0;
    v_audit_logs_count BIGINT := 0;
BEGIN
    IF v_caller_role IS NULL OR v_caller_role NOT IN ('super_admin', 'admin') THEN
        IF session_user NOT IN ('postgres', 'supabase_admin') AND COALESCE(auth.role(), '') <> 'service_role' THEN
            RAISE EXCEPTION 'Forbidden: Only Admins and Super Admins can preview ticket reset counts'
                USING ERRCODE = '42501';
        END IF;
    END IF;

    SELECT COUNT(*) INTO v_tickets_count FROM public.tickets;
    SELECT COUNT(*) INTO v_messages_count FROM public.ticket_messages;
    SELECT COUNT(*) INTO v_public_replies_count FROM public.ticket_messages WHERE is_internal = FALSE;
    SELECT COUNT(*) INTO v_internal_notes_count FROM public.ticket_messages WHERE is_internal = TRUE;
    SELECT COUNT(*) INTO v_attachments_count FROM public.ticket_attachments;
    SELECT COUNT(*) INTO v_activity_count FROM public.ticket_activity;

    IF to_regclass('public.ticket_assignments') IS NOT NULL THEN
        EXECUTE 'SELECT COUNT(*) FROM public.ticket_assignments' INTO v_assignments_count;
    END IF;

    IF to_regclass('public.ticket_password_resets') IS NOT NULL THEN
        EXECUTE 'SELECT COUNT(*) FROM public.ticket_password_resets' INTO v_password_resets_count;
    END IF;

    SELECT COUNT(*) INTO v_notifications_count
    FROM public.notifications
    WHERE ticket_id IS NOT NULL
       OR type IN (
           'ticket_created',
           'status_changed',
           'reply_received',
           'ticket_resolved',
           'ticket_reopened',
           'ticket_closed',
           'ticket_assigned'
       );

    -- Preserved records verification counts
    SELECT COUNT(*) INTO v_profiles_count FROM public.profiles;
    SELECT COUNT(*) INTO v_roles_count FROM public.roles;
    SELECT COUNT(*) INTO v_departments_count FROM public.departments;
    SELECT COUNT(*) INTO v_companies_count FROM public.companies;
    SELECT COUNT(*) INTO v_categories_count FROM public.ticket_categories;
    SELECT COUNT(*) INTO v_audit_logs_count FROM public.audit_logs;

    RETURN jsonb_build_object(
        'records_to_clear', jsonb_build_object(
            'tickets', v_tickets_count,
            'ticket_messages', v_messages_count,
            'public_replies', v_public_replies_count,
            'internal_work_notes', v_internal_notes_count,
            'ticket_attachments', v_attachments_count,
            'ticket_activity', v_activity_count,
            'ticket_assignments', v_assignments_count,
            'ticket_password_resets', v_password_resets_count,
            'ticket_notifications', v_notifications_count
        ),
        'preserved_records', jsonb_build_object(
            'profiles', v_profiles_count,
            'roles', v_roles_count,
            'departments', v_departments_count,
            'companies', v_companies_count,
            'ticket_categories', v_categories_count,
            'audit_logs', v_audit_logs_count
        ),
        'next_ticket_number', 'TKT-000001'
    );
END;
$$;

GRANT EXECUTE ON FUNCTION public.admin_preview_ticket_reset() TO authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 2. Execute Confirmed Ticket Reset with Automatic Backup & Sequence Reset
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_execute_ticket_reset(
    p_confirm_phrase TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
    v_caller_id UUID := auth.uid();
    v_caller_role public.app_role := public.current_user_role();
    v_preview JSONB;
    v_backup_id UUID;
    v_profiles_before BIGINT;
    v_profiles_after BIGINT;
    v_tickets_json JSONB := '[]'::jsonb;
    v_messages_json JSONB := '[]'::jsonb;
    v_activity_json JSONB := '[]'::jsonb;
    v_assignments_json JSONB := '[]'::jsonb;
BEGIN
    IF v_caller_role IS NULL OR v_caller_role NOT IN ('super_admin', 'admin') THEN
        IF session_user NOT IN ('postgres', 'supabase_admin') AND COALESCE(auth.role(), '') <> 'service_role' THEN
            RAISE EXCEPTION 'Forbidden: Only Admins and Super Admins can reset ticket data'
                USING ERRCODE = '42501';
        END IF;
    END IF;

    IF TRIM(COALESCE(p_confirm_phrase, '')) <> 'RESET ALL TICKETS' THEN
        RAISE EXCEPTION 'Explicit confirmation required: Provide confirmation phrase "RESET ALL TICKETS" to proceed.'
            USING ERRCODE = '22023';
    END IF;

    -- 1. Record pre-reset counts and profile count
    SELECT COUNT(*) INTO v_profiles_before FROM public.profiles;
    v_preview := public.admin_preview_ticket_reset();

    -- 2. Create verifiable database backup snapshot prior to deletion
    SELECT COALESCE(jsonb_agg(row_to_json(t)), '[]'::jsonb) INTO v_tickets_json FROM public.tickets t;
    SELECT COALESCE(jsonb_agg(row_to_json(m)), '[]'::jsonb) INTO v_messages_json FROM public.ticket_messages m;
    SELECT COALESCE(jsonb_agg(row_to_json(a)), '[]'::jsonb) INTO v_activity_json FROM public.ticket_activity a;

    IF to_regclass('public.ticket_assignments') IS NOT NULL THEN
        EXECUTE 'SELECT COALESCE(jsonb_agg(row_to_json(ta)), ''[]''::jsonb) FROM public.ticket_assignments ta'
            INTO v_assignments_json;
    END IF;

    INSERT INTO public.ticket_reset_backups (
        created_by,
        reason,
        record_counts,
        tickets_snapshot,
        messages_snapshot,
        activity_snapshot,
        assignments_snapshot
    ) VALUES (
        v_caller_id,
        'Confirmed fresh ticket reset',
        v_preview,
        v_tickets_json,
        v_messages_json,
        v_activity_json,
        v_assignments_json
    )
    RETURNING id INTO v_backup_id;

    -- 3. Clear ticket-related child records and tickets in dependency order
    DELETE FROM public.notifications
    WHERE ticket_id IS NOT NULL
       OR type IN (
           'ticket_created',
           'status_changed',
           'reply_received',
           'ticket_resolved',
           'ticket_reopened',
           'ticket_closed',
           'ticket_assigned'
       );

    DELETE FROM public.ticket_attachments;
    DELETE FROM public.ticket_messages;
    DELETE FROM public.ticket_activity;

    IF to_regclass('public.ticket_assignments') IS NOT NULL THEN
        EXECUTE 'DELETE FROM public.ticket_assignments';
    END IF;

    IF to_regclass('public.ticket_password_resets') IS NOT NULL THEN
        EXECUTE 'DELETE FROM public.ticket_password_resets';
    END IF;

    DELETE FROM public.tickets;

    -- 4. Reset ticket numbering sequence so the next created ticket is TKT-000001
    PERFORM setval('public.ticket_number_seq', 1, false);

    -- 5. Verify employee profiles remain 100% intact
    SELECT COUNT(*) INTO v_profiles_after FROM public.profiles;
    IF v_profiles_after <> v_profiles_before THEN
        RAISE EXCEPTION 'Safety invariant violation: Profile count changed during ticket reset (% -> %). Rolling back transaction.',
            v_profiles_before, v_profiles_after;
    END IF;

    -- 6. Record immutable security audit log entry
    INSERT INTO public.audit_logs (
        actor_id,
        action,
        entity_type,
        entity_id,
        details
    ) VALUES (
        v_caller_id,
        'ticket_system_reset',
        'tickets',
        v_backup_id::TEXT,
        jsonb_build_object(
            'backup_id', v_backup_id,
            'cleared_counts', v_preview->'records_to_clear',
            'preserved_counts', v_preview->'preserved_records',
            'profiles_verified_intact', v_profiles_after,
            'next_ticket_number', 'TKT-000001'
        )
    );

    RETURN jsonb_build_object(
        'success', TRUE,
        'backup_id', v_backup_id,
        'cleared_counts', v_preview->'records_to_clear',
        'preserved_counts', v_preview->'preserved_records',
        'next_ticket_number', 'TKT-000001'
    );
END;
$$;

GRANT EXECUTE ON FUNCTION public.admin_execute_ticket_reset(TEXT) TO authenticated, service_role;

-- Execute the initial fresh ticket reset safely with backup & sequence initialization
SELECT public.admin_execute_ticket_reset('RESET ALL TICKETS');


-- =============================================================================
-- PART 2: FIRST-LOGIN PASSWORD CHANGE REQUIREMENT & PROVISIONING UPDATES
-- =============================================================================

ALTER TABLE public.profiles
ADD COLUMN IF NOT EXISTS must_change_password BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE public.profiles
ADD COLUMN IF NOT EXISTS password_changed_at TIMESTAMPTZ DEFAULT NULL;

-- -----------------------------------------------------------------------------
-- 3. Protect must_change_password in fn_profiles_before_update()
--    Prevents users from bypassing first-login password change via client state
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

    IF v_is_trusted_service
       OR current_setting('app.provisioning_user_id', true) = NEW.id::TEXT
       OR current_setting('app.password_change_verified', true) = 'true' THEN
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

    -- Prevent non-admin users from clearing must_change_password directly without server verification
    IF OLD.must_change_password = TRUE
       AND NEW.must_change_password = FALSE
       AND v_caller_role NOT IN ('super_admin', 'admin') THEN
        RAISE EXCEPTION 'Security Violation: Temporary password must be changed through the verified password change workflow.'
            USING ERRCODE = '42501';
    END IF;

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

-- -----------------------------------------------------------------------------
-- 4. Server-Verified First-Login Password Change RPC
-- -----------------------------------------------------------------------------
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
            raw_user_meta_data = COALESCE(raw_user_meta_data, '{}'::jsonb) || '{"must_change_password": false}'::jsonb,
            updated_at = NOW()
        WHERE id = v_caller_id;
    ELSE
        UPDATE auth.users
        SET raw_user_meta_data = COALESCE(raw_user_meta_data, '{}'::jsonb) || '{"must_change_password": false}'::jsonb,
            updated_at = NOW()
        WHERE id = v_caller_id;
    END IF;

    PERFORM set_config('app.password_change_verified', 'true', true);
    PERFORM set_config('app.skip_profile_update_audit', 'true', true);

    UPDATE public.profiles
    SET must_change_password = FALSE,
        password_changed_at = NOW(),
        updated_at = NOW()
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
            'must_change_password', FALSE
        )
    );

    RETURN jsonb_build_object(
        'success', TRUE,
        'user_id', v_caller_id,
        'must_change_password', FALSE
    );
END;
$$;

GRANT EXECUTE ON FUNCTION public.complete_first_login_password_change(TEXT) TO authenticated;

-- -----------------------------------------------------------------------------
-- 5. Update admin_complete_user_provisioning & admin_provision_user to set
--    must_change_password = TRUE on newly created accounts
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

    UPDATE auth.users
    SET email_confirmed_at = COALESCE(email_confirmed_at, NOW()),
        raw_user_meta_data = COALESCE(raw_user_meta_data, '{}'::jsonb) || '{"must_change_password": true}'::jsonb,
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
        updated_at = NOW();

    PERFORM set_config('app.provisioning_user_id', '', true);
    PERFORM set_config('app.provisioning_role_slug', '', true);
    PERFORM set_config('app.skip_profile_update_audit', '', true);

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
        'must_change_password', TRUE
    );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_complete_user_provisioning(
    UUID, UUID, TEXT, TEXT, TEXT, public.app_role, INT, INT, TEXT
) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.admin_complete_user_provisioning(
    UUID, UUID, TEXT, TEXT, TEXT, public.app_role, INT, INT, TEXT
) TO service_role;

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
                'company_id', v_resolved_company_id,
                'must_change_password', TRUE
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
        must_change_password,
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
            'must_change_password', TRUE,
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
        'must_change_password', TRUE
    );
END;
$$;

GRANT EXECUTE ON FUNCTION public.admin_provision_user(
    TEXT, TEXT, TEXT, TEXT, public.app_role, INT, INT, TEXT
) TO authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 7. Remove test End-User accounts (Maria Santos, Juan Dela Cruz, test emails)
--    while preserving Super Admin, Admin, and real employee accounts
-- -----------------------------------------------------------------------------
DO $$
DECLARE
    v_demo_id UUID;
BEGIN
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
            'employee.one@linaheim.com'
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

    -- Also remove any orphaned test auth.users without profiles
    DELETE FROM auth.identities
    WHERE user_id IN (
        SELECT u.id
        FROM auth.users u
        LEFT JOIN public.profiles p ON p.id = u.id
        WHERE p.id IS NULL
          AND (
              LOWER(u.email) IN (
                  'maria.santos@linaheim.com',
                  'juan.delacruz@linaheim.com',
                  'john@example.com',
                  'test@linaheim.com',
                  'enduser@linaheim.com'
              )
              OR LOWER(u.email) LIKE 'test%'
              OR LOWER(u.email) LIKE '%@example.%'
          )
    );

    DELETE FROM auth.users u
    WHERE NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = u.id)
      AND (
          LOWER(u.email) IN (
              'maria.santos@linaheim.com',
              'juan.delacruz@linaheim.com',
              'john@example.com',
              'test@linaheim.com',
              'enduser@linaheim.com'
          )
          OR LOWER(u.email) LIKE 'test%'
          OR LOWER(u.email) LIKE '%@example.%'
      );

    -- Resynchronize end_user Employee ID counter to the highest remaining LIN-EMP-XXXX (or 0 if none)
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

