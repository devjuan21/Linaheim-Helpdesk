-- =============================================================================
-- File: 02_functions_and_triggers.sql (Order 2 of 7)
-- =============================================================================

BEGIN;

DO $$
BEGIN
    IF to_regclass('public.profiles') IS NULL
       OR to_regclass('public.roles') IS NULL
       OR to_regclass('public.tickets') IS NULL
       OR to_regclass('public.ticket_messages') IS NULL
       OR to_regclass('public.ticket_activity') IS NULL
       OR to_regclass('public.audit_logs') IS NULL
       OR to_regclass('public.ticket_number_seq') IS NULL THEN
        RAISE EXCEPTION 'Precondition failed: Core schema objects missing. Apply 01_init_schema.sql first.';
    END IF;
END $$;

-- 1. Role Lookup Helpers
CREATE OR REPLACE FUNCTION public.current_user_role()
RETURNS public.app_role
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
    SELECT r.slug
    FROM public.profiles p
    JOIN public.roles r ON r.id = p.role_id
    WHERE p.id = auth.uid()
      AND p.is_active = TRUE
    LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.role_slug_by_id(p_role_id INT)
RETURNS public.app_role
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT slug
    FROM public.roles
    WHERE id = p_role_id
    LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.current_user_role() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.current_user_role() TO authenticated, anon, service_role;

REVOKE ALL ON FUNCTION public.role_slug_by_id(INT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.role_slug_by_id(INT) TO authenticated, service_role;

-- 2. Profile Triggers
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
            v_old_target_role NOT IN ('it_support', 'end_user')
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

        IF v_caller_role = 'admin' AND v_old_target_role NOT IN ('it_support', 'end_user') THEN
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

REVOKE ALL ON FUNCTION public.fn_profiles_before_update() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_profiles_before_update ON public.profiles;
CREATE TRIGGER trg_profiles_before_update
BEFORE UPDATE ON public.profiles
FOR EACH ROW
EXECUTE FUNCTION public.fn_profiles_before_update();

CREATE OR REPLACE FUNCTION public.fn_profiles_after_update()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
    v_actor_id UUID;
BEGIN
    IF current_setting('app.skip_profile_update_audit', true) = 'true' THEN
        RETURN NEW;
    END IF;

    SELECT id INTO v_actor_id FROM public.profiles WHERE id = auth.uid();

    IF NEW.role_id IS DISTINCT FROM OLD.role_id THEN
        INSERT INTO public.audit_logs (
            actor_id,
            action,
            entity_type,
            entity_id,
            details
        ) VALUES (
            v_actor_id,
            'role_changed',
            'profiles',
            NEW.id::TEXT,
            jsonb_build_object(
                'email', NEW.email,
                'old_role', public.role_slug_by_id(OLD.role_id)::TEXT,
                'new_role', public.role_slug_by_id(NEW.role_id)::TEXT
            )
        );
    END IF;

    IF NEW.is_active IS DISTINCT FROM OLD.is_active THEN
        INSERT INTO public.audit_logs (
            actor_id,
            action,
            entity_type,
            entity_id,
            details
        ) VALUES (
            v_actor_id,
            CASE WHEN NEW.is_active THEN 'account_reactivated' ELSE 'account_deactivated' END,
            'profiles',
            NEW.id::TEXT,
            jsonb_build_object(
                'email', NEW.email,
                'role', public.role_slug_by_id(NEW.role_id)::TEXT,
                'is_active', NEW.is_active,
                'reason', NULLIF(current_setting('app.audit_reason', true), '')
            )
        );
    END IF;

    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_profiles_after_update() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_profiles_after_update ON public.profiles;
CREATE TRIGGER trg_profiles_after_update
AFTER UPDATE ON public.profiles
FOR EACH ROW
EXECUTE FUNCTION public.fn_profiles_after_update();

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

        IF v_caller_role IS DISTINCT FROM 'super_admin' THEN
            RAISE EXCEPTION 'You are not authorized to delete this profile.'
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

REVOKE ALL ON FUNCTION public.fn_profiles_before_delete() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_profiles_before_delete ON public.profiles;
CREATE TRIGGER trg_profiles_before_delete
BEFORE DELETE ON public.profiles
FOR EACH ROW
EXECUTE FUNCTION public.fn_profiles_before_delete();

-- -----------------------------------------------------------------------------
-- 3. Ticket Triggers (Atomic TKT-000001 Sequence, Role Column Guards & Workflow)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_tickets_before_insert()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
    v_valid_count INT;
    v_role public.app_role;
    v_is_trusted_service BOOLEAN;
BEGIN
    SELECT COUNT(*) INTO v_valid_count
    FROM public.ticket_subcategories
    WHERE id = NEW.subcategory_id
      AND category_id = NEW.category_id;

    IF v_valid_count = 0 THEN
        RAISE EXCEPTION 'Subcategory does not belong to the selected Category'
            USING ERRCODE = '22023';
    END IF;

    v_is_trusted_service := (
        auth.uid() IS NULL
        AND COALESCE(auth.role(), '') NOT IN ('anon', 'authenticated')
        AND (
            session_user IN ('supabase_auth_admin', 'postgres', 'supabase_admin')
            OR auth.role() = 'service_role'
        )
    );

    IF NOT v_is_trusted_service
       AND current_setting('app.system_ticket_insert', true) IS DISTINCT FROM 'true' THEN
        v_role := public.current_user_role();
        IF v_role IS NULL THEN
            RAISE EXCEPTION 'Unauthorized: Active authenticated profile required to create tickets.'
                USING ERRCODE = '42501';
        END IF;

        -- Non-admin requesters cannot spoof requester_id, pre-assign technicians, or pre-close tickets
        IF v_role NOT IN ('super_admin', 'admin') THEN
            NEW.requester_id := auth.uid();
            NEW.status := 'New';
            NEW.assigned_to := NULL;
            NEW.resolved_at := NULL;
            NEW.closed_at := NULL;
            NEW.request_source := 'portal';
        END IF;
    END IF;

    -- Always generate globally unique sequential ticket number on the server (blocks client spoofing)
    NEW.ticket_number := 'TKT-' || LPAD(nextval('public.ticket_number_seq')::TEXT, 6, '0');
    NEW.created_at := NOW();
    NEW.updated_at := NOW();
    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_tickets_before_insert() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_tickets_before_insert ON public.tickets;
CREATE TRIGGER trg_tickets_before_insert
BEFORE INSERT ON public.tickets
FOR EACH ROW
EXECUTE FUNCTION public.fn_tickets_before_insert();

CREATE OR REPLACE FUNCTION public.fn_tickets_before_update()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
    v_valid_count INT;
    v_role public.app_role;
    v_is_trusted_service BOOLEAN;
BEGIN
    IF NEW.id <> OLD.id THEN
        RAISE EXCEPTION 'Security Violation: Ticket ID is immutable.'
            USING ERRCODE = '42501';
    END IF;

    IF NEW.ticket_number <> OLD.ticket_number THEN
        RAISE EXCEPTION 'Ticket numbers are immutable and cannot be changed'
            USING ERRCODE = '42501';
    END IF;

    NEW.created_at := OLD.created_at;

    v_is_trusted_service := (
        auth.uid() IS NULL
        AND COALESCE(auth.role(), '') NOT IN ('anon', 'authenticated')
        AND (
            session_user IN ('supabase_auth_admin', 'postgres', 'supabase_admin')
            OR auth.role() = 'service_role'
        )
    );

    v_role := public.current_user_role();

    IF NOT v_is_trusted_service THEN
        IF v_role IS NULL THEN
            RAISE EXCEPTION 'Unauthorized: Active authenticated profile required.'
                USING ERRCODE = '42501';
        END IF;

        -- Ownership, assignment, and post-creation priority changes are restricted to Super Admin / Admin
        IF (NEW.requester_id IS DISTINCT FROM OLD.requester_id)
           AND v_role NOT IN ('super_admin', 'admin') THEN
            RAISE EXCEPTION 'Unauthorized: Only Admins can modify ticket ownership or requester'
                USING ERRCODE = '42501';
        END IF;

        IF (NEW.assigned_to IS DISTINCT FROM OLD.assigned_to)
           AND v_role NOT IN ('super_admin', 'admin') THEN
            RAISE EXCEPTION 'Unauthorized: Only Admins can assign or reassign tickets'
                USING ERRCODE = '42501';
        END IF;

        IF NEW.priority <> OLD.priority
           AND v_role NOT IN ('super_admin', 'admin') THEN
            RAISE EXCEPTION 'Unauthorized: Only Admins can adjust ticket priority after creation'
                USING ERRCODE = '42501';
        END IF;

        -- End-Users cannot alter core ticket metadata; may only confirm closure or reopen a Resolved ticket
        IF v_role = 'end_user' THEN
            IF OLD.requester_id IS DISTINCT FROM auth.uid() THEN
                RAISE EXCEPTION 'Unauthorized: End-Users can only update their own tickets.'
                    USING ERRCODE = '42501';
            END IF;

            IF NEW.subject <> OLD.subject
               OR NEW.description <> OLD.description
               OR NEW.category_id <> OLD.category_id
               OR NEW.subcategory_id <> OLD.subcategory_id
               OR NEW.department_id IS DISTINCT FROM OLD.department_id
               OR NEW.requester_name <> OLD.requester_name
               OR NEW.requester_email <> OLD.requester_email
               OR NEW.request_source <> OLD.request_source THEN
                RAISE EXCEPTION 'Unauthorized: End-Users cannot modify submitted ticket metadata directly; add a public reply instead.'
                    USING ERRCODE = '42501';
            END IF;

            IF NEW.status <> OLD.status THEN
                IF NOT (OLD.status = 'Resolved' AND NEW.status IN ('Closed', 'Reopened')) THEN
                    RAISE EXCEPTION 'End-Users may only confirm closure or reopen a ticket that is currently Resolved.'
                        USING ERRCODE = '42501';
                END IF;
            END IF;
        END IF;

        -- IT Support can update progress/resolution on assigned tickets only, never immutable requester fields or Closed
        IF v_role = 'it_support' THEN
            IF OLD.assigned_to IS DISTINCT FROM auth.uid() THEN
                RAISE EXCEPTION 'Unauthorized: IT Support can only update tickets assigned to them.'
                    USING ERRCODE = '42501';
            END IF;

            IF NEW.subject <> OLD.subject
               OR NEW.description <> OLD.description
               OR NEW.department_id IS DISTINCT FROM OLD.department_id
               OR NEW.requester_name <> OLD.requester_name
               OR NEW.requester_email <> OLD.requester_email
               OR NEW.request_source <> OLD.request_source THEN
                RAISE EXCEPTION 'Unauthorized: IT Support cannot modify original requester submission fields.'
                    USING ERRCODE = '42501';
            END IF;
        END IF;
    END IF;

    -- Validate Category / Subcategory integrity if changed
    IF NEW.category_id <> OLD.category_id OR NEW.subcategory_id <> OLD.subcategory_id THEN
        SELECT COUNT(*) INTO v_valid_count
        FROM public.ticket_subcategories
        WHERE id = NEW.subcategory_id
          AND category_id = NEW.category_id;

        IF v_valid_count = 0 THEN
            RAISE EXCEPTION 'Subcategory does not belong to the selected Category'
                USING ERRCODE = '22023';
        END IF;
    END IF;

    -- Enforce Resolution & Closure Workflow
    IF NEW.status = 'Resolved' AND OLD.status <> 'Resolved' THEN
        NEW.resolved_at := NOW();
    END IF;

    IF (OLD.status = 'Resolved' OR OLD.status = 'Closed')
       AND (NEW.status = 'In Progress' OR NEW.status = 'Reopened') THEN
        NEW.resolved_at := NULL;
        NEW.closed_at := NULL;
    END IF;

    IF NEW.status = 'Closed' AND OLD.status <> 'Closed' THEN
        IF v_role = 'it_support' THEN
            RAISE EXCEPTION 'IT Support cannot directly close tickets. End-User confirmation of resolution is required.'
                USING ERRCODE = '42501';
        END IF;

        IF OLD.status <> 'Resolved' THEN
            RAISE EXCEPTION 'Ticket must be Resolved before it can be Closed.'
                USING ERRCODE = '42501';
        END IF;

        NEW.closed_at := NOW();
        IF NEW.resolved_at IS NULL THEN
            NEW.resolved_at := NOW();
        END IF;
    END IF;

    NEW.updated_at := NOW();
    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_tickets_before_update() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_tickets_before_update ON public.tickets;
CREATE TRIGGER trg_tickets_before_update
BEFORE UPDATE ON public.tickets
FOR EACH ROW
EXECUTE FUNCTION public.fn_tickets_before_update();

CREATE OR REPLACE FUNCTION public.fn_tickets_after_insert()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    INSERT INTO public.ticket_activity (
        ticket_id,
        actor_id,
        actor_name,
        activity_type,
        old_value,
        new_value,
        description,
        created_at
    ) VALUES (
        NEW.id,
        NEW.requester_id,
        NEW.requester_name,
        'created',
        NULL,
        NEW.status::TEXT,
        'Ticket submitted via ' || NEW.request_source::TEXT || '. Initial Priority: ' || NEW.priority::TEXT,
        NEW.created_at
    );
    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_tickets_after_insert() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_tickets_after_insert ON public.tickets;
CREATE TRIGGER trg_tickets_after_insert
AFTER INSERT ON public.tickets
FOR EACH ROW
EXECUTE FUNCTION public.fn_tickets_after_insert();

CREATE OR REPLACE FUNCTION public.fn_tickets_after_update()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
    v_actor_id UUID := NULL;
    v_actor_name VARCHAR(150) := 'System';
BEGIN
    IF auth.uid() IS NOT NULL THEN
        SELECT p.id, LEFT(TRIM(p.first_name || ' ' || p.last_name), 150)
        INTO v_actor_id, v_actor_name
        FROM public.profiles p
        WHERE p.id = auth.uid();

        v_actor_name := COALESCE(NULLIF(v_actor_name, ''), 'Authenticated User');
    END IF;

    IF NEW.status <> OLD.status THEN
        INSERT INTO public.ticket_activity (
            ticket_id,
            actor_id,
            actor_name,
            activity_type,
            old_value,
            new_value,
            description,
            created_at
        ) VALUES (
            NEW.id,
            v_actor_id,
            v_actor_name,
            'status_changed',
            OLD.status::TEXT,
            NEW.status::TEXT,
            'Status changed from "' || OLD.status::TEXT || '" to "' || NEW.status::TEXT || '"',
            NOW()
        );
    END IF;

    IF NEW.assigned_to IS DISTINCT FROM OLD.assigned_to THEN
        INSERT INTO public.ticket_activity (
            ticket_id,
            actor_id,
            actor_name,
            activity_type,
            old_value,
            new_value,
            description,
            created_at
        ) VALUES (
            NEW.id,
            v_actor_id,
            v_actor_name,
            'assigned',
            OLD.assigned_to::TEXT,
            NEW.assigned_to::TEXT,
            CASE WHEN NEW.assigned_to IS NOT NULL THEN 'Ticket assigned to technician.' ELSE 'Ticket unassigned.' END,
            NOW()
        );
    END IF;

    IF NEW.priority <> OLD.priority THEN
        INSERT INTO public.ticket_activity (
            ticket_id,
            actor_id,
            actor_name,
            activity_type,
            old_value,
            new_value,
            description,
            created_at
        ) VALUES (
            NEW.id,
            v_actor_id,
            v_actor_name,
            'priority_changed',
            OLD.priority::TEXT,
            NEW.priority::TEXT,
            'Priority changed from "' || OLD.priority::TEXT || '" to "' || NEW.priority::TEXT || '"',
            NOW()
        );
    END IF;

    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_tickets_after_update() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_tickets_after_update ON public.tickets;
CREATE TRIGGER trg_tickets_after_update
AFTER UPDATE ON public.tickets
FOR EACH ROW
EXECUTE FUNCTION public.fn_tickets_after_update();

-- -----------------------------------------------------------------------------
-- 4. Ticket Message Triggers (Prevent Author Spoofing & Internal Note Leakage)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_ticket_messages_before_insert()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
    v_caller_id UUID := auth.uid();
    v_profile_name TEXT;
    v_role_name VARCHAR(50);
    v_role_slug public.app_role;
    v_is_trusted_service BOOLEAN;
BEGIN
    IF NEW.body IS NULL OR TRIM(NEW.body) = '' THEN
        RAISE EXCEPTION 'Message body cannot be empty.'
            USING ERRCODE = '22023';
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
        SELECT
            TRIM(p.first_name || ' ' || p.last_name),
            r.name,
            r.slug
        INTO v_profile_name, v_role_name, v_role_slug
        FROM public.profiles p
        JOIN public.roles r ON r.id = p.role_id
        WHERE p.id = v_caller_id
          AND p.is_active = TRUE
        LIMIT 1;

        IF v_role_slug IS NULL THEN
            RAISE EXCEPTION 'Unauthorized: Active authenticated profile required to post messages.'
                USING ERRCODE = '42501';
        END IF;

        IF v_role_slug = 'end_user' AND NEW.is_internal = TRUE THEN
            RAISE EXCEPTION 'Unauthorized: End-Users cannot create private internal work notes.'
                USING ERRCODE = '42501';
        END IF;

        NEW.author_id := v_caller_id;
        NEW.author_name := LEFT(COALESCE(NULLIF(v_profile_name, ''), 'User'), 150);
        NEW.author_role := COALESCE(v_role_name, 'End User');
    END IF;

    NEW.created_at := NOW();
    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_ticket_messages_before_insert() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_ticket_messages_before_insert ON public.ticket_messages;
CREATE TRIGGER trg_ticket_messages_before_insert
BEFORE INSERT ON public.ticket_messages
FOR EACH ROW
EXECUTE FUNCTION public.fn_ticket_messages_before_insert();

CREATE OR REPLACE FUNCTION public.fn_ticket_messages_after_insert()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    -- Touch parent ticket updated_at via trusted SECURITY DEFINER context
    UPDATE public.tickets
    SET updated_at = NOW()
    WHERE id = NEW.ticket_id;

    INSERT INTO public.ticket_activity (
        ticket_id,
        actor_id,
        actor_name,
        activity_type,
        new_value,
        description,
        created_at
    ) VALUES (
        NEW.ticket_id,
        NEW.author_id,
        NEW.author_name,
        'comment_added',
        CASE WHEN NEW.is_internal THEN 'internal_note' ELSE 'public_reply' END,
        CASE WHEN NEW.is_internal THEN 'Private internal work note added by technician.' ELSE 'Public reply added to conversation.' END,
        NOW()
    );

    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_ticket_messages_after_insert() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_ticket_messages_after_insert ON public.ticket_messages;
CREATE TRIGGER trg_ticket_messages_after_insert
AFTER INSERT ON public.ticket_messages
FOR EACH ROW
EXECUTE FUNCTION public.fn_ticket_messages_after_insert();

-- -----------------------------------------------------------------------------
-- 5. Unauthenticated Forgot-Password System Ticket Request RPC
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
SET search_path = public
AS $$
DECLARE
    v_category_id INT;
    v_subcategory_id INT;
    v_input_dept_id INT := NULL;
    v_profile_dept_id INT := NULL;
    v_user_id UUID := NULL;
    v_ticket_id UUID;
    v_ticket_number VARCHAR(30);
    v_clean_name TEXT := TRIM(COALESCE(p_full_name, ''));
    v_clean_email TEXT := LOWER(TRIM(COALESCE(p_email, '')));
    v_clean_reason TEXT := LEFT(TRIM(COALESCE(p_reason, '')), 1000);
BEGIN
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

    SELECT id, department_id
    INTO v_user_id, v_profile_dept_id
    FROM public.profiles
    WHERE LOWER(email) = v_clean_email
    LIMIT 1;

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
        v_user_id,
        v_clean_name,
        v_clean_email,
        COALESCE(v_profile_dept_id, v_input_dept_id),
        v_category_id,
        v_subcategory_id,
        'Password Change Request',
        CASE
            WHEN v_clean_reason <> ''
            THEN 'Password reset requested for employee ' || v_clean_name || ' (' || v_clean_email || '). Reason: ' || v_clean_reason
            ELSE 'Password reset requested for employee ' || v_clean_name || ' (' || v_clean_email || '). Identity verification required.'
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

COMMIT;
