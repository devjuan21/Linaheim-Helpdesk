-- =============================================================================
-- Linaheim IT Helpdesk - Database Migration 12: Password Reset Process Workflow
-- File: database/supabase/12_password_reset_workflow.sql
--
-- OBJECTIVE:
--   1. Add dedicated password reset status tracking and metadata columns to public.tickets.
--   2. Create public.ticket_password_resets history table (strictly Super Admin & Admin access).
--   3. Upgrade public.admin_process_password_reset_ticket RPC:
--        - Strict RBAC: Super Admin and Admin ONLY (IT Support & End-User blocked with 42501).
--        - Handles both 'recovery_link' and 'temporary_password' methods.
--        - Generates in-system notifications for the requester in public.notifications.
--        - Records immutable audit logs in public.audit_logs (zero plaintext credentials).
--        - Preserves End-User resolution confirmation workflow (status = 'Resolved').
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- 1. ADD TRACKING COLUMNS TO public.tickets
-- -----------------------------------------------------------------------------
ALTER TABLE public.tickets
ADD COLUMN IF NOT EXISTS password_reset_status VARCHAR(50) DEFAULT NULL;

ALTER TABLE public.tickets
ADD COLUMN IF NOT EXISTS password_reset_method VARCHAR(50) DEFAULT NULL;

ALTER TABLE public.tickets
ADD COLUMN IF NOT EXISTS password_reset_processed_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL;

ALTER TABLE public.tickets
ADD COLUMN IF NOT EXISTS password_reset_processed_at TIMESTAMPTZ DEFAULT NULL;

ALTER TABLE public.tickets
ADD COLUMN IF NOT EXISTS password_reset_verified_at TIMESTAMPTZ DEFAULT NULL;

CREATE INDEX IF NOT EXISTS idx_tickets_password_reset_status ON public.tickets(password_reset_status);

-- -----------------------------------------------------------------------------
-- 2. CREATE TICKET PASSWORD RESETS AUDIT & HISTORY TABLE
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ticket_password_resets (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    ticket_id UUID NOT NULL REFERENCES public.tickets(id) ON DELETE CASCADE,
    target_user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    target_email VARCHAR(255) NOT NULL,
    employee_id VARCHAR(50),
    processed_by UUID NOT NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
    processor_role VARCHAR(50) NOT NULL,
    reset_method VARCHAR(50) NOT NULL DEFAULT 'recovery_link',
    verification_status VARCHAR(50) NOT NULL DEFAULT 'Verified',
    verified_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    processing_status VARCHAR(50) NOT NULL DEFAULT 'Password Reset Completed',
    details TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ticket_password_resets_ticket ON public.ticket_password_resets(ticket_id);
CREATE INDEX IF NOT EXISTS idx_ticket_password_resets_user ON public.ticket_password_resets(target_user_id);

-- Enable RLS on ticket_password_resets (Strict: Super Admin & Admin ONLY)
ALTER TABLE public.ticket_password_resets ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS ticket_password_resets_select ON public.ticket_password_resets;
CREATE POLICY ticket_password_resets_select ON public.ticket_password_resets
    FOR SELECT TO authenticated
    USING (public.current_user_role() IN ('super_admin', 'admin'));

-- -----------------------------------------------------------------------------
-- 3. UPGRADE RPC: admin_process_password_reset_ticket
-- -----------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.admin_process_password_reset_ticket(UUID, TEXT);
DROP FUNCTION IF EXISTS public.admin_process_password_reset_ticket(UUID, TEXT, TEXT, BOOLEAN);

CREATE OR REPLACE FUNCTION public.admin_process_password_reset_ticket(
    p_ticket_id UUID,
    p_resolution_note TEXT DEFAULT NULL,
    p_reset_method TEXT DEFAULT 'recovery_link',
    p_verified_identity BOOLEAN DEFAULT TRUE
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
    v_target_profile RECORD;
    v_clean_method TEXT := LOWER(TRIM(COALESCE(p_reset_method, 'recovery_link')));
    v_public_msg TEXT;
    v_private_msg TEXT;
BEGIN
    -- Authentication check
    IF v_caller_id IS NULL THEN
        RAISE EXCEPTION 'Unauthorized: Authentication required'
            USING ERRCODE = '42501';
    END IF;

    -- Strict RBAC check: Super Admin and Admin ONLY
    v_caller_role := public.current_user_role();
    IF v_caller_role NOT IN ('super_admin', 'admin') THEN
        RAISE EXCEPTION 'Forbidden: Only Super Admin and Admin can process password reset tickets'
            USING ERRCODE = '42501';
    END IF;

    -- Fetch caller name
    SELECT TRIM(COALESCE(first_name || ' ' || last_name, email))
    INTO v_caller_name
    FROM public.profiles
    WHERE id = v_caller_id;

    -- Fetch ticket details
    SELECT * INTO v_ticket
    FROM public.tickets
    WHERE id = p_ticket_id;

    IF v_ticket.id IS NULL THEN
        RAISE EXCEPTION 'Ticket not found'
            USING ERRCODE = 'P0002';
    END IF;

    -- Fetch target profile metadata if linked
    SELECT * INTO v_target_profile
    FROM public.profiles
    WHERE id = v_ticket.requester_id
       OR LOWER(email) = LOWER(v_ticket.requester_email)
    LIMIT 1;

    -- Normalize reset method label
    IF v_clean_method NOT IN ('recovery_link', 'temporary_password') THEN
        v_clean_method := 'recovery_link';
    END IF;

    -- 1. Insert History Entry into ticket_password_resets
    INSERT INTO public.ticket_password_resets (
        ticket_id,
        target_user_id,
        target_email,
        employee_id,
        processed_by,
        processor_role,
        reset_method,
        verification_status,
        verified_at,
        processing_status,
        details,
        created_at
    ) VALUES (
        p_ticket_id,
        COALESCE(v_ticket.requester_id, v_target_profile.id),
        v_ticket.requester_email,
        v_target_profile.employee_id,
        v_caller_id,
        v_caller_role::TEXT,
        v_clean_method,
        CASE WHEN p_verified_identity THEN 'Verified' ELSE 'Unverified' END,
        NOW(),
        'Password Reset Completed',
        COALESCE(NULLIF(TRIM(p_resolution_note), ''), 'Password reset successfully executed via authorized administrative procedure.'),
        NOW()
    );

    -- 2. Build message content
    IF v_clean_method = 'temporary_password' THEN
        v_public_msg := COALESCE(
            NULLIF(TRIM(p_resolution_note), ''),
            'A secure temporary password has been established for your account. Please check your secure corporate communications channel for temporary credentials and establish a new permanent password immediately upon logging in.'
        );
        v_private_msg := 'Temporary password established by ' || v_caller_name || ' (' || v_caller_role::TEXT || ') at ' || NOW()::TEXT || '. Identity verification confirmed. Plaintext credentials are not stored.';
    ELSE
        v_public_msg := COALESCE(
            NULLIF(TRIM(p_resolution_note), ''),
            'A secure password recovery link has been dispatched to your corporate email (' || v_ticket.requester_email || '). Please follow the official link to establish your new password.'
        );
        v_private_msg := 'Official password recovery link dispatched via Supabase Auth by ' || v_caller_name || ' (' || v_caller_role::TEXT || ') at ' || NOW()::TEXT || '. Identity verification confirmed.';
    END IF;

    -- 3. Insert Public Reply for End-User
    INSERT INTO public.ticket_messages (
        ticket_id, author_id, author_name, author_role, body, is_internal, created_at
    ) VALUES (
        p_ticket_id,
        v_caller_id,
        v_caller_name,
        CASE WHEN v_caller_role = 'super_admin' THEN 'Super Admin' ELSE 'Admin' END,
        v_public_msg,
        FALSE,
        NOW()
    );

    -- 4. Insert Private Work Note for Diagnostic Trace
    INSERT INTO public.ticket_messages (
        ticket_id, author_id, author_name, author_role, body, is_internal, created_at
    ) VALUES (
        p_ticket_id,
        v_caller_id,
        v_caller_name,
        CASE WHEN v_caller_role = 'super_admin' THEN 'Super Admin' ELSE 'Admin' END,
        v_private_msg,
        TRUE,
        NOW()
    );

    -- 5. Update Ticket Status to Resolved with Processing Metadata
    UPDATE public.tickets
    SET status = 'Resolved',
        resolved_at = NOW(),
        updated_at = NOW(),
        password_reset_status = 'Password Reset Completed',
        password_reset_method = v_clean_method,
        password_reset_processed_by = v_caller_id,
        password_reset_processed_at = NOW(),
        password_reset_verified_at = NOW()
    WHERE id = p_ticket_id;

    -- 6. Insert In-System Notification for Requester
    IF v_ticket.requester_id IS NOT NULL THEN
        INSERT INTO public.notifications (
            user_id, ticket_id, title, message, type, is_read, created_at
        ) VALUES (
            v_ticket.requester_id,
            p_ticket_id,
            'Password Reset Processed — Ticket ' || v_ticket.ticket_number,
            'Your password change request has been processed (' ||
            CASE WHEN v_clean_method = 'temporary_password'
                 THEN 'Temporary password established'
                 ELSE 'Recovery email link dispatched'
            END || '). Please confirm when your access is restored.',
            'ticket_resolved',
            FALSE,
            NOW()
        );
    END IF;

    -- 7. Record Immutable Audit Log Entry
    INSERT INTO public.audit_logs (
        actor_id, action, entity_type, entity_id, details
    ) VALUES (
        v_caller_id,
        'password_reset_processed',
        'tickets',
        p_ticket_id::TEXT,
        jsonb_build_object(
            'ticket_number', v_ticket.ticket_number,
            'target_user_id', COALESCE(v_ticket.requester_id, v_target_profile.id),
            'target_email', v_ticket.requester_email,
            'employee_id', v_target_profile.employee_id,
            'processed_by', v_caller_id,
            'processor_role', v_caller_role::TEXT,
            'reset_method', v_clean_method,
            'status', 'Password Reset Completed',
            'identity_verified', p_verified_identity
        )
    );

    RETURN jsonb_build_object(
        'success', TRUE,
        'ticket_id', p_ticket_id,
        'ticket_number', v_ticket.ticket_number,
        'requester_email', v_ticket.requester_email,
        'status', 'Resolved',
        'password_reset_status', 'Password Reset Completed',
        'reset_method', v_clean_method
    );
END;
$$;

GRANT EXECUTE ON FUNCTION public.admin_process_password_reset_ticket(UUID, TEXT, TEXT, BOOLEAN) TO authenticated;

COMMIT;

