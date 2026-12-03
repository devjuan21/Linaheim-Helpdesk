-- =============================================================================
-- Migration 20: Ticket Resolution Confirmation & Dashboard Synchronization
-- =============================================================================
-- Purpose:
--   1. Ensures tickets record confirmation timestamp and the confirming user.
--   2. Enforces ticket resolution confirmation workflow (Resolved -> Closed).
--   3. Automatically logs confirmation in audit_logs and dispatches notifications.
--   4. Adds public.tickets, public.audit_logs, and public.notifications to supabase_realtime publication.
-- =============================================================================

BEGIN;

-- 1. Add confirmation tracking columns to public.tickets if not present
ALTER TABLE public.tickets ADD COLUMN IF NOT EXISTS closed_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL;
ALTER TABLE public.tickets ADD COLUMN IF NOT EXISTS confirmed_at TIMESTAMPTZ;

-- 2. Update BEFORE UPDATE trigger to enforce resolution confirmation rules
CREATE OR REPLACE FUNCTION public.fn_tickets_before_update()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
    v_valid_count INT := 0;
    v_role VARCHAR(50);
BEGIN
    v_role := public.current_user_role();

    -- Validate subcategory belongs to category if category changed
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

    -- Transition to Resolved sets resolved_at
    IF NEW.status = 'Resolved' AND OLD.status <> 'Resolved' THEN
        NEW.resolved_at := COALESCE(NEW.resolved_at, NOW());
    END IF;

    -- Reopening clears resolved and closed timestamps
    IF (OLD.status = 'Resolved' OR OLD.status = 'Closed')
       AND (NEW.status = 'In Progress' OR NEW.status = 'Reopened') THEN
        NEW.resolved_at := NULL;
        NEW.closed_at := NULL;
        NEW.confirmed_at := NULL;
        NEW.closed_by := NULL;
    END IF;

    -- Transition to Closed
    IF NEW.status = 'Closed' AND OLD.status <> 'Closed' THEN
        -- IT Support technicians cannot directly close tickets
        IF v_role = 'it_support' THEN
            RAISE EXCEPTION 'IT Support cannot directly close tickets. End-User confirmation of resolution is required.'
                USING ERRCODE = '42501';
        END IF;

        -- Must transition through Resolved status
        IF OLD.status <> 'Resolved' THEN
            RAISE EXCEPTION 'Ticket must be Resolved before it can be Closed.'
                USING ERRCODE = '42501';
        END IF;

        NEW.closed_at := COALESCE(NEW.closed_at, NOW());
        NEW.confirmed_at := COALESCE(NEW.confirmed_at, NOW());
        NEW.closed_by := COALESCE(NEW.closed_by, auth.uid(), NEW.requester_id);
        IF NEW.resolved_at IS NULL THEN
            NEW.resolved_at := NOW();
        END IF;
    END IF;

    NEW.updated_at := NOW();
    RETURN NEW;
END;
$$;

-- 3. Update AFTER UPDATE trigger to log audit_logs and notifications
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

    -- Handle Status Changes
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
            CASE
                WHEN NEW.status = 'Closed' AND OLD.status = 'Resolved'
                    THEN 'End User confirmed resolution. Ticket officially closed.'
                ELSE 'Status changed from "' || OLD.status::TEXT || '" to "' || NEW.status::TEXT || '"'
            END,
            NOW()
        );

        -- If ticket transitioned Resolved -> Closed, record audit log
        IF NEW.status = 'Closed' AND OLD.status = 'Resolved' THEN
            INSERT INTO public.audit_logs (
                actor_id,
                action,
                entity_type,
                entity_id,
                details,
                created_at
            ) VALUES (
                COALESCE(v_actor_id, NEW.closed_by, NEW.requester_id),
                'ticket_confirmed_closed',
                'ticket',
                NEW.id::TEXT,
                jsonb_build_object(
                    'ticket_number', NEW.ticket_number,
                    'previous_status', 'Resolved',
                    'new_status', 'Closed',
                    'confirmed_by', 'End User',
                    'confirmed_at', COALESCE(NEW.confirmed_at, NOW())
                ),
                NOW()
            );

            -- Notify assigned technician if present
            IF NEW.assigned_to IS NOT NULL THEN
                INSERT INTO public.notifications (
                    user_id,
                    ticket_id,
                    title,
                    message,
                    type,
                    created_at
                ) VALUES (
                    NEW.assigned_to,
                    NEW.id,
                    'Ticket Closed by User',
                    'Requester confirmed resolution for #' || NEW.ticket_number || '. Ticket is now officially Closed.',
                    'ticket_closed',
                    NOW()
                );
            END IF;
        END IF;
    END IF;

    -- Handle Reassignments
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

    -- Handle Priority Changes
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

-- 4. Enable Supabase Realtime broadcast for tickets and audit_logs
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
        IF NOT EXISTS (
            SELECT 1 FROM pg_publication_tables 
            WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'tickets'
        ) THEN
            ALTER PUBLICATION supabase_realtime ADD TABLE public.tickets;
        END IF;

        IF NOT EXISTS (
            SELECT 1 FROM pg_publication_tables 
            WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'audit_logs'
        ) THEN
            ALTER PUBLICATION supabase_realtime ADD TABLE public.audit_logs;
        END IF;

        IF NOT EXISTS (
            SELECT 1 FROM pg_publication_tables 
            WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'notifications'
        ) THEN
            ALTER PUBLICATION supabase_realtime ADD TABLE public.notifications;
        END IF;
    END IF;
END $$;

COMMIT;

