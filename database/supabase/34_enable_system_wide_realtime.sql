-- =============================================================================
-- Linaheim IT Helpdesk — System-Wide Realtime Publication Setup
-- Safe, non-destructive migration.
--   1. Adds ticket_messages, ticket_attachments, ticket_activity, and profiles
--      to supabase_realtime publication alongside tickets, audit_logs, and
--      notifications so all authorized clients receive live updates.
--   2. Preserves all existing RLS policies (Supabase Realtime enforces SELECT
--      RLS per authenticated subscriber; End Users never receive is_internal
--      messages or internal attachments).
-- =============================================================================

BEGIN;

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

COMMIT;
