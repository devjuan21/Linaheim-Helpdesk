-- =============================================================================
-- Migration 30: Password Change Request Routing, RBAC, and RLS Enforcement
--
-- Objective:
--   Enforce the business rule that Password Change / Reset Requests must be
--   handled exclusively by Super Admin and Admin:
--     1. Helper function public.is_password_change_request(...) to reliably
--        classify password change requests using category, subcategory,
--        request_source, subject, and description.
--     2. Trigger public.enforce_password_request_routing() on public.tickets
--        to reject any direct API/SQL attempt to assign a password change
--        request to an it_support user, and block it_support updates.
--     3. RESTRICTIVE RLS policies on public.tickets, public.ticket_messages,
--        public.ticket_activity, and public.ticket_attachments so it_support
--        cannot SELECT, INSERT, or UPDATE password change requests or their
--        child records.
--     4. Clean up any existing password change requests that were mistakenly
--        assigned to an it_support technician (resetting assigned_to = NULL
--        while preserving ticket status and history).
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- 1. Helper Function: Classify Password Change / Reset Requests
-- -----------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.is_password_change_request(UUID, UUID, TEXT, TEXT, TEXT);
DROP FUNCTION IF EXISTS public.is_password_change_request(INTEGER, INTEGER, TEXT, TEXT, TEXT);

CREATE OR REPLACE FUNCTION public.is_password_change_request(
    p_category_id INTEGER,
    p_subcategory_id INTEGER,
    p_subject TEXT,
    p_description TEXT,
    p_request_source TEXT
)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_cat_name TEXT := '';
    v_sub_name TEXT := '';
    v_subject TEXT := LOWER(COALESCE(p_subject, ''));
    v_desc TEXT := LOWER(COALESCE(p_description, ''));
    v_source TEXT := LOWER(COALESCE(p_request_source, ''));
BEGIN
    IF v_source LIKE '%forgot password%' OR v_source LIKE '%password%' THEN
        RETURN TRUE;
    END IF;

    IF p_category_id IS NOT NULL THEN
        SELECT LOWER(COALESCE(name, '')) INTO v_cat_name
        FROM public.ticket_categories
        WHERE id = p_category_id;

        IF v_cat_name LIKE '%account%' THEN
            RETURN TRUE;
        END IF;
    END IF;

    IF p_subcategory_id IS NOT NULL THEN
        SELECT LOWER(COALESCE(name, '')) INTO v_sub_name
        FROM public.ticket_subcategories
        WHERE id = p_subcategory_id;

        IF v_sub_name LIKE '%password%' OR v_sub_name LIKE '%account locked%' THEN
            RETURN TRUE;
        END IF;
    END IF;

    IF v_subject LIKE '%password%' OR v_desc LIKE '%password%' THEN
        RETURN TRUE;
    END IF;

    RETURN FALSE;
END;
$$;

-- Convenience overload taking a ticket_id
CREATE OR REPLACE FUNCTION public.is_ticket_password_request(p_ticket_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT COALESCE(
        (
            SELECT public.is_password_change_request(
                t.category_id,
                t.subcategory_id,
                t.subject,
                t.description,
                t.request_source::TEXT
            )
            FROM public.tickets t
            WHERE t.id = p_ticket_id
        ),
        FALSE
    );
$$;

-- -----------------------------------------------------------------------------
-- 2. Trigger: Reject IT Support Assignment or Modification on Password Requests
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.enforce_password_request_routing()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_is_password_req BOOLEAN;
    v_assignee_role TEXT;
    v_caller_role public.app_role;
BEGIN
    v_is_password_req := public.is_password_change_request(
        NEW.category_id,
        NEW.subcategory_id,
        NEW.subject,
        NEW.description,
        NEW.request_source::TEXT
    );

    IF v_is_password_req THEN
        -- Block any assignment to an it_support technician
        IF NEW.assigned_to IS NOT NULL THEN
            SELECT r.name INTO v_assignee_role
            FROM public.profiles p
            JOIN public.roles r ON r.id = p.role_id
            WHERE p.id = NEW.assigned_to;

            IF v_assignee_role = 'it_support' THEN
                RAISE EXCEPTION 'Forbidden: Password change requests cannot be assigned to IT Support and must be handled exclusively by Super Admin or Admin.'
                    USING ERRCODE = '42501';
            END IF;
        END IF;

        -- Block any it_support user from updating a password change request
        IF TG_OP = 'UPDATE' AND auth.uid() IS NOT NULL THEN
            v_caller_role := public.current_user_role();
            IF v_caller_role = 'it_support' THEN
                RAISE EXCEPTION 'Forbidden: IT Support cannot access or modify password change requests.'
                    USING ERRCODE = '42501';
            END IF;
        END IF;
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_password_request_routing ON public.tickets;
CREATE TRIGGER trg_enforce_password_request_routing
    BEFORE INSERT OR UPDATE ON public.tickets
    FOR EACH ROW
    EXECUTE FUNCTION public.enforce_password_request_routing();

-- -----------------------------------------------------------------------------
-- 3. RESTRICTIVE RLS Policies: Exclude Password Requests from IT Support
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS "tickets_block_it_support_password_requests_select" ON public.tickets;
CREATE POLICY "tickets_block_it_support_password_requests_select"
ON public.tickets
AS RESTRICTIVE
FOR SELECT
TO authenticated
USING (
    public.current_user_role() <> 'it_support'
    OR NOT public.is_password_change_request(
        category_id,
        subcategory_id,
        subject,
        description,
        request_source::TEXT
    )
);

DROP POLICY IF EXISTS "tickets_block_it_support_password_requests_update" ON public.tickets;
CREATE POLICY "tickets_block_it_support_password_requests_update"
ON public.tickets
AS RESTRICTIVE
FOR UPDATE
TO authenticated
USING (
    public.current_user_role() <> 'it_support'
    OR NOT public.is_password_change_request(
        category_id,
        subcategory_id,
        subject,
        description,
        request_source::TEXT
    )
)
WITH CHECK (
    public.current_user_role() <> 'it_support'
    OR NOT public.is_password_change_request(
        category_id,
        subcategory_id,
        subject,
        description,
        request_source::TEXT
    )
);

DROP POLICY IF EXISTS "messages_block_it_support_password_requests" ON public.ticket_messages;
CREATE POLICY "messages_block_it_support_password_requests"
ON public.ticket_messages
AS RESTRICTIVE
FOR ALL
TO authenticated
USING (
    public.current_user_role() <> 'it_support'
    OR NOT public.is_ticket_password_request(ticket_id)
)
WITH CHECK (
    public.current_user_role() <> 'it_support'
    OR NOT public.is_ticket_password_request(ticket_id)
);

DROP POLICY IF EXISTS "activity_block_it_support_password_requests" ON public.ticket_activity;
CREATE POLICY "activity_block_it_support_password_requests"
ON public.ticket_activity
AS RESTRICTIVE
FOR ALL
TO authenticated
USING (
    public.current_user_role() <> 'it_support'
    OR NOT public.is_ticket_password_request(ticket_id)
)
WITH CHECK (
    public.current_user_role() <> 'it_support'
    OR NOT public.is_ticket_password_request(ticket_id)
);

DROP POLICY IF EXISTS "attachments_block_it_support_password_requests" ON public.ticket_attachments;
CREATE POLICY "attachments_block_it_support_password_requests"
ON public.ticket_attachments
AS RESTRICTIVE
FOR ALL
TO authenticated
USING (
    public.current_user_role() <> 'it_support'
    OR NOT public.is_ticket_password_request(ticket_id)
)
WITH CHECK (
    public.current_user_role() <> 'it_support'
    OR NOT public.is_ticket_password_request(ticket_id)
);

-- -----------------------------------------------------------------------------
-- 4. Unassign any existing Password Change Requests previously assigned to IT Support
-- -----------------------------------------------------------------------------
UPDATE public.tickets t
SET assigned_to = NULL,
    updated_at = NOW()
FROM public.profiles p
JOIN public.roles r ON r.id = p.role_id
WHERE t.assigned_to = p.id
  AND r.name = 'it_support'
  AND public.is_password_change_request(
      t.category_id,
      t.subcategory_id,
      t.subject,
      t.description,
      t.request_source::TEXT
  );

COMMIT;
