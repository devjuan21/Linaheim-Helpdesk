-- =============================================================================
-- Linaheim IT Helpdesk — New Ticket Notifications & Duplicate Prevention
-- Safe, non-destructive migration.
--   1. Adds partial unique index on public.notifications (user_id, ticket_id, type)
--      for ticket_created events to guarantee zero duplicate notifications.
--   2. Enhances fn_tickets_after_insert() (SECURITY DEFINER) to notify active
--      Super Admins and company-scoped Admins when a new ticket is submitted.
--   3. Ensures public.notifications is included in supabase_realtime publication.
-- =============================================================================

BEGIN;

-- 1. Idempotency protection: prevent duplicate New Ticket notifications
--    for the same (user_id, ticket_id, type).
CREATE UNIQUE INDEX IF NOT EXISTS ux_notifications_user_ticket_created
    ON public.notifications (user_id, ticket_id, type)
    WHERE ticket_id IS NOT NULL AND type = 'ticket_created';

-- 2. Enhance AFTER INSERT trigger on public.tickets
CREATE OR REPLACE FUNCTION public.fn_tickets_after_insert()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_ticket_num TEXT;
    v_requester_name TEXT;
    v_ticket_company_id BIGINT := NULL;
BEGIN
    -- Record initial ticket creation activity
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

    -- Resolve ticket number, requester name, and organization company_id
    v_ticket_num := COALESCE(NULLIF(TRIM(NEW.ticket_number), ''), LEFT(NEW.id::TEXT, 8));
    v_requester_name := COALESCE(NULLIF(TRIM(NEW.requester_name), ''), 'an employee');

    IF NEW.department_id IS NOT NULL THEN
        SELECT d.company_id
        INTO v_ticket_company_id
        FROM public.departments d
        WHERE d.id = NEW.department_id
        LIMIT 1;
    END IF;

    IF v_ticket_company_id IS NULL AND NEW.requester_id IS NOT NULL THEN
        SELECT p.company_id
        INTO v_ticket_company_id
        FROM public.profiles p
        WHERE p.id = NEW.requester_id
        LIMIT 1;
    END IF;

    -- Notify all active Super Admins and company-scoped Admins
    -- (IT Support is intentionally excluded from unassigned new-ticket alerts)
    INSERT INTO public.notifications (
        user_id,
        ticket_id,
        title,
        message,
        type,
        is_read,
        created_at
    )
    SELECT
        p.id,
        NEW.id,
        'New Support Ticket Submitted',
        'A new support ticket ' || v_ticket_num || ' has been submitted by ' || v_requester_name || '.',
        'ticket_created',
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

-- 3. Ensure public.notifications is published for Supabase Realtime
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
        IF NOT EXISTS (
            SELECT 1 FROM pg_publication_tables
            WHERE pubname = 'supabase_realtime'
              AND schemaname = 'public'
              AND tablename = 'notifications'
        ) THEN
            ALTER PUBLICATION supabase_realtime ADD TABLE public.notifications;
        END IF;
    END IF;
END
$$;

COMMIT;
