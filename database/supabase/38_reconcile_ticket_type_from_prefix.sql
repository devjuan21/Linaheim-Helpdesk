-- =============================================================================
-- Linaheim IT Helpdesk — Migration 38: Reconcile Ticket Type from Prefix
-- Safe, non-destructive data reconciliation.
--
--   1. Backfills public.tickets.ticket_type ONLY where ticket_type IS NULL
--      AND ticket_number has an unambiguous type prefix:
--        - 'REQ-%' -> 'Request'
--        - 'INC-%' -> 'Incident'
--        - 'EVT-%' -> 'Event'
--   2. Preserves all existing ticket_number values, statuses, assignments,
--      and historical TKT-% records (leaving TKT-% with NULL ticket_type).
-- =============================================================================

BEGIN;

UPDATE public.tickets
SET ticket_type = 'Request'
WHERE ticket_type IS NULL
  AND ticket_number LIKE 'REQ-%';

UPDATE public.tickets
SET ticket_type = 'Incident'
WHERE ticket_type IS NULL
  AND ticket_number LIKE 'INC-%';

UPDATE public.tickets
SET ticket_type = 'Event'
WHERE ticket_type IS NULL
  AND ticket_number LIKE 'EVT-%';

COMMIT;
