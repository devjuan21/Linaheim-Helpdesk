-- =============================================================================
-- Migration 21: Simplify Ticket Lifecycle by Removing Closed Status
-- =============================================================================
-- Purpose:
--   1. Adds 'Pending Resolution' to public.ticket_status enum.
--   2. Ensures 'confirmed_by' UUID column exists on public.tickets.
--   3. Safely migrates existing 'Closed' tickets to 'Resolved'.
--   4. Safely migrates existing unconfirmed 'Resolved' tickets to 'Pending Resolution'.
--   5. Updates fn_tickets_before_update and fn_tickets_after_update triggers
--      to enforce the simplified lifecycle:
--        New -> In Progress -> Pending Resolution -> Resolved (Final).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Step 1: Add 'Pending Resolution' to public.ticket_status enum
-- -----------------------------------------------------------------------------
-- IMPORTANT: In PostgreSQL, adding an enum value must be committed before it
-- can be used in any UPDATE query (prevents Error 55P04).
ALTER TYPE public.ticket_status ADD VALUE IF NOT EXISTS 'Pending Resolution' BEFORE 'Resolved';
COMMIT;

-- -----------------------------------------------------------------------------
-- Step 2: Migrate data, update triggers, and enable Realtime
-- -----------------------------------------------------------------------------
BEGIN;

-- 1. Add confirmation tracking columns to public.tickets if not present
ALTER TABLE public.tickets ADD COLUMN IF NOT EXISTS confirmed_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL;
ALTER TABLE public.tickets ADD COLUMN IF NOT EXISTS closed_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL;
ALTER TABLE public.tickets ADD COLUMN IF NOT EXISTS confirmed_at TIMESTAMPTZ;

-- 2. Safely migrate existing ticket records
-- Any ticket currently 'Closed' becomes 'Resolved' (final status)
UPDATE public.tickets
SET status = 'Resolved',
    confirmed_at = COALESCE(confirmed_at, closed_at, updated_at, NOW()),
    confirmed_by = COALESCE(confirmed_by, closed_by, requester_id)
WHERE status = 'Closed';

-- Any ticket currently 'Resolved' that has NOT yet been confirmed becomes 'Pending Resolution'
DO $$
BEGIN
    EXECUTE 'UPDATE public.tickets SET status = ''Pending Resolution'' WHERE status = ''Resolved'' AND confirmed_at IS NULL';
END $$;

-- 4. Update BEFORE UPDATE trigger to enforce the new lifecycle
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

    -- Normalize any legacy 'Closed' attempt to 'Resolved'
    IF NEW.status = 'Closed' THEN
        NEW.status := 'Resolved';
    END IF;

    -- Transition to Pending Resolution (work completed by technician, awaiting End-User confirmation)
    IF NEW.status = 'Pending Resolution' AND OLD.status <> 'Pending Resolution' THEN
        NEW.resolved_at := COALESCE(NEW.resolved_at, NOW());
    END IF;

    -- Transition to Resolved (End-User resolution confirmation)
    IF NEW.status = 'Resolved' AND OLD.status <> 'Resolved' THEN
        -- IT Support technicians cannot directly confirm resolution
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

-- 5. Update AFTER UPDATE trigger to log audit_logs and notifications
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
            'status_change',
            OLD.status::TEXT,
            NEW.status::TEXT,
            CASE
                WHEN NEW.status = 'Resolved' AND OLD.status = 'Pending Resolution'
                    THEN 'End User confirmed resolution. Ticket officially Resolved.'
                WHEN NEW.status = 'Pending Resolution'
                    THEN 'IT Support marked work completed. Awaiting End User confirmation.'
                ELSE 'Status changed from "' || OLD.status::TEXT || '" to "' || NEW.status::TEXT || '"'
            END,
            NOW()
        );

        -- If ticket transitioned Pending Resolution -> Resolved, record audit log
        IF NEW.status = 'Resolved' AND OLD.status = 'Pending Resolution' THEN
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
                    'ticket_number', NEW.ticket_number,
                    'previous_status', 'Pending Resolution',
                    'new_status', 'Resolved',
                    'confirmed_by', 'End User',
                    'confirmed_at', COALESCE(NEW.confirmed_at, NOW())
                ),
                NOW()
            );

            -- Notify assigned technician that End User confirmed resolution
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
                    'Resolution Confirmed by User',
                    'Requester confirmed resolution for #' || NEW.ticket_number || '. Ticket is now officially Resolved.',
                    'ticket_resolved',
                    NOW()
                );
            END IF;
        END IF;

        -- If ticket transitioned to Pending Resolution, notify requester
        IF NEW.status = 'Pending Resolution' AND OLD.status <> 'Pending Resolution' THEN
            IF NEW.requester_id IS NOT NULL THEN
                INSERT INTO public.notifications (
                    user_id,
                    ticket_id,
                    title,
                    message,
                    type,
                    created_at
                ) VALUES (
                    NEW.requester_id,
                    NEW.id,
                    'Resolution Ready for Review',
                    'IT Support has completed work on #' || NEW.ticket_number || '. Please review and confirm resolution.',
                    'ticket_pending_resolution',
                    NOW()
                );
            END IF;
        END IF;
    END IF;

    RETURN NEW;
END;
$$;

-- 5. Enable Supabase Realtime broadcast for tickets, audit_logs, and notifications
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

