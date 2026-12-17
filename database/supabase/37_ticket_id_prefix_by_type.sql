-- =============================================================================
-- Linaheim IT Helpdesk — Migration 37: Ticket ID Prefix by Ticket Type
-- Safe, non-destructive migration.
--
--   1. Preserves all existing historical ticket_number values (e.g., TKT-xxxxxx).
--   2. Creates three independent PostgreSQL sequences for newly created tickets:
--        - ticket_number_req_seq  -> REQ-000001, REQ-000002, ...
--        - ticket_number_inc_seq  -> INC-000001, INC-000002, ...
--        - ticket_number_evt_seq  -> EVT-000001, EVT-000002, ...
--   3. Updates fn_tickets_before_insert() to atomically assign PREFIX-000001
--      from the corresponding sequence (concurrent-safe via nextval()).
--   4. Adds trg_tickets_immutable_number BEFORE UPDATE trigger so ticket_number
--      can never be modified after creation (across status, assignment,
--      escalation, reopening, resolution, or ticket_type edits).
--   5. Updates submit_forgot_password_request() so password change requests
--      are classified as 'Request' and receive REQ-xxxxxx IDs.
-- =============================================================================

BEGIN;

-- 1. Independent sequences per Ticket Type
CREATE SEQUENCE IF NOT EXISTS public.ticket_number_req_seq START WITH 1 INCREMENT BY 1;
CREATE SEQUENCE IF NOT EXISTS public.ticket_number_inc_seq START WITH 1 INCREMENT BY 1;
CREATE SEQUENCE IF NOT EXISTS public.ticket_number_evt_seq START WITH 1 INCREMENT BY 1;

-- Synchronize sequences if any prefixed records already exist (never modifies existing rows)
DO $$
DECLARE
    v_max_req BIGINT := 0;
    v_max_inc BIGINT := 0;
    v_max_evt BIGINT := 0;
BEGIN
    SELECT COALESCE(MAX(SUBSTRING(ticket_number FROM '^REQ-([0-9]+)$')::BIGINT), 0)
    INTO v_max_req
    FROM public.tickets
    WHERE ticket_number ~ '^REQ-[0-9]+$';

    IF v_max_req > 0 THEN
        PERFORM setval('public.ticket_number_req_seq', v_max_req + 1, false);
    END IF;

    SELECT COALESCE(MAX(SUBSTRING(ticket_number FROM '^INC-([0-9]+)$')::BIGINT), 0)
    INTO v_max_inc
    FROM public.tickets
    WHERE ticket_number ~ '^INC-[0-9]+$';

    IF v_max_inc > 0 THEN
        PERFORM setval('public.ticket_number_inc_seq', v_max_inc + 1, false);
    END IF;

    SELECT COALESCE(MAX(SUBSTRING(ticket_number FROM '^EVT-([0-9]+)$')::BIGINT), 0)
    INTO v_max_evt
    FROM public.tickets
    WHERE ticket_number ~ '^EVT-[0-9]+$';

    IF v_max_evt > 0 THEN
        PERFORM setval('public.ticket_number_evt_seq', v_max_evt + 1, false);
    END IF;
END $$;

-- 2. Atomic, concurrency-safe Ticket ID generator by Ticket Type
CREATE OR REPLACE FUNCTION public.generate_ticket_number_for_type(p_ticket_type TEXT)
RETURNS VARCHAR(30)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_clean_type TEXT := TRIM(COALESCE(p_ticket_type, ''));
BEGIN
    IF v_clean_type = 'Request' THEN
        RETURN 'REQ-' || LPAD(nextval('public.ticket_number_req_seq')::TEXT, 6, '0');
    ELSIF v_clean_type = 'Incident' THEN
        RETURN 'INC-' || LPAD(nextval('public.ticket_number_inc_seq')::TEXT, 6, '0');
    ELSIF v_clean_type = 'Event' THEN
        RETURN 'EVT-' || LPAD(nextval('public.ticket_number_evt_seq')::TEXT, 6, '0');
    ELSE
        RETURN 'TKT-' || LPAD(nextval('public.ticket_number_seq')::TEXT, 6, '0');
    END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.generate_ticket_number_for_type(TEXT) FROM PUBLIC, anon, authenticated;

-- 3. Update BEFORE INSERT trigger function to assign type-prefixed ticket_number
CREATE OR REPLACE FUNCTION public.fn_tickets_before_insert()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
    v_role VARCHAR(50);
    v_is_system_insert BOOLEAN;
BEGIN
    v_is_system_insert := (
        current_setting('app.system_ticket_insert', true) = 'true'
        OR session_user IN ('supabase_auth_admin', 'postgres', 'supabase_admin')
        OR auth.role() = 'service_role'
    );

    IF NOT v_is_system_insert THEN
        v_role := public.current_user_role();
        IF v_role IS NULL THEN
            RAISE EXCEPTION 'Unauthorized: Active authenticated profile required to create tickets.'
                USING ERRCODE = '42501';
        END IF;

        IF v_role NOT IN ('super_admin', 'admin') THEN
            NEW.requester_id := auth.uid();
            NEW.status := 'New';
            NEW.assigned_to := NULL;
            NEW.resolved_at := NULL;
            NEW.closed_at := NULL;
            NEW.request_source := 'portal';
        END IF;
    END IF;

    -- Password change requests are always classified as Request
    IF NEW.request_source = 'forgot_password' AND (NEW.ticket_type IS NULL OR TRIM(NEW.ticket_type) = '') THEN
        NEW.ticket_type := 'Request';
    END IF;

    -- Always generate permanent, concurrency-safe prefixed ticket_number server-side
    NEW.ticket_number := public.generate_ticket_number_for_type(NEW.ticket_type);
    NEW.created_at := NOW();
    NEW.updated_at := NOW();
    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_tickets_before_insert() FROM PUBLIC, anon, authenticated;

-- 4. Dedicated BEFORE UPDATE immutability trigger for ticket_number
CREATE OR REPLACE FUNCTION public.fn_tickets_enforce_immutable_number()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    IF NEW.ticket_number IS DISTINCT FROM OLD.ticket_number THEN
        RAISE EXCEPTION 'Ticket numbers are permanent and immutable after creation.'
            USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_tickets_enforce_immutable_number() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_tickets_immutable_number ON public.tickets;
CREATE TRIGGER trg_tickets_immutable_number
    BEFORE UPDATE ON public.tickets
    FOR EACH ROW
    EXECUTE FUNCTION public.fn_tickets_enforce_immutable_number();

-- 5. Ensure submit_forgot_password_request() classifies tickets as 'Request' -> REQ-xxxxxx
CREATE OR REPLACE FUNCTION public.submit_forgot_password_request(
    p_full_name TEXT,
    p_email TEXT,
    p_department_name TEXT DEFAULT NULL,
    p_reason TEXT DEFAULT NULL
)
RETURNS TABLE (
    ticket_id UUID,
    ticket_number VARCHAR(30)
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
    v_clean_name TEXT := TRIM(COALESCE(p_full_name, ''));
    v_clean_email TEXT := LOWER(TRIM(COALESCE(p_email, '')));
    v_clean_reason TEXT := TRIM(COALESCE(p_reason, ''));
    v_user_id UUID;
    v_profile_dept_id BIGINT;
    v_input_dept_id BIGINT;
    v_category_id BIGINT;
    v_subcategory_id BIGINT;
    v_ticket_id UUID;
    v_ticket_number VARCHAR(30);
BEGIN
    IF v_clean_name = '' THEN
        RAISE EXCEPTION 'Full name is required.' USING ERRCODE = 'check_violation';
    END IF;

    IF v_clean_email = '' OR v_clean_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN
        RAISE EXCEPTION 'Valid company email is required.' USING ERRCODE = 'check_violation';
    END IF;

    SELECT id INTO v_category_id
    FROM public.ticket_categories
    WHERE LOWER(name) LIKE '%account%'
       OR LOWER(name) LIKE '%access%'
    ORDER BY id ASC
    LIMIT 1;

    IF v_category_id IS NOT NULL THEN
        SELECT id INTO v_subcategory_id
        FROM public.ticket_subcategories
        WHERE category_id = v_category_id
          AND (LOWER(name) LIKE '%password%' OR LOWER(name) LIKE '%login%')
        ORDER BY id ASC
        LIMIT 1;
    END IF;

    IF v_subcategory_id IS NULL THEN
        SELECT id, category_id INTO v_subcategory_id, v_category_id
        FROM public.ticket_subcategories
        ORDER BY id ASC
        LIMIT 1;
    END IF;

    IF p_department_name IS NOT NULL AND TRIM(p_department_name) <> '' THEN
        SELECT id INTO v_input_dept_id
        FROM public.departments
        WHERE LOWER(name) = LOWER(TRIM(p_department_name))
          AND is_active = TRUE
        LIMIT 1;
    END IF;

    SELECT id, department_id
    INTO v_user_id, v_profile_dept_id
    FROM public.profiles
    WHERE LOWER(email) = v_clean_email
    LIMIT 1;

    PERFORM set_config('app.system_ticket_insert', 'true', true);

    INSERT INTO public.tickets (
        requester_id,
        requester_name,
        requester_email,
        department_id,
        category_id,
        subcategory_id,
        ticket_type,
        subject,
        description,
        priority,
        status,
        request_source
    ) VALUES (
        v_user_id,
        v_clean_name,
        v_clean_email,
        COALESCE(v_profile_dept_id, v_input_dept_id),
        v_category_id,
        v_subcategory_id,
        'Request',
        'Password Change Request',
        CASE
            WHEN v_clean_reason <> ''
            THEN 'Password reset requested for employee ' || v_clean_name || ' (' || v_clean_email || '). Reason: ' || v_clean_reason
            ELSE 'Password reset requested for employee ' || v_clean_name || ' (' || v_clean_email || '). Identity verification required.'
        END,
        'Medium',
        'New',
        'forgot_password'
    )
    RETURNING id, public.tickets.ticket_number INTO v_ticket_id, v_ticket_number;

    PERFORM set_config('app.system_ticket_insert', '', true);

    RETURN QUERY SELECT v_ticket_id, v_ticket_number;
END;
$$;

REVOKE ALL ON FUNCTION public.submit_forgot_password_request(TEXT, TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submit_forgot_password_request(TEXT, TEXT, TEXT, TEXT) TO anon, authenticated;

COMMIT;
