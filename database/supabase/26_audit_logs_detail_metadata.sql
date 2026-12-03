-- =============================================================================
-- Linaheim IT Helpdesk - Database Migration 26:
-- Audit Logs Structured Detail Metadata & Append-Only Integrity
-- File: database/supabase/26_audit_logs_detail_metadata.sql
--
-- OBJECTIVES:
--   1. Add optional, backward-compatible audit metadata columns to
--      public.audit_logs without altering or deleting historical records.
--   2. Preserve append-only integrity (Super Admin & Admin can SELECT only;
--      UPDATE and DELETE remain revoked for authenticated and anon roles).
--   3. Add helpful indexes for audit filtering by action, created_at, and status.
-- =============================================================================

BEGIN;

-- 1. Backward-compatible metadata columns for future audit events
ALTER TABLE public.audit_logs ADD COLUMN IF NOT EXISTS actor_role VARCHAR(50);
ALTER TABLE public.audit_logs ADD COLUMN IF NOT EXISTS module VARCHAR(60);
ALTER TABLE public.audit_logs ADD COLUMN IF NOT EXISTS status VARCHAR(20) NOT NULL DEFAULT 'success';
ALTER TABLE public.audit_logs ADD COLUMN IF NOT EXISTS previous_values JSONB;
ALTER TABLE public.audit_logs ADD COLUMN IF NOT EXISTS new_values JSONB;
ALTER TABLE public.audit_logs ADD COLUMN IF NOT EXISTS source VARCHAR(100);
ALTER TABLE public.audit_logs ADD COLUMN IF NOT EXISTS correlation_id VARCHAR(100);

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'audit_logs_status_check'
          AND conrelid = 'public.audit_logs'::regclass
    ) THEN
        ALTER TABLE public.audit_logs
        ADD CONSTRAINT audit_logs_status_check CHECK (status IN ('success', 'failed'));
    END IF;
END $$;

-- 2. Indexes for search, date range, and timeline queries
CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at_desc ON public.audit_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_action ON public.audit_logs(action);
CREATE INDEX IF NOT EXISTS idx_audit_logs_status ON public.audit_logs(status);

-- 3. Enforce Append-Only RLS & Grants
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

REVOKE UPDATE, DELETE ON public.audit_logs FROM authenticated, anon;
GRANT SELECT ON public.audit_logs TO authenticated;

DROP POLICY IF EXISTS "audit_logs_select" ON public.audit_logs;
CREATE POLICY "audit_logs_select"
ON public.audit_logs FOR SELECT
TO authenticated
USING (public.current_user_role() IN ('super_admin', 'admin'));

NOTIFY pgrst, 'reload schema';

COMMIT;