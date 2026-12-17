-- =============================================================================
-- Linaheim IT Helpdesk — Migration 36: Ticket Types & Two-Level IT Support
-- Safe, non-destructive migration.
--
--   1. Adds nullable ticket_type ('Request', 'Incident', 'Event') on public.tickets
--      so existing historical tickets remain NULL ("Unclassified") with zero
--      fabricated classifications, while new tickets validate & persist a type.
--   2. Adds support_level ('L1', 'L2') on public.profiles (for IT Support staff)
--      and escalation / support-level tracking columns on public.tickets:
--        support_level, escalated_from_level, escalated_by, escalated_at,
--        escalation_reason, escalation_count, returned_to_level_by,
--        returned_to_level_at, return_to_level_reason.
--   3. Adds targeted B-tree indexes for ticket_type, support_level, and escalation.
--   4. Updates fn_profiles_before_update() so only Super Admin / Admin can
--      assign or modify profiles.support_level.
--   5. Updates fn_tickets_before_update() to permit authorized SECURITY DEFINER
--      escalation / L2 claim / return-to-L1 workflows while preserving all
--      direct-update RBAC restrictions and ticket lifecycle rules.
--   6. Adds SECURITY DEFINER RPCs:
--        - escalate_ticket_to_l2(p_ticket_id, p_reason, p_target_l2_id)
--        - claim_l2_ticket(p_ticket_id)
--        - return_ticket_to_l1(p_ticket_id, p_reason, p_target_l1_id)
--   7. Updates tickets SELECT RLS so L2 technicians can view their assigned
--      tickets PLUS unassigned L2-escalated queue tickets (never unrelated L1
--      or password-change tickets).
-- =============================================================================

BEGIN;

-- 1. Ticket Type on public.tickets (nullable for historical/legacy records)
ALTER TABLE public.tickets
    ADD COLUMN IF NOT EXISTS ticket_type VARCHAR(20);

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'chk_tickets_ticket_type'
          AND conrelid = 'public.tickets'::regclass
    ) THEN
        ALTER TABLE public.tickets
            ADD CONSTRAINT chk_tickets_ticket_type
            CHECK (ticket_type IS NULL OR ticket_type IN ('Request', 'Incident', 'Event'));
    END IF;
END $$;

-- 2. Support Level on public.profiles (for it_support accounts)
ALTER TABLE public.profiles
    ADD COLUMN IF NOT EXISTS support_level VARCHAR(10);

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'chk_profiles_support_level'
          AND conrelid = 'public.profiles'::regclass
    ) THEN
        ALTER TABLE public.profiles
            ADD CONSTRAINT chk_profiles_support_level
            CHECK (support_level IS NULL OR support_level IN ('L1', 'L2'));
    END IF;
END $$;

-- Default existing it_support accounts with NULL support_level to 'L1'
UPDATE public.profiles p
SET support_level = 'L1'
FROM public.roles r
WHERE p.role_id = r.id
  AND r.slug = 'it_support'
  AND p.support_level IS NULL;

-- 3. Support Level & Escalation Tracking on public.tickets
ALTER TABLE public.tickets
    ADD COLUMN IF NOT EXISTS support_level VARCHAR(10) NOT NULL DEFAULT 'L1',
    ADD COLUMN IF NOT EXISTS escalated_from_level VARCHAR(10),
    ADD COLUMN IF NOT EXISTS escalated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS escalated_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS escalation_reason TEXT,
    ADD COLUMN IF NOT EXISTS escalation_count INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS returned_to_level_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS returned_to_level_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS return_to_level_reason TEXT;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'chk_tickets_support_level'
          AND conrelid = 'public.tickets'::regclass
    ) THEN
        ALTER TABLE public.tickets
            ADD CONSTRAINT chk_tickets_support_level
            CHECK (support_level IN ('L1', 'L2'));
    END IF;
END $$;

-- 4. Indexes for filtering and analytics
CREATE INDEX IF NOT EXISTS idx_profiles_support_level
    ON public.profiles (support_level)
    WHERE support_level IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_tickets_ticket_type
    ON public.tickets (ticket_type);

CREATE INDEX IF NOT EXISTS idx_tickets_support_level
    ON public.tickets (support_level);

CREATE INDEX IF NOT EXISTS idx_tickets_escalated_at
    ON public.tickets (escalated_at DESC)
    WHERE escalated_at IS NOT NULL;

-- 5. Helper: check current user's support_level safely
CREATE OR REPLACE FUNCTION public.current_user_support_level()
RETURNS VARCHAR(10)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
    SELECT p.support_level
    FROM public.profiles p
    WHERE p.id = auth.uid()
    LIMIT 1;
$$;

-- 6. Protect profiles.support_level from unauthorized self-escalation
CREATE OR REPLACE FUNCTION public.fn_profiles_protect_support_level()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
    v_role VARCHAR(50);
    v_target_role VARCHAR(50);
BEGIN
    IF NEW.support_level IS DISTINCT FROM OLD.support_level THEN
        IF auth.uid() IS NOT NULL AND current_setting('app.internal_profile_op', true) IS DISTINCT FROM 'true' THEN
            v_role := public.current_user_role();
            IF v_role NOT IN ('super_admin', 'admin') THEN
                RAISE EXCEPTION 'Unauthorized: Only Admins can assign or modify support levels.'
                    USING ERRCODE = '42501';
            END IF;
        END IF;
    END IF;

    -- Ensure support_level is only stored for it_support accounts
    SELECT r.slug::TEXT INTO v_target_role
    FROM public.roles r
    WHERE r.id = NEW.role_id;

    IF v_target_role = 'it_support' AND NEW.support_level IS NULL THEN
        NEW.support_level := 'L1';
    ELSIF v_target_role IS NOT NULL AND v_target_role <> 'it_support' THEN
        NEW.support_level := NULL;
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_profiles_protect_support_level ON public.profiles;
CREATE TRIGGER trg_profiles_protect_support_level
    BEFORE INSERT OR UPDATE ON public.profiles
    FOR EACH ROW
    EXECUTE FUNCTION public.fn_profiles_protect_support_level();

-- 7. Update fn_tickets_before_update() to honor app.internal_ticket_op = 'true'
--    from authorized SECURITY DEFINER escalation/claim/return RPCs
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
    v_is_internal_op BOOLEAN := (current_setting('app.internal_ticket_op', true) = 'true');
BEGIN
    v_role := public.current_user_role();

    IF v_role = 'end_user'
       AND OLD.requester_id = auth.uid()
       AND OLD.status::TEXT IN ('Pending Resolution', 'Resolved')
       AND NEW.status::TEXT = 'Reopened' THEN
        v_is_end_user_reopen := TRUE;
    END IF;

    IF auth.uid() IS NOT NULL AND NOT v_is_internal_op THEN
        IF v_role IS NULL THEN
            RAISE EXCEPTION 'Unauthorized: Active authenticated profile required.'
                USING ERRCODE = '42501';
        END IF;

        IF (NEW.requester_id IS DISTINCT FROM OLD.requester_id)
           AND v_role NOT IN ('super_admin', 'admin') THEN
            RAISE EXCEPTION 'Unauthorized: Only Admins can modify ticket ownership or requester.'
                USING ERRCODE = '42501';
        END IF;

        IF (NEW.assigned_to IS DISTINCT FROM OLD.assigned_to)
           AND v_role NOT IN ('super_admin', 'admin')
           AND NOT (v_is_end_user_reopen AND NEW.assigned_to IS NULL) THEN
            RAISE EXCEPTION 'Unauthorized: Only Admins can assign or reassign tickets.'
                USING ERRCODE = '42501';
        END IF;

        IF (NEW.support_level IS DISTINCT FROM OLD.support_level)
           AND v_role NOT IN ('super_admin', 'admin') THEN
            RAISE EXCEPTION 'Unauthorized: Use the escalation workflow to change ticket support level.'
                USING ERRCODE = '42501';
        END IF;

        IF (NEW.priority IS DISTINCT FROM OLD.priority)
           AND v_role NOT IN ('super_admin', 'admin') THEN
            RAISE EXCEPTION 'Unauthorized: Only Admins can modify ticket priority.'
                USING ERRCODE = '42501';
        END IF;

        IF (NEW.category_id IS DISTINCT FROM OLD.category_id OR NEW.subcategory_id IS DISTINCT FROM OLD.subcategory_id)
           AND v_role NOT IN ('super_admin', 'admin') THEN
            RAISE EXCEPTION 'Unauthorized: Only Admins can modify ticket classification.'
                USING ERRCODE = '42501';
        END IF;

        IF (NEW.ticket_type IS DISTINCT FROM OLD.ticket_type)
           AND v_role NOT IN ('super_admin', 'admin') THEN
            RAISE EXCEPTION 'Unauthorized: Only Admins can modify ticket type.'
                USING ERRCODE = '42501';
        END IF;
    END IF;

    IF v_is_end_user_reopen THEN
        NEW.previous_assigned_to := COALESCE(OLD.assigned_to, OLD.previous_assigned_to);
        NEW.assigned_to := NULL;
        NEW.assigned_at := NULL;
        NEW.returned_at := NOW();
        NEW.return_count := COALESCE(OLD.return_count, 0) + 1;
        NEW.resolved_at := NULL;
        NEW.closed_at := NULL;
        NEW.confirmed_at := NULL;
        NEW.confirmed_by := NULL;
    END IF;

    IF NEW.status IS DISTINCT FROM OLD.status THEN
        IF NOT public.validate_ticket_status_transition(OLD.status, NEW.status) THEN
            RAISE EXCEPTION 'Invalid status transition from % to %', OLD.status, NEW.status
                USING ERRCODE = 'check_violation';
        END IF;
    END IF;

    IF NEW.category_id IS DISTINCT FROM OLD.category_id OR NEW.subcategory_id IS DISTINCT FROM OLD.subcategory_id THEN
        SELECT COUNT(*) INTO v_valid_count
        FROM public.ticket_subcategories
        WHERE id = NEW.subcategory_id AND category_id = NEW.category_id;

        IF v_valid_count = 0 THEN
            RAISE EXCEPTION 'Subcategory ID % does not belong to Category ID %', NEW.subcategory_id, NEW.category_id
                USING ERRCODE = 'foreign_key_violation';
        END IF;
    END IF;

    IF NEW.status::TEXT = 'Resolved' AND OLD.status::TEXT <> 'Resolved' THEN
        NEW.resolved_at := COALESCE(NEW.resolved_at, NOW());
        NEW.confirmed_at := COALESCE(NEW.confirmed_at, NOW());
    ELSIF NEW.status::TEXT = 'Closed' AND OLD.status::TEXT <> 'Closed' THEN
        NEW.closed_at := COALESCE(NEW.closed_at, NOW());
    END IF;

    -- When an Admin assigns a ticket directly to an IT Support user, sync support_level
    -- from the assignee's profile if not explicitly overridden
    IF NEW.assigned_to IS DISTINCT FROM OLD.assigned_to AND NEW.assigned_to IS NOT NULL AND NOT v_is_internal_op THEN
        SELECT COALESCE(p.support_level, 'L1')
        INTO NEW.support_level
        FROM public.profiles p
        WHERE p.id = NEW.assigned_to;
        NEW.support_level := COALESCE(NEW.support_level, 'L1');
    END IF;

    NEW.updated_at := NOW();
    RETURN NEW;
END;
$$;

-- 8. RLS on public.tickets for L2 queue visibility (preserves strict L1 isolation)
DROP POLICY IF EXISTS "tickets_select_l2_queue" ON public.tickets;
CREATE POLICY "tickets_select_l2_queue"
ON public.tickets FOR SELECT
TO authenticated
USING (
    public.current_user_role() = 'it_support'
    AND public.current_user_support_level() = 'L2'
    AND support_level = 'L2'
    AND assigned_to IS NULL
    AND NOT public.is_ticket_password_request(tickets.id)
);

-- 9. SECURITY DEFINER RPC: Escalate L1 Ticket -> Level 2
CREATE OR REPLACE FUNCTION public.escalate_ticket_to_l2(
    p_ticket_id UUID,
    p_reason TEXT,
    p_target_l2_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
    v_actor_id UUID := auth.uid();
    v_actor_role VARCHAR(50);
    v_actor_level VARCHAR(10);
    v_actor_name VARCHAR(150);
    v_ticket RECORD;
    v_target_name VARCHAR(150);
    v_target_level VARCHAR(10);
    v_target_role VARCHAR(50);
    v_clean_reason TEXT := TRIM(COALESCE(p_reason, ''));
    v_recipient RECORD;
    v_event_key TEXT;
BEGIN
    IF v_actor_id IS NULL THEN
        RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
    END IF;

    v_actor_role := public.current_user_role();
    IF v_actor_role NOT IN ('it_support', 'admin', 'super_admin') THEN
        RAISE EXCEPTION 'Unauthorized: Only assigned L1 IT Support or Admins can escalate tickets.' USING ERRCODE = '42501';
    END IF;

    SELECT TRIM(COALESCE(first_name, '') || ' ' || COALESCE(last_name, '')), COALESCE(support_level, 'L1')
    INTO v_actor_name, v_actor_level
    FROM public.profiles WHERE id = v_actor_id;
    v_actor_name := COALESCE(NULLIF(TRIM(v_actor_name), ''), 'IT Support');

    IF v_actor_role = 'it_support' AND v_actor_level <> 'L1' THEN
        RAISE EXCEPTION 'Only Level 1 technicians can escalate tickets to Level 2.' USING ERRCODE = '42501';
    END IF;

    IF v_clean_reason = '' THEN
        RAISE EXCEPTION 'Escalation reason is required.' USING ERRCODE = 'check_violation';
    END IF;

    SELECT * INTO v_ticket FROM public.tickets WHERE id = p_ticket_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Ticket not found.' USING ERRCODE = 'no_data_found';
    END IF;

    IF v_actor_role = 'it_support' AND v_ticket.assigned_to IS DISTINCT FROM v_actor_id THEN
        RAISE EXCEPTION 'Unauthorized: You can only escalate tickets currently assigned to you.' USING ERRCODE = '42501';
    END IF;

    IF v_ticket.status::TEXT IN ('Resolved', 'Closed') THEN
        RAISE EXCEPTION 'Resolved or Closed tickets cannot be escalated.' USING ERRCODE = 'check_violation';
    END IF;

    IF v_ticket.support_level = 'L2' THEN
        RAISE EXCEPTION 'Ticket is already at Level 2 support.' USING ERRCODE = 'check_violation';
    END IF;

    IF p_target_l2_id IS NOT NULL THEN
        SELECT TRIM(COALESCE(p.first_name, '') || ' ' || COALESCE(p.last_name, '')), p.support_level, r.slug::TEXT
        INTO v_target_name, v_target_level, v_target_role
        FROM public.profiles p
        LEFT JOIN public.roles r ON r.id = p.role_id
        WHERE p.id = p_target_l2_id AND p.is_active = TRUE;

        IF v_target_role <> 'it_support' OR v_target_level <> 'L2' THEN
            RAISE EXCEPTION 'Selected target technician must be an active Level 2 IT Support account.' USING ERRCODE = 'check_violation';
        END IF;
    END IF;

    PERFORM set_config('app.internal_ticket_op', 'true', true);

    -- Close active assignment record
    UPDATE public.ticket_assignments
    SET unassigned_at = NOW(), status = 'escalated'
    WHERE ticket_id = p_ticket_id AND unassigned_at IS NULL;

    IF p_target_l2_id IS NOT NULL THEN
        INSERT INTO public.ticket_assignments (ticket_id, technician_id, assigned_by, status)
        VALUES (p_ticket_id, p_target_l2_id, v_actor_id, 'active');
    END IF;

    UPDATE public.tickets
    SET
        support_level = 'L2',
        escalated_from_level = COALESCE(v_ticket.support_level, 'L1'),
        escalated_by = v_actor_id,
        escalated_at = NOW(),
        escalation_reason = v_clean_reason,
        escalation_count = COALESCE(v_ticket.escalation_count, 0) + 1,
        previous_assigned_to = v_ticket.assigned_to,
        assigned_to = p_target_l2_id,
        assigned_at = CASE WHEN p_target_l2_id IS NOT NULL THEN NOW() ELSE NULL END
    WHERE id = p_ticket_id;

    INSERT INTO public.ticket_activity (
        ticket_id, actor_id, actor_name, activity_type, old_value, new_value, description
    ) VALUES (
        p_ticket_id,
        v_actor_id,
        v_actor_name,
        'escalated_to_l2',
        'L1',
        'L2',
        format('Escalated from Level 1 to Level 2%s. Reason: %s',
            CASE WHEN v_target_name IS NOT NULL THEN ' (Assigned to ' || v_target_name || ')' ELSE ' (L2 Queue)' END,
            v_clean_reason)
    );

    INSERT INTO public.audit_logs (
        actor_id, actor_role, action, entity_type, entity_id, module, status, previous_values, new_values, details, source
    ) VALUES (
        v_actor_id,
        v_actor_role,
        'ticket_escalated_to_l2',
        'ticket',
        p_ticket_id::TEXT,
        'tickets',
        'success',
        jsonb_build_object('support_level', v_ticket.support_level, 'assigned_to', v_ticket.assigned_to),
        jsonb_build_object('support_level', 'L2', 'assigned_to', p_target_l2_id),
        jsonb_build_object(
            'ticket_number', v_ticket.ticket_number,
            'ticket_type', v_ticket.ticket_type,
            'reason', v_clean_reason
        ),
        'rpc:escalate_ticket_to_l2'
    );

    v_event_key := format('escalate_l2_%s_%s', p_ticket_id::TEXT, COALESCE(v_ticket.escalation_count, 0) + 1);

    -- Notify target L2 technician OR all active L2 technicians if escalated to queue
    IF p_target_l2_id IS NOT NULL THEN
        INSERT INTO public.notifications (user_id, ticket_id, title, message, type, event_key)
        VALUES (
            p_target_l2_id,
            p_ticket_id,
            'Escalated L2 Ticket Assigned',
            format('Ticket %s (%s) was escalated from L1 to you. Reason: %s',
                v_ticket.ticket_number, COALESCE(v_ticket.ticket_type, 'Ticket'), v_clean_reason),
            'ticket_escalated',
            v_event_key || '_tech'
        )
        ON CONFLICT (user_id, event_key) WHERE event_key IS NOT NULL DO NOTHING;
    ELSE
        FOR v_recipient IN
            SELECT p.id
            FROM public.profiles p
            JOIN public.roles r ON r.id = p.role_id
            WHERE r.slug = 'it_support' AND p.support_level = 'L2' AND p.is_active = TRUE
        LOOP
            INSERT INTO public.notifications (user_id, ticket_id, title, message, type, event_key)
            VALUES (
                v_recipient.id,
                p_ticket_id,
                'Ticket Escalated to Level 2',
                format('Ticket %s (%s) was escalated to Level 2 queue. Reason: %s',
                    v_ticket.ticket_number, COALESCE(v_ticket.ticket_type, 'Ticket'), v_clean_reason),
                'ticket_escalated',
                v_event_key || '_l2'
            )
            ON CONFLICT (user_id, event_key) WHERE event_key IS NOT NULL DO NOTHING;
        END LOOP;
    END IF;

    -- Notify Admin & Super Admin
    FOR v_recipient IN
        SELECT p.id
        FROM public.profiles p
        JOIN public.roles r ON r.id = p.role_id
        WHERE r.slug IN ('super_admin', 'admin') AND p.is_active = TRUE
    LOOP
        INSERT INTO public.notifications (user_id, ticket_id, title, message, type, event_key)
        VALUES (
            v_recipient.id,
            p_ticket_id,
            'Ticket Escalated to Level 2',
            format('Ticket %s was escalated from L1 to L2 by %s. Reason: %s',
                v_ticket.ticket_number, v_actor_name, v_clean_reason),
            'ticket_escalated',
            v_event_key || '_admin'
        )
        ON CONFLICT (user_id, event_key) WHERE event_key IS NOT NULL DO NOTHING;
    END LOOP;

    RETURN jsonb_build_object(
        'success', TRUE,
        'ticket_id', p_ticket_id,
        'support_level', 'L2',
        'assigned_to', p_target_l2_id
    );
END;
$$;

-- 10. SECURITY DEFINER RPC: Claim unassigned L2 Queue ticket
CREATE OR REPLACE FUNCTION public.claim_l2_ticket(p_ticket_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
    v_actor_id UUID := auth.uid();
    v_actor_role VARCHAR(50);
    v_actor_level VARCHAR(10);
    v_actor_name VARCHAR(150);
    v_ticket RECORD;
BEGIN
    IF v_actor_id IS NULL THEN
        RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
    END IF;

    v_actor_role := public.current_user_role();
    SELECT TRIM(COALESCE(first_name, '') || ' ' || COALESCE(last_name, '')), COALESCE(support_level, 'L1')
    INTO v_actor_name, v_actor_level
    FROM public.profiles WHERE id = v_actor_id;

    IF v_actor_role <> 'it_support' OR v_actor_level <> 'L2' THEN
        RAISE EXCEPTION 'Unauthorized: Only Level 2 IT Support technicians can claim L2 queue tickets.' USING ERRCODE = '42501';
    END IF;

    SELECT * INTO v_ticket FROM public.tickets WHERE id = p_ticket_id FOR UPDATE;
    IF NOT FOUND OR v_ticket.support_level <> 'L2' OR v_ticket.assigned_to IS NOT NULL THEN
        RAISE EXCEPTION 'Ticket is not available in the Level 2 queue.' USING ERRCODE = 'check_violation';
    END IF;

    PERFORM set_config('app.internal_ticket_op', 'true', true);

    INSERT INTO public.ticket_assignments (ticket_id, technician_id, assigned_by, status)
    VALUES (p_ticket_id, v_actor_id, v_actor_id, 'active');

    UPDATE public.tickets
    SET assigned_to = v_actor_id, assigned_at = NOW(), assigned_by = v_actor_id
    WHERE id = p_ticket_id;

    INSERT INTO public.ticket_activity (
        ticket_id, actor_id, actor_name, activity_type, old_value, new_value, description
    ) VALUES (
        p_ticket_id,
        v_actor_id,
        COALESCE(NULLIF(TRIM(v_actor_name), ''), 'Level 2 Support'),
        'l2_claimed',
        NULL,
        COALESCE(NULLIF(TRIM(v_actor_name), ''), 'Level 2 Support'),
        'Level 2 technician claimed escalated ticket from the L2 queue.'
    );

    RETURN jsonb_build_object('success', TRUE, 'ticket_id', p_ticket_id, 'assigned_to', v_actor_id);
END;
$$;

-- 11. SECURITY DEFINER RPC: Return L2 Ticket -> Level 1
CREATE OR REPLACE FUNCTION public.return_ticket_to_l1(
    p_ticket_id UUID,
    p_reason TEXT,
    p_target_l1_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
    v_actor_id UUID := auth.uid();
    v_actor_role VARCHAR(50);
    v_actor_level VARCHAR(10);
    v_actor_name VARCHAR(150);
    v_ticket RECORD;
    v_target_id UUID;
    v_target_name VARCHAR(150);
    v_clean_reason TEXT := TRIM(COALESCE(p_reason, ''));
    v_recipient RECORD;
    v_event_key TEXT;
BEGIN
    IF v_actor_id IS NULL THEN
        RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
    END IF;

    v_actor_role := public.current_user_role();
    SELECT TRIM(COALESCE(first_name, '') || ' ' || COALESCE(last_name, '')), COALESCE(support_level, 'L1')
    INTO v_actor_name, v_actor_level
    FROM public.profiles WHERE id = v_actor_id;
    v_actor_name := COALESCE(NULLIF(TRIM(v_actor_name), ''), 'IT Support');

    IF NOT (v_actor_role IN ('super_admin', 'admin') OR (v_actor_role = 'it_support' AND v_actor_level = 'L2')) THEN
        RAISE EXCEPTION 'Unauthorized: Only Level 2 IT Support or Admins can return tickets to Level 1.' USING ERRCODE = '42501';
    END IF;

    IF v_clean_reason = '' THEN
        RAISE EXCEPTION 'Return reason is required.' USING ERRCODE = 'check_violation';
    END IF;

    SELECT * INTO v_ticket FROM public.tickets WHERE id = p_ticket_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Ticket not found.' USING ERRCODE = 'no_data_found';
    END IF;

    IF v_actor_role = 'it_support' AND v_ticket.assigned_to IS DISTINCT FROM v_actor_id THEN
        RAISE EXCEPTION 'Unauthorized: You can only return tickets currently assigned to you.' USING ERRCODE = '42501';
    END IF;

    IF v_ticket.status::TEXT IN ('Resolved', 'Closed') THEN
        RAISE EXCEPTION 'Resolved or Closed tickets cannot be returned to Level 1.' USING ERRCODE = 'check_violation';
    END IF;

    v_target_id := COALESCE(p_target_l1_id, v_ticket.previous_assigned_to);
    IF v_target_id IS NOT NULL THEN
        SELECT TRIM(COALESCE(first_name, '') || ' ' || COALESCE(last_name, ''))
        INTO v_target_name
        FROM public.profiles
        WHERE id = v_target_id AND is_active = TRUE;
    END IF;

    PERFORM set_config('app.internal_ticket_op', 'true', true);

    UPDATE public.ticket_assignments
    SET unassigned_at = NOW(), status = 'returned_to_l1'
    WHERE ticket_id = p_ticket_id AND unassigned_at IS NULL;

    IF v_target_id IS NOT NULL THEN
        INSERT INTO public.ticket_assignments (ticket_id, technician_id, assigned_by, status)
        VALUES (p_ticket_id, v_target_id, v_actor_id, 'active');
    END IF;

    UPDATE public.tickets
    SET
        support_level = 'L1',
        previous_assigned_to = v_ticket.assigned_to,
        assigned_to = v_target_id,
        assigned_at = CASE WHEN v_target_id IS NOT NULL THEN NOW() ELSE NULL END,
        returned_to_level_by = v_actor_id,
        returned_to_level_at = NOW(),
        return_to_level_reason = v_clean_reason
    WHERE id = p_ticket_id;

    INSERT INTO public.ticket_activity (
        ticket_id, actor_id, actor_name, activity_type, old_value, new_value, description
    ) VALUES (
        p_ticket_id,
        v_actor_id,
        v_actor_name,
        'returned_to_l1',
        'L2',
        'L1',
        format('Returned from Level 2 to Level 1%s. Reason: %s',
            CASE WHEN v_target_name IS NOT NULL THEN ' (Assigned to ' || v_target_name || ')' ELSE '' END,
            v_clean_reason)
    );

    INSERT INTO public.audit_logs (
        actor_id, actor_role, action, entity_type, entity_id, module, status, previous_values, new_values, details, source
    ) VALUES (
        v_actor_id,
        v_actor_role,
        'ticket_returned_to_l1',
        'ticket',
        p_ticket_id::TEXT,
        'tickets',
        'success',
        jsonb_build_object('support_level', v_ticket.support_level, 'assigned_to', v_ticket.assigned_to),
        jsonb_build_object('support_level', 'L1', 'assigned_to', v_target_id),
        jsonb_build_object(
            'ticket_number', v_ticket.ticket_number,
            'ticket_type', v_ticket.ticket_type,
            'reason', v_clean_reason
        ),
        'rpc:return_ticket_to_l1'
    );

    v_event_key := format('return_l1_%s_%s', p_ticket_id::TEXT, EXTRACT(EPOCH FROM NOW())::BIGINT::TEXT);

    IF v_target_id IS NOT NULL THEN
        INSERT INTO public.notifications (user_id, ticket_id, title, message, type, event_key)
        VALUES (
            v_target_id,
            p_ticket_id,
            'Ticket Returned to Level 1',
            format('Ticket %s was returned from Level 2 to Level 1 by %s. Reason: %s',
                v_ticket.ticket_number, v_actor_name, v_clean_reason),
            'ticket_returned_l1',
            v_event_key || '_tech'
        )
        ON CONFLICT (user_id, event_key) WHERE event_key IS NOT NULL DO NOTHING;
    END IF;

    FOR v_recipient IN
        SELECT p.id
        FROM public.profiles p
        JOIN public.roles r ON r.id = p.role_id
        WHERE r.slug IN ('super_admin', 'admin') AND p.is_active = TRUE
    LOOP
        INSERT INTO public.notifications (user_id, ticket_id, title, message, type, event_key)
        VALUES (
            v_recipient.id,
            p_ticket_id,
            'Ticket Returned to Level 1',
            format('Ticket %s was returned from L2 to L1 by %s. Reason: %s',
                v_ticket.ticket_number, v_actor_name, v_clean_reason),
            'ticket_returned_l1',
            v_event_key || '_admin'
        )
        ON CONFLICT (user_id, event_key) WHERE event_key IS NOT NULL DO NOTHING;
    END LOOP;

    RETURN jsonb_build_object('success', TRUE, 'ticket_id', p_ticket_id, 'support_level', 'L1', 'assigned_to', v_target_id);
END;
$$;

GRANT EXECUTE ON FUNCTION public.current_user_support_level() TO authenticated;
GRANT EXECUTE ON FUNCTION public.escalate_ticket_to_l2(UUID, TEXT, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.claim_l2_ticket(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.return_ticket_to_l1(UUID, TEXT, UUID) TO authenticated;

COMMIT;
