-- =============================================================================
-- Linaheim IT Helpdesk — Reopened Ticket Workflow & Role-Based Notifications
-- Safe, non-destructive migration (Migration 35).
--
--   1. Ensures 'Pending Resolution' and 'Reopened' exist on public.ticket_status.
--   2. Adds non-destructive reopen-tracking columns on public.tickets:
--        previous_assigned_to, return_reason, returned_at, return_count
--      and idempotency column event_key on public.notifications.
--   3. Adds targeted indexes for foreign keys, reopen analytics, and idempotency.
--   4. Updates fn_tickets_before_update() to enforce the Reopened workflow:
--        - End User rejection/reopen (Pending Resolution / Resolved -> Reopened)
--          clears assigned_to into previous_assigned_to so Admin/Super Admin
--          reviews and reassigns before IT Support receives it again.
--        - Admin reassignment keeps status = 'Reopened' so the assigned
--          technician explicitly selects Start Working to move to 'In Progress'.
--   5. Updates fn_tickets_after_insert() & fn_tickets_after_update() (SECURITY DEFINER)
--      to persist append-only audit_logs, ticket_activity, and role-scoped
--      idempotent notifications.
--   6. Ensures all 7 core tables are in supabase_realtime while preserving RLS.
-- =============================================================================

ALTER TYPE public.ticket_status ADD VALUE IF NOT EXISTS 'Pending Resolution';
ALTER TYPE public.ticket_status ADD VALUE IF NOT EXISTS 'Reopened';

BEGIN;

-- Step 1: Non-destructive tracking columns on public.tickets & public.notifications
ALTER TABLE public.tickets
    ADD COLUMN IF NOT EXISTS previous_assigned_to UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS return_reason TEXT,
    ADD COLUMN IF NOT EXISTS returned_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS return_count INTEGER NOT NULL DEFAULT 0;

ALTER TABLE public.notifications
    ADD COLUMN IF NOT EXISTS event_key VARCHAR(160);

-- Step 2: Targeted indexes
CREATE INDEX IF NOT EXISTS idx_tickets_previous_assigned
    ON public.tickets (previous_assigned_to)
    WHERE previous_assigned_to IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_tickets_returned_at
    ON public.tickets (returned_at DESC)
    WHERE returned_at IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_activity_return_reopen_events
    ON public.ticket_activity (created_at DESC, ticket_id)
    WHERE activity_type IN ('ticket_reopened', 'ticket_returned', 'status_change', 'status_changed');

CREATE UNIQUE INDEX IF NOT EXISTS ux_notifications_user_event_key
    ON public.notifications (user_id, event_key)
    WHERE event_key IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS ux_notifications_user_ticket_created
    ON public.notifications (user_id, ticket_id, type)
    WHERE ticket_id IS NOT NULL AND type = 'ticket_created';

-- Step 3: Enforce Reopened workflow & field-level RBAC in BEFORE UPDATE trigger
CREATE OR REPLACE FUNCTION public.fn_tickets_before_update()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
    v_valid_count INT := 0;
    v_role VARCHAR(50);
    v_is_end_user_reopen BOOLEAN := FALSE;
BEGIN
    v_role := public.current_user_role();

    -- Detect authorized End-User rejection/reopen (Pending Resolution / Resolved -> Reopened)
    IF v_role = 'end_user'
       AND OLD.requester_id = auth.uid()
       AND OLD.status::TEXT IN ('Pending Resolution', 'Resolved')
       AND NEW.status::TEXT = 'Reopened' THEN
        v_is_end_user_reopen := TRUE;
    END IF;

    -- Field-level RBAC enforcement for authenticated callers
    IF auth.uid() IS NOT NULL THEN
        IF v_role IS NULL THEN
            RAISE EXCEPTION 'Unauthorized: Active authenticated profile required.'
                USING ERRCODE = '42501';
        END IF;

        IF (NEW.requester_id IS DISTINCT FROM OLD.requester_id)
           AND v_role NOT IN ('super_admin', 'admin') THEN
            RAISE EXCEPTION 'Unauthorized: Only Admins can modify ticket ownership or requester.'
                USING ERRCODE = '42501';
        END IF;

        -- Only Admins may assign/reassign tickets; the sole exception is automatic
        -- unassignment to NULL when the ticket owner reopens a ticket for Admin review.
        IF (NEW.assigned_to IS DISTINCT FROM OLD.assigned_to)
           AND v_role NOT IN ('super_admin', 'admin')
           AND NOT (v_is_end_user_reopen AND NEW.assigned_to IS NULL) THEN
            RAISE EXCEPTION 'Unauthorized: Only Admins can assign or reassign tickets.'
                USING ERRCODE = '42501';
        END IF;

        IF (NEW.priority IS DISTINCT FROM OLD.priority)
           AND v_role NOT IN ('super_admin', 'admin') THEN
            RAISE EXCEPTION 'Unauthorized: Only Admins can adjust ticket priority after creation.'
                USING ERRCODE = '42501';
        END IF;

        IF v_role = 'end_user' THEN
            IF OLD.requester_id IS DISTINCT FROM auth.uid() THEN
                RAISE EXCEPTION 'Unauthorized: End-Users can only update their own tickets.'
                    USING ERRCODE = '42501';
            END IF;

            IF NEW.subject IS DISTINCT FROM OLD.subject
               OR NEW.description IS DISTINCT FROM OLD.description
               OR NEW.category_id IS DISTINCT FROM OLD.category_id
               OR NEW.subcategory_id IS DISTINCT FROM OLD.subcategory_id
               OR NEW.department_id IS DISTINCT FROM OLD.department_id
               OR NEW.requester_name IS DISTINCT FROM OLD.requester_name
               OR NEW.requester_email IS DISTINCT FROM OLD.requester_email
               OR NEW.request_source IS DISTINCT FROM OLD.request_source
               OR NEW.ticket_number IS DISTINCT FROM OLD.ticket_number THEN
                RAISE EXCEPTION 'Unauthorized: End-Users cannot modify submitted ticket metadata directly.'
                    USING ERRCODE = '42501';
            END IF;
        END IF;

        IF v_role = 'it_support' THEN
            IF OLD.assigned_to IS DISTINCT FROM auth.uid() THEN
                RAISE EXCEPTION 'Unauthorized: IT Support can only update tickets assigned to them.'
                    USING ERRCODE = '42501';
            END IF;

            IF NEW.status::TEXT = 'Reopened' AND OLD.status::TEXT <> 'Reopened' THEN
                RAISE EXCEPTION 'Unauthorized: IT Support cannot reopen tickets directly.'
                    USING ERRCODE = '42501';
            END IF;

            IF NEW.subject IS DISTINCT FROM OLD.subject
               OR NEW.description IS DISTINCT FROM OLD.description
               OR NEW.department_id IS DISTINCT FROM OLD.department_id
               OR NEW.requester_name IS DISTINCT FROM OLD.requester_name
               OR NEW.requester_email IS DISTINCT FROM OLD.requester_email
               OR NEW.request_source IS DISTINCT FROM OLD.request_source
               OR NEW.ticket_number IS DISTINCT FROM OLD.ticket_number THEN
                RAISE EXCEPTION 'Unauthorized: IT Support cannot modify original requester submission fields.'
                    USING ERRCODE = '42501';
            END IF;
        END IF;
    END IF;

    -- Validate subcategory belongs to category if changed
    IF NEW.category_id IS DISTINCT FROM OLD.category_id
       OR NEW.subcategory_id IS DISTINCT FROM OLD.subcategory_id THEN
        SELECT COUNT(*)
        INTO v_valid_count
        FROM public.ticket_subcategories
        WHERE id = NEW.subcategory_id
          AND category_id = NEW.category_id;

        IF v_valid_count = 0 THEN
            RAISE EXCEPTION 'Subcategory does not belong to the selected Category'
                USING ERRCODE = '22023';
        END IF;
    END IF;

    -- Normalize any legacy 'Closed' attempt to 'Resolved'
    IF NEW.status::TEXT = 'Closed' THEN
        NEW.status := 'Resolved'::public.ticket_status;
    END IF;

    -- Reopened workflow (End User rejects Pending Resolution or reopens Resolved ticket)
    IF NEW.status::TEXT = 'Reopened' AND OLD.status::TEXT <> 'Reopened' THEN
        IF OLD.status::TEXT NOT IN ('Pending Resolution', 'Resolved') THEN
            RAISE EXCEPTION 'Only tickets in Pending Resolution or Resolved can be reopened.'
                USING ERRCODE = '42501';
        END IF;

        NEW.previous_assigned_to := COALESCE(OLD.assigned_to, OLD.previous_assigned_to);
        NEW.assigned_to := NULL;
        NEW.returned_at := COALESCE(NEW.returned_at, NOW());
        NEW.return_count := COALESCE(OLD.return_count, 0) + 1;
        NEW.resolved_at := NULL;
        NEW.closed_at := NULL;
        NEW.confirmed_at := NULL;
        NEW.confirmed_by := NULL;
        NEW.closed_by := NULL;
    END IF;

    -- Preserve previous_assigned_to when Admin reassigns from one technician to another
    IF NEW.assigned_to IS DISTINCT FROM OLD.assigned_to AND OLD.assigned_to IS NOT NULL THEN
        NEW.previous_assigned_to := OLD.assigned_to;
    END IF;

    -- Transition to Pending Resolution (work completed by technician, awaiting End-User confirmation)
    IF NEW.status::TEXT = 'Pending Resolution' AND OLD.status::TEXT <> 'Pending Resolution' THEN
        NEW.resolved_at := COALESCE(NEW.resolved_at, NOW());
    END IF;

    -- Transition to Resolved (End-User resolution confirmation)
    IF NEW.status::TEXT = 'Resolved' AND OLD.status::TEXT <> 'Resolved' THEN
        IF v_role = 'it_support' THEN
            RAISE EXCEPTION 'IT Support cannot directly confirm resolution. End-User confirmation is required.'
                USING ERRCODE = '42501';
        END IF;

        IF OLD.status::TEXT <> 'Pending Resolution' AND OLD.status::TEXT <> 'Resolved' THEN
            RAISE EXCEPTION 'Ticket must be in Pending Resolution before it can be confirmed as Resolved.'
                USING ERRCODE = '42501';
        END IF;

        NEW.confirmed_at := COALESCE(NEW.confirmed_at, NOW());
        NEW.confirmed_by := COALESCE(NEW.confirmed_by, auth.uid(), NEW.requester_id);
        NEW.closed_by := COALESCE(NEW.closed_by, NEW.confirmed_by);
        NEW.resolved_at := COALESCE(NEW.resolved_at, NOW());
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

-- Step 4: AFTER INSERT trigger — New Ticket Received notification for Admin & Super Admin
CREATE OR REPLACE FUNCTION public.fn_tickets_after_insert()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_ticket_num TEXT;
    v_ticket_company_id BIGINT := NULL;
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
        COALESCE(NULLIF(TRIM(NEW.requester_name), ''), 'Requester'),
        'created',
        NULL,
        NEW.status::TEXT,
        'Ticket submitted via ' || NEW.request_source::TEXT || '. Initial Priority: ' || NEW.priority::TEXT,
        NEW.created_at
    );

    v_ticket_num := COALESCE(NULLIF(TRIM(NEW.ticket_number), ''), LEFT(NEW.id::TEXT, 8));

    IF NEW.department_id IS NOT NULL THEN
        SELECT d.company_id INTO v_ticket_company_id
        FROM public.departments d
        WHERE d.id = NEW.department_id
        LIMIT 1;
    END IF;

    IF v_ticket_company_id IS NULL AND NEW.requester_id IS NOT NULL THEN
        SELECT p.company_id INTO v_ticket_company_id
        FROM public.profiles p
        WHERE p.id = NEW.requester_id
        LIMIT 1;
    END IF;

    INSERT INTO public.notifications (
        user_id,
        ticket_id,
        title,
        message,
        type,
        event_key,
        is_read,
        created_at
    )
    SELECT
        p.id,
        NEW.id,
        'New Ticket Received',
        'A new ticket ' || v_ticket_num || ' has been submitted.',
        'ticket_created',
        'ticket_created:' || NEW.id::TEXT,
        FALSE,
        COALESCE(NEW.created_at, NOW())
    FROM public.profiles p
    INNER JOIN public.roles r ON r.id = p.role_id
    WHERE p.is_active = TRUE
      AND (NEW.requester_id IS NULL OR p.id <> NEW.requester_id)
      AND (
          r.slug = 'super_admin'
          OR (
              r.slug = 'admin'
              AND (
                  v_ticket_company_id IS NULL
                  OR p.company_id IS NULL
                  OR p.company_id = v_ticket_company_id
              )
          )
      )
    ON CONFLICT (user_id, ticket_id, type)
    WHERE ticket_id IS NOT NULL AND type = 'ticket_created'
    DO NOTHING;

    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_tickets_after_insert() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_tickets_after_insert ON public.tickets;
CREATE TRIGGER trg_tickets_after_insert
AFTER INSERT ON public.tickets
FOR EACH ROW
EXECUTE FUNCTION public.fn_tickets_after_insert();

-- Step 5: AFTER UPDATE trigger — Append-only audit logs, activity, & role-scoped notifications
CREATE OR REPLACE FUNCTION public.fn_tickets_after_update()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
    v_actor_id UUID := NULL;
    v_actor_name VARCHAR(150) := 'System';
    v_ticket_num TEXT;
    v_ticket_company_id BIGINT := NULL;
    v_prev_tech_id UUID := NULL;
    v_prev_tech_name TEXT := NULL;
    v_new_tech_name TEXT := NULL;
    v_epoch_key TEXT;
BEGIN
    IF auth.uid() IS NOT NULL THEN
        SELECT p.id, LEFT(TRIM(COALESCE(p.first_name, '') || ' ' || COALESCE(p.last_name, '')), 150)
        INTO v_actor_id, v_actor_name
        FROM public.profiles p
        WHERE p.id = auth.uid();

        v_actor_name := COALESCE(NULLIF(v_actor_name, ''), 'Authenticated User');
    END IF;

    v_ticket_num := COALESCE(NULLIF(TRIM(NEW.ticket_number), ''), LEFT(NEW.id::TEXT, 8));
    v_epoch_key := (EXTRACT(EPOCH FROM COALESCE(NEW.updated_at, NOW())) * 1000)::BIGINT::TEXT;

    IF NEW.department_id IS NOT NULL THEN
        SELECT d.company_id INTO v_ticket_company_id
        FROM public.departments d
        WHERE d.id = NEW.department_id
        LIMIT 1;
    END IF;

    IF v_ticket_company_id IS NULL AND NEW.requester_id IS NOT NULL THEN
        SELECT p.company_id INTO v_ticket_company_id
        FROM public.profiles p
        WHERE p.id = NEW.requester_id
        LIMIT 1;
    END IF;

    -- -------------------------------------------------------------------------
    -- A. Assignment & Reassignment Tracking + IT Support Assignment Notification
    -- -------------------------------------------------------------------------
    IF NEW.assigned_to IS DISTINCT FROM OLD.assigned_to THEN
        v_prev_tech_id := COALESCE(OLD.assigned_to, OLD.previous_assigned_to);

        IF v_prev_tech_id IS NOT NULL THEN
            SELECT NULLIF(TRIM(COALESCE(first_name, '') || ' ' || COALESCE(last_name, '')), '')
            INTO v_prev_tech_name
            FROM public.profiles
            WHERE id = v_prev_tech_id;
        END IF;

        IF NEW.assigned_to IS NOT NULL THEN
            SELECT NULLIF(TRIM(COALESCE(first_name, '') || ' ' || COALESCE(last_name, '')), '')
            INTO v_new_tech_name
            FROM public.profiles
            WHERE id = NEW.assigned_to;
        END IF;

        IF NOT (NEW.status::TEXT = 'Reopened' AND NEW.assigned_to IS NULL) THEN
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
                COALESCE(v_prev_tech_name, v_prev_tech_id::TEXT),
                COALESCE(v_new_tech_name, NEW.assigned_to::TEXT),
                CASE
                    WHEN OLD.status::TEXT = 'Reopened' AND NEW.assigned_to IS NOT NULL THEN
                        'Admin reviewed reopened ticket and assigned to ' || COALESCE(v_new_tech_name, 'IT Support') ||
                        CASE WHEN v_prev_tech_name IS NOT NULL THEN ' (previous technician: ' || v_prev_tech_name || ').' ELSE '.' END
                    WHEN NEW.assigned_to IS NOT NULL AND v_prev_tech_id IS NOT NULL AND v_prev_tech_id <> NEW.assigned_to THEN
                        'Ticket reassigned from ' || COALESCE(v_prev_tech_name, 'previous technician') || ' to ' || COALESCE(v_new_tech_name, 'IT Support') || '.'
                    WHEN NEW.assigned_to IS NOT NULL THEN
                        'Ticket assigned to ' || COALESCE(v_new_tech_name, 'IT Support') || '.'
                    ELSE
                        'Ticket unassigned.'
                END,
                NOW()
            );

            INSERT INTO public.audit_logs (
                actor_id,
                action,
                entity_type,
                entity_id,
                details,
                created_at
            ) VALUES (
                v_actor_id,
                CASE
                    WHEN OLD.status::TEXT = 'Reopened' AND NEW.assigned_to IS NOT NULL THEN 'reopened_ticket_reassigned'
                    WHEN NEW.assigned_to IS NOT NULL AND v_prev_tech_id IS NOT NULL THEN 'ticket_reassigned'
                    WHEN NEW.assigned_to IS NOT NULL THEN 'ticket_assigned'
                    ELSE 'ticket_unassigned'
                END,
                'ticket',
                NEW.id::TEXT,
                jsonb_build_object(
                    'ticket_number', v_ticket_num,
                    'previous_status', OLD.status::TEXT,
                    'new_status', NEW.status::TEXT,
                    'previous_technician_id', v_prev_tech_id,
                    'previous_technician_name', v_prev_tech_name,
                    'new_technician_id', NEW.assigned_to,
                    'new_technician_name', v_new_tech_name,
                    'reviewed_by', v_actor_name
                ),
                NOW()
            );
        END IF;

        IF NEW.assigned_to IS NOT NULL AND (v_actor_id IS NULL OR NEW.assigned_to <> v_actor_id) THEN
            INSERT INTO public.notifications (
                user_id,
                ticket_id,
                title,
                message,
                type,
                event_key,
                is_read,
                created_at
            ) VALUES (
                NEW.assigned_to,
                NEW.id,
                'New Ticket Assigned',
                'Ticket ' || v_ticket_num || ' has been assigned to you.',
                'ticket_assigned',
                'ticket_assigned:' || NEW.id::TEXT || ':' || NEW.assigned_to::TEXT || ':' || v_epoch_key,
                FALSE,
                NOW()
            )
            ON CONFLICT (user_id, event_key)
            WHERE event_key IS NOT NULL
            DO NOTHING;
        END IF;
    END IF;

    -- -------------------------------------------------------------------------
    -- B. Status Transitions, Audit Trail, & Role-Based Notifications
    -- -------------------------------------------------------------------------
    IF NEW.status IS DISTINCT FROM OLD.status THEN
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
            COALESCE(v_actor_id, NEW.requester_id),
            v_actor_name,
            CASE
                WHEN NEW.status::TEXT = 'Reopened' THEN 'ticket_reopened'
                ELSE 'status_change'
            END,
            OLD.status::TEXT,
            NEW.status::TEXT,
            CASE
                WHEN NEW.status::TEXT = 'Reopened' THEN
                    'End User rejected resolution and reopened ticket for Admin review' ||
                    CASE WHEN NULLIF(TRIM(COALESCE(NEW.return_reason, '')), '') IS NOT NULL
                         THEN ': ' || TRIM(NEW.return_reason)
                         ELSE '.'
                    END
                WHEN NEW.status::TEXT = 'Resolved' AND OLD.status::TEXT = 'Pending Resolution' THEN
                    'End User confirmed resolution. Ticket officially Resolved.'
                WHEN NEW.status::TEXT = 'Pending Resolution' THEN
                    'IT Support submitted resolution. Awaiting End User confirmation.'
                WHEN NEW.status::TEXT = 'In Progress' AND OLD.status::TEXT = 'Reopened' THEN
                    'Technician started work on reopened ticket.'
                ELSE
                    'Status changed from "' || OLD.status::TEXT || '" to "' || NEW.status::TEXT || '"'
            END,
            NOW()
        );

        -- 1. Ticket Reopened (End User rejects Pending Resolution or reopens Resolved -> Notify Admin + Super Admin)
        IF NEW.status::TEXT = 'Reopened' THEN
            IF OLD.assigned_to IS NOT NULL THEN
                SELECT NULLIF(TRIM(COALESCE(first_name, '') || ' ' || COALESCE(last_name, '')), '')
                INTO v_prev_tech_name
                FROM public.profiles
                WHERE id = OLD.assigned_to;
            END IF;

            INSERT INTO public.audit_logs (
                actor_id,
                action,
                entity_type,
                entity_id,
                details,
                created_at
            ) VALUES (
                COALESCE(v_actor_id, NEW.requester_id),
                'ticket_reopened',
                'ticket',
                NEW.id::TEXT,
                jsonb_build_object(
                    'ticket_number', v_ticket_num,
                    'previous_status', OLD.status::TEXT,
                    'new_status', 'Reopened',
                    'rejection_reason', NEW.return_reason,
                    'previous_technician_id', COALESCE(OLD.assigned_to, NEW.previous_assigned_to),
                    'previous_technician_name', v_prev_tech_name,
                    'return_count', NEW.return_count,
                    'returned_at', COALESCE(NEW.returned_at, NOW())
                ),
                NOW()
            );

            INSERT INTO public.notifications (
                user_id,
                ticket_id,
                title,
                message,
                type,
                event_key,
                is_read,
                created_at
            )
            SELECT
                p.id,
                NEW.id,
                'Ticket Reopened',
                'Ticket ' || v_ticket_num || ' has been reopened and requires review and reassignment.',
                'ticket_reopened',
                'ticket_reopened:' || NEW.id::TEXT || ':' || COALESCE(NEW.return_count, 1)::TEXT,
                FALSE,
                NOW()
            FROM public.profiles p
            INNER JOIN public.roles r ON r.id = p.role_id
            WHERE p.is_active = TRUE
              AND (v_actor_id IS NULL OR p.id <> v_actor_id)
              AND (
                  r.slug = 'super_admin'
                  OR (
                      r.slug = 'admin'
                      AND (
                          v_ticket_company_id IS NULL
                          OR p.company_id IS NULL
                          OR p.company_id = v_ticket_company_id
                      )
                  )
              )
            ON CONFLICT (user_id, event_key)
            WHERE event_key IS NOT NULL
            DO NOTHING;

        -- 2. Technician Started Work on Reopened Ticket
        ELSIF NEW.status::TEXT = 'In Progress' AND OLD.status::TEXT = 'Reopened' THEN
            INSERT INTO public.audit_logs (
                actor_id,
                action,
                entity_type,
                entity_id,
                details,
                created_at
            ) VALUES (
                COALESCE(v_actor_id, NEW.assigned_to),
                'technician_resumed_work',
                'ticket',
                NEW.id::TEXT,
                jsonb_build_object(
                    'ticket_number', v_ticket_num,
                    'previous_status', 'Reopened',
                    'new_status', 'In Progress',
                    'technician_id', NEW.assigned_to,
                    'return_count', NEW.return_count
                ),
                NOW()
            );

        -- 3. IT Support Submits Resolution -> Notify End User
        ELSIF NEW.status::TEXT = 'Pending Resolution' AND OLD.status::TEXT <> 'Pending Resolution' THEN
            INSERT INTO public.audit_logs (
                actor_id,
                action,
                entity_type,
                entity_id,
                details,
                created_at
            ) VALUES (
                COALESCE(v_actor_id, NEW.assigned_to),
                'ticket_resolution_submitted',
                'ticket',
                NEW.id::TEXT,
                jsonb_build_object(
                    'ticket_number', v_ticket_num,
                    'previous_status', OLD.status::TEXT,
                    'new_status', 'Pending Resolution',
                    'technician_id', NEW.assigned_to,
                    'resolved_at', COALESCE(NEW.resolved_at, NOW())
                ),
                NOW()
            );

            IF NEW.requester_id IS NOT NULL AND (v_actor_id IS NULL OR NEW.requester_id <> v_actor_id) THEN
                INSERT INTO public.notifications (
                    user_id,
                    ticket_id,
                    title,
                    message,
                    type,
                    event_key,
                    is_read,
                    created_at
                ) VALUES (
                    NEW.requester_id,
                    NEW.id,
                    'Ticket Resolution Ready',
                    'Your ticket ' || v_ticket_num || ' has been resolved by IT Support. Please review and confirm the resolution.',
                    'ticket_pending_resolution',
                    'pending_res:' || NEW.id::TEXT || ':' || v_epoch_key,
                    FALSE,
                    NOW()
                )
                ON CONFLICT (user_id, event_key)
                WHERE event_key IS NOT NULL
                DO NOTHING;
            END IF;

        -- 4. End User Confirms Resolution -> Notify Assigned IT Support Only
        ELSIF NEW.status::TEXT = 'Resolved' AND OLD.status::TEXT = 'Pending Resolution' THEN
            INSERT INTO public.audit_logs (
                actor_id,
                action,
                entity_type,
                entity_id,
                details,
                created_at
            ) VALUES (
                COALESCE(v_actor_id, NEW.confirmed_by, NEW.requester_id),
                'ticket_confirmed_resolved',
                'ticket',
                NEW.id::TEXT,
                jsonb_build_object(
                    'ticket_number', v_ticket_num,
                    'previous_status', 'Pending Resolution',
                    'new_status', 'Resolved',
                    'confirmed_by', COALESCE(NEW.confirmed_by, NEW.requester_id),
                    'confirmed_at', COALESCE(NEW.confirmed_at, NOW())
                ),
                NOW()
            );

            IF NEW.assigned_to IS NOT NULL AND (v_actor_id IS NULL OR NEW.assigned_to <> v_actor_id) THEN
                INSERT INTO public.notifications (
                    user_id,
                    ticket_id,
                    title,
                    message,
                    type,
                    event_key,
                    is_read,
                    created_at
                ) VALUES (
                    NEW.assigned_to,
                    NEW.id,
                    'Resolution Confirmed',
                    'The End User confirmed the resolution for ticket ' || v_ticket_num || '.',
                    'ticket_resolved',
                    'confirmed_res:' || NEW.id::TEXT || ':' || v_epoch_key,
                    FALSE,
                    NOW()
                )
                ON CONFLICT (user_id, event_key)
                WHERE event_key IS NOT NULL
                DO NOTHING;
            END IF;
        END IF;
    END IF;

    -- -------------------------------------------------------------------------
    -- C. Priority Changes
    -- -------------------------------------------------------------------------
    IF NEW.priority IS DISTINCT FROM OLD.priority THEN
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

-- Step 6: Ensure all 7 tables are published in supabase_realtime
DO $$
DECLARE
    tbl TEXT;
    target_tables TEXT[] := ARRAY[
        'tickets',
        'ticket_messages',
        'ticket_attachments',
        'ticket_activity',
        'notifications',
        'audit_logs',
        'profiles'
    ];
BEGIN
    IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
        FOREACH tbl IN ARRAY target_tables LOOP
            IF EXISTS (
                SELECT 1 FROM information_schema.tables
                WHERE table_schema = 'public' AND table_name = tbl
            ) AND NOT EXISTS (
                SELECT 1 FROM pg_publication_tables
                WHERE pubname = 'supabase_realtime'
                  AND schemaname = 'public'
                  AND tablename = tbl
            ) THEN
                EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', tbl);
            END IF;
        END LOOP;
    END IF;
END
$$;

NOTIFY pgrst, 'reload schema';

COMMIT;
