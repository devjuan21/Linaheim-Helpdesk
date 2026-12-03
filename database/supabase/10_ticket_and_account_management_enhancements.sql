-- =============================================================================
-- File: 10_ticket_and_account_management_enhancements.sql
-- Module: Ticket Management, Password Workflows, Account Management & Strict IT Support RBAC
-- Order: 10
-- =============================================================================

BEGIN;

-- Preflight Guard
DO $$
BEGIN
    IF to_regclass('public.tickets') IS NULL
       OR to_regclass('public.profiles') IS NULL
       OR to_regclass('public.roles') IS NULL
       OR to_regprocedure('public.current_user_role()') IS NULL THEN
        RAISE EXCEPTION 'Precondition failed: Apply 01_init_schema.sql through 07_fix_user_deletion_and_rbac.sql first.';
    END IF;
END $$;

-- 1. Extend Tickets Table with Assignment Metadata
ALTER TABLE public.tickets ADD COLUMN IF NOT EXISTS assigned_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL;
ALTER TABLE public.tickets ADD COLUMN IF NOT EXISTS assigned_at TIMESTAMPTZ;

-- 2. Create Ticket Assignments History Table
CREATE TABLE IF NOT EXISTS public.ticket_assignments (
    id BIGSERIAL PRIMARY KEY,
    ticket_id UUID NOT NULL REFERENCES public.tickets(id) ON DELETE CASCADE,
    technician_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    assigned_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    assigned_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    unassigned_at TIMESTAMPTZ,
    status VARCHAR(50) NOT NULL DEFAULT 'active'
);

ALTER TABLE public.ticket_assignments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "ticket_assignments_select" ON public.ticket_assignments;
CREATE POLICY "ticket_assignments_select"
ON public.ticket_assignments FOR SELECT
TO authenticated
USING (
    public.current_user_role() IN ('super_admin', 'admin')
    OR (
        public.current_user_role() = 'it_support'
        AND technician_id = auth.uid()
    )
);

DROP POLICY IF EXISTS "ticket_assignments_admin_all" ON public.ticket_assignments;
CREATE POLICY "ticket_assignments_admin_all"
ON public.ticket_assignments FOR ALL
TO authenticated
USING (public.current_user_role() IN ('super_admin', 'admin'))
WITH CHECK (public.current_user_role() IN ('super_admin', 'admin'));

-- 3. Enhance Ticket Before Update Trigger: Set assigned_by and assigned_at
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

        IF (NEW.requester_id IS DISTINCT FROM OLD.requester_id)
           AND v_role NOT IN ('super_admin', 'admin') THEN
            RAISE EXCEPTION 'Unauthorized: Only Admins can modify ticket ownership or requester'
                USING ERRCODE = '42501';
        END IF;

        IF (NEW.assigned_to IS DISTINCT FROM OLD.assigned_to)
           AND v_role NOT IN ('super_admin', 'admin') THEN
            RAISE EXCEPTION 'Unauthorized: Only Admins and Super Admins can assign or reassign tickets'
                USING ERRCODE = '42501';
        END IF;

        IF NEW.priority <> OLD.priority
           AND v_role NOT IN ('super_admin', 'admin') THEN
            RAISE EXCEPTION 'Unauthorized: Only Admins and Super Admins can adjust ticket priority'
                USING ERRCODE = '42501';
        END IF;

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

    -- Track Assignment Metadata
    IF NEW.assigned_to IS DISTINCT FROM OLD.assigned_to THEN
        IF NEW.assigned_to IS NOT NULL THEN
            NEW.assigned_by := auth.uid();
            NEW.assigned_at := NOW();
        ELSE
            NEW.assigned_by := NULL;
            NEW.assigned_at := NULL;
        END IF;
    END IF;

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

    -- Status Transition Lifecycle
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

-- 4. Enhance Ticket After Update Trigger: Record Assignment History, In-System Notifications & Audit
CREATE OR REPLACE FUNCTION public.fn_tickets_after_update()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
    v_actor_id UUID := NULL;
    v_actor_name VARCHAR(150) := 'System';
    v_actor_email VARCHAR(255) := '';
BEGIN
    IF auth.uid() IS NOT NULL THEN
        SELECT p.id, LEFT(TRIM(p.first_name || ' ' || p.last_name), 150), p.email
        INTO v_actor_id, v_actor_name, v_actor_email
        FROM public.profiles p
        WHERE p.id = auth.uid();

        v_actor_name := COALESCE(NULLIF(v_actor_name, ''), 'Authenticated User');
    END IF;

    -- 1. Status Change Handling
    IF NEW.status <> OLD.status THEN
        INSERT INTO public.ticket_activity (
            ticket_id, actor_id, actor_name, activity_type,
            old_value, new_value, description, created_at
        ) VALUES (
            NEW.id, v_actor_id, v_actor_name, 'status_changed',
            OLD.status::TEXT, NEW.status::TEXT,
            'Status changed from "' || OLD.status::TEXT || '" to "' || NEW.status::TEXT || '"',
            NOW()
        );

        -- Notify End-User when ticket is marked Resolved
        IF NEW.status = 'Resolved' AND OLD.status <> 'Resolved' THEN
            IF NEW.requester_id IS NOT NULL THEN
                INSERT INTO public.notifications (
                    user_id, ticket_id, title, message, type
                ) VALUES (
                    NEW.requester_id, NEW.id,
                    'Ticket Resolved - Confirmation Required',
                    'Ticket ' || NEW.ticket_number || ' (' || NEW.subject || ') has been resolved. Please confirm resolution or reopen if needed.',
                    'ticket_resolved'
                );
            END IF;

            INSERT INTO public.audit_logs (
                actor_id, action, entity_type, entity_id, details
            ) VALUES (
                v_actor_id, 'ticket_resolved', 'tickets', NEW.id::TEXT,
                jsonb_build_object(
                    'ticket_number', NEW.ticket_number,
                    'subject', NEW.subject,
                    'resolved_by', v_actor_id,
                    'resolved_by_name', v_actor_name
                )
            );
        END IF;

        -- Audit ticket closed
        IF NEW.status = 'Closed' AND OLD.status <> 'Closed' THEN
            INSERT INTO public.audit_logs (
                actor_id, action, entity_type, entity_id, details
            ) VALUES (
                v_actor_id, 'ticket_closed', 'tickets', NEW.id::TEXT,
                jsonb_build_object(
                    'ticket_number', NEW.ticket_number,
                    'closed_by', v_actor_id
                )
            );
        END IF;
    END IF;

    -- 2. Assignment / Reassignment Handling
    IF NEW.assigned_to IS DISTINCT FROM OLD.assigned_to THEN
        -- Close active assignment entry if reassigning
        IF OLD.assigned_to IS NOT NULL THEN
            UPDATE public.ticket_assignments
            SET unassigned_at = NOW(),
                status = 'reassigned'
            WHERE ticket_id = NEW.id
              AND status = 'active';
        END IF;

        IF NEW.assigned_to IS NOT NULL THEN
            -- Record new active assignment
            INSERT INTO public.ticket_assignments (
                ticket_id, technician_id, assigned_by, assigned_at, status
            ) VALUES (
                NEW.id, NEW.assigned_to, v_actor_id, NOW(), 'active'
            );

            -- Notify assigned technician
            INSERT INTO public.notifications (
                user_id, ticket_id, title, message, type
            ) VALUES (
                NEW.assigned_to, NEW.id,
                CASE WHEN OLD.assigned_to IS NULL THEN 'New Ticket Assigned' ELSE 'Ticket Reassigned' END,
                'You have been assigned to ticket ' || NEW.ticket_number || ' (' || NEW.subject || '). Priority: ' || NEW.priority::TEXT,
                'ticket_assigned'
            );

            -- Audit log assignment/reassignment
            INSERT INTO public.audit_logs (
                actor_id, action, entity_type, entity_id, details
            ) VALUES (
                v_actor_id,
                CASE WHEN OLD.assigned_to IS NULL THEN 'ticket_assigned' ELSE 'ticket_reassigned' END,
                'tickets', NEW.id::TEXT,
                jsonb_build_object(
                    'ticket_number', NEW.ticket_number,
                    'assigned_to', NEW.assigned_to,
                    'previous_assigned_to', OLD.assigned_to,
                    'assigned_by', v_actor_id
                )
            );
        END IF;

        INSERT INTO public.ticket_activity (
            ticket_id, actor_id, actor_name, activity_type,
            old_value, new_value, description, created_at
        ) VALUES (
            NEW.id, v_actor_id, v_actor_name, 'assigned',
            OLD.assigned_to::TEXT, NEW.assigned_to::TEXT,
            CASE
                WHEN NEW.assigned_to IS NOT NULL THEN 'Ticket assigned to technician.'
                ELSE 'Ticket unassigned.'
            END,
            NOW()
        );
    END IF;

    -- 3. Priority Change Handling
    IF NEW.priority <> OLD.priority THEN
        INSERT INTO public.ticket_activity (
            ticket_id, actor_id, actor_name, activity_type,
            old_value, new_value, description, created_at
        ) VALUES (
            NEW.id, v_actor_id, v_actor_name, 'priority_changed',
            OLD.priority::TEXT, NEW.priority::TEXT,
            'Priority changed from "' || OLD.priority::TEXT || '" to "' || NEW.priority::TEXT || '"',
            NOW()
        );
    END IF;

    RETURN NEW;
END;
$$;

-- 5. Enhance Ticket After Insert Trigger: Record Ticket Creation in Audit Logs
CREATE OR REPLACE FUNCTION public.fn_tickets_after_insert()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    INSERT INTO public.ticket_activity (
        ticket_id, actor_id, actor_name, activity_type,
        old_value, new_value, description, created_at
    ) VALUES (
        NEW.id, NEW.requester_id, NEW.requester_name, 'created',
        NULL, NEW.status::TEXT,
        'Ticket submitted via ' || NEW.request_source::TEXT || '. Initial Priority: ' || NEW.priority::TEXT,
        NEW.created_at
    );

    -- Audit ticket created
    INSERT INTO public.audit_logs (
        actor_id, action, entity_type, entity_id, details
    ) VALUES (
        NEW.requester_id, 'ticket_created', 'tickets', NEW.id::TEXT,
        jsonb_build_object(
            'ticket_number', NEW.ticket_number,
            'subject', NEW.subject,
            'priority', NEW.priority::TEXT,
            'requester_email', NEW.requester_email
        )
    );

    RETURN NEW;
END;
$$;

-- 6. RPC: Process Password Reset Request Ticket
CREATE OR REPLACE FUNCTION public.admin_process_password_reset_ticket(
    p_ticket_id UUID,
    p_resolution_note TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
    v_caller_id UUID := auth.uid();
    v_caller_role public.app_role;
    v_caller_name TEXT;
    v_ticket RECORD;
BEGIN
    IF v_caller_id IS NULL THEN
        RAISE EXCEPTION 'Unauthorized: Authentication required'
            USING ERRCODE = '42501';
    END IF;

    v_caller_role := public.current_user_role();
    IF v_caller_role IS NULL THEN
        RAISE EXCEPTION 'Unauthorized: Active user role required'
            USING ERRCODE = '42501';
    END IF;

    SELECT p.first_name || ' ' || p.last_name INTO v_caller_name
    FROM public.profiles p WHERE p.id = v_caller_id;
    v_caller_name := COALESCE(TRIM(v_caller_name), 'Staff');

    SELECT * INTO v_ticket FROM public.tickets WHERE id = p_ticket_id;
    IF v_ticket.id IS NULL THEN
        RAISE EXCEPTION 'Ticket not found' USING ERRCODE = 'P0002';
    END IF;

    -- Verify authorization: Super Admin, Admin, or Assigned IT Support
    IF v_caller_role = 'it_support' AND v_ticket.assigned_to IS DISTINCT FROM v_caller_id THEN
        RAISE EXCEPTION 'Forbidden: IT Support technicians can only process tickets assigned to them'
            USING ERRCODE = '42501';
    END IF;

    IF v_caller_role NOT IN ('super_admin', 'admin', 'it_support') THEN
        RAISE EXCEPTION 'Forbidden: Insufficient privileges to process password requests'
            USING ERRCODE = '42501';
    END IF;

    -- 1. Insert Public Reply for End-User
    INSERT INTO public.ticket_messages (
        ticket_id, author_id, author_name, author_role, body, is_internal, created_at
    ) VALUES (
        p_ticket_id,
        v_caller_id,
        v_caller_name,
        CASE
            WHEN v_caller_role = 'super_admin' THEN 'Super Admin'
            WHEN v_caller_role = 'admin' THEN 'Admin'
            ELSE 'IT Support'
        END,
        COALESCE(
            NULLIF(TRIM(p_resolution_note), ''),
            'A secure password reset link has been dispatched to your corporate email address (' || v_ticket.requester_email || '). Please follow the secure instructions to set your new password.'
        ),
        FALSE,
        NOW()
    );

    -- 2. Insert Private Work Note for Diagnostic Trace
    INSERT INTO public.ticket_messages (
        ticket_id, author_id, author_name, author_role, body, is_internal, created_at
    ) VALUES (
        p_ticket_id,
        v_caller_id,
        v_caller_name,
        CASE
            WHEN v_caller_role = 'super_admin' THEN 'Super Admin'
            WHEN v_caller_role = 'admin' THEN 'Admin'
            ELSE 'IT Support'
        END,
        'Password reset authorization completed by ' || v_caller_name || ' (' || v_caller_role::TEXT || ') at ' || NOW()::TEXT || '. No credentials retrieved or stored.',
        TRUE,
        NOW()
    );

    -- 3. Update Ticket to Resolved
    UPDATE public.tickets
    SET status = 'Resolved',
        resolved_at = NOW(),
        updated_at = NOW()
    WHERE id = p_ticket_id;

    -- 4. Record Audit Log
    INSERT INTO public.audit_logs (
        actor_id, action, entity_type, entity_id, details
    ) VALUES (
        v_caller_id,
        'password_change_processed',
        'tickets',
        p_ticket_id::TEXT,
        jsonb_build_object(
            'ticket_number', v_ticket.ticket_number,
            'requester_email', v_ticket.requester_email,
            'processed_by', v_caller_id,
            'processor_role', v_caller_role::TEXT
        )
    );

    RETURN jsonb_build_object(
        'success', TRUE,
        'ticket_id', p_ticket_id,
        'ticket_number', v_ticket.ticket_number,
        'requester_email', v_ticket.requester_email,
        'status', 'Resolved'
    );
END;
$$;

GRANT EXECUTE ON FUNCTION public.admin_process_password_reset_ticket(UUID, TEXT) TO authenticated;

-- 7. RPC: Admin & Super Admin User Account Information Update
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
    SELECT p.email, r.slug, p.role_id
    INTO v_target_email, v_target_role, v_target_role_id
    FROM public.profiles p
    JOIN public.roles r ON r.id = p.role_id
    WHERE p.id = p_target_user_id;

    IF v_target_email IS NULL THEN
        RAISE EXCEPTION 'Target user profile not found' USING ERRCODE = 'P0002';
    END IF;

    -- Admin boundaries: Cannot modify Super Admin or other Admins
    IF v_caller_role = 'admin' THEN
        IF v_target_role IN ('super_admin', 'admin') THEN
            RAISE EXCEPTION 'Forbidden: Admins cannot modify Admin or Super Admin accounts'
                USING ERRCODE = '42501';
        END IF;

        IF p_role_slug IS NOT NULL AND p_role_slug NOT IN ('it_support', 'end_user') THEN
            RAISE EXCEPTION 'Forbidden: Admins can only assign IT Support or End-User roles'
                USING ERRCODE = '42501';
        END IF;
    END IF;

    -- Role resolution if changing role
    IF p_role_slug IS NOT NULL AND TRIM(p_role_slug) <> '' THEN
        IF p_role_slug = 'super_admin' AND v_caller_role <> 'super_admin' THEN
            RAISE EXCEPTION 'Forbidden: Cannot assign Super Admin role'
                USING ERRCODE = '42501';
        END IF;

        SELECT id INTO v_new_role_id FROM public.roles WHERE slug = p_role_slug;
        IF v_new_role_id IS NULL THEN
            RAISE EXCEPTION 'Invalid role slug: %', p_role_slug USING ERRCODE = '22023';
        END IF;
    ELSE
        v_new_role_id := v_target_role_id;
    END IF;

    -- Perform Update
    UPDATE public.profiles
    SET first_name = TRIM(COALESCE(p_first_name, first_name)),
        last_name = TRIM(COALESCE(p_last_name, last_name)),
        department_id = COALESCE(p_department_id, department_id),
        company_id = COALESCE(p_company_id, company_id),
        role_id = v_new_role_id,
        updated_at = NOW()
    WHERE id = p_target_user_id;

    -- Audit log
    INSERT INTO public.audit_logs (
        actor_id, action, entity_type, entity_id, details
    ) VALUES (
        v_caller_id,
        'account_modified',
        'profiles',
        p_target_user_id::TEXT,
        jsonb_build_object(
            'email', v_target_email,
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
        'role', p_role_slug
    );
END;
$$;

GRANT EXECUTE ON FUNCTION public.admin_update_user_account(UUID, TEXT, TEXT, INT, INT, TEXT) TO authenticated;

COMMIT;

