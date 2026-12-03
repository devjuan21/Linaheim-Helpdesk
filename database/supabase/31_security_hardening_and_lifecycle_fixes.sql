-- =============================================================================
-- Migration 31: Security Hardening, Field-Level RBAC, Storage Policies & Indexes
--
-- Addresses verified security, RBAC, and performance findings:
--   1. Restrict public.fn_generate_employee_id() to super_admin / admin / service_role.
--   2. Restore field-level RBAC guards on public.fn_tickets_before_update()
--      (End Users and IT Support cannot modify assigned_to, priority, requester_id,
--      subject, description, category_id, subcategory_id, ticket_number, request_source).
--   3. Block Admin from resetting Super Admin or other Admin passwords via
--      ticket_password_resets trigger (rolls back transaction including auth.users).
--   4. Harden ticket_attachments_storage_select (block End Users from internal note files)
--      and ticket_attachments_storage_insert (require active authenticated profile).
--   5. Add missing indexes on foreign keys and high-traffic filter columns.
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- 1. Restrict fn_generate_employee_id to Super Admin / Admin / service_role
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_generate_employee_id(p_role_slug TEXT)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_caller_role TEXT;
    v_prefix TEXT;
    v_next_val INT;
    v_role_slug TEXT := LOWER(TRIM(COALESCE(p_role_slug, 'end_user')));
    v_candidate TEXT;
BEGIN
    IF auth.uid() IS NOT NULL THEN
        v_caller_role := public.current_user_role();
        IF v_caller_role IS NULL OR v_caller_role NOT IN ('super_admin', 'admin') THEN
            RAISE EXCEPTION 'Forbidden: Only Super Admin and Admin can generate Employee IDs.'
                USING ERRCODE = '42501';
        END IF;
    END IF;

    IF v_role_slug IN ('super_admin', 'superadmin', 'sadmin') THEN
        v_role_slug := 'super_admin';
        v_prefix := 'LIN-SADM-';
    ELSIF v_role_slug IN ('admin', 'administrator', 'adm') THEN
        v_role_slug := 'admin';
        v_prefix := 'LIN-ADM-';
    ELSIF v_role_slug IN ('it_support', 'itsupport', 'tech', 'technician') THEN
        v_role_slug := 'it_support';
        v_prefix := 'LIN-ITS-';
    ELSE
        v_role_slug := 'end_user';
        v_prefix := 'LIN-EMP-';
    END IF;

    LOOP
        UPDATE public.employee_id_counters
        SET last_value = last_value + 1,
            updated_at = NOW()
        WHERE role_slug = v_role_slug
        RETURNING last_value INTO v_next_val;

        IF v_next_val IS NULL THEN
            INSERT INTO public.employee_id_counters (role_slug, prefix, last_value, updated_at)
            VALUES (v_role_slug, v_prefix, 1, NOW())
            ON CONFLICT (role_slug) DO UPDATE
                SET last_value = employee_id_counters.last_value + 1,
                    updated_at = NOW()
            RETURNING last_value INTO v_next_val;
        END IF;

        v_candidate := v_prefix || LPAD(v_next_val::TEXT, 4, '0');

        IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE employee_id = v_candidate) THEN
            EXIT;
        END IF;
    END LOOP;

    RETURN v_candidate;
END;
$$;

-- -----------------------------------------------------------------------------
-- 2. Restore Field-Level RBAC Guards in fn_tickets_before_update()
-- -----------------------------------------------------------------------------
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

    -- Field-level RBAC enforcement for authenticated non-service callers
    IF auth.uid() IS NOT NULL THEN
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
           AND v_role NOT IN ('super_admin', 'admin') THEN
            RAISE EXCEPTION 'Unauthorized: Only Admins can assign or reassign tickets.'
                USING ERRCODE = '42501';
        END IF;

        IF (NEW.priority IS DISTINCT FROM OLD.priority)
           AND v_role NOT IN ('super_admin', 'admin') THEN
            RAISE EXCEPTION 'Unauthorized: Only Admins can adjust ticket priority after creation.'
                USING ERRCODE = '42501';
        END IF;

        IF v_role = 'end_user' THEN
            IF OLD.requester_id IS DISTINCT FROM auth.uid() THEN
                RAISE EXCEPTION 'Unauthorized: End-Users can only update their own tickets.'
                    USING ERRCODE = '42501';
            END IF;

            IF NEW.subject IS DISTINCT FROM OLD.subject
               OR NEW.description IS DISTINCT FROM OLD.description
               OR NEW.category_id IS DISTINCT FROM OLD.category_id
               OR NEW.subcategory_id IS DISTINCT FROM OLD.subcategory_id
               OR NEW.department_id IS DISTINCT FROM OLD.department_id
               OR NEW.requester_name IS DISTINCT FROM OLD.requester_name
               OR NEW.requester_email IS DISTINCT FROM OLD.requester_email
               OR NEW.request_source IS DISTINCT FROM OLD.request_source
               OR NEW.ticket_number IS DISTINCT FROM OLD.ticket_number THEN
                RAISE EXCEPTION 'Unauthorized: End-Users cannot modify submitted ticket metadata directly.'
                    USING ERRCODE = '42501';
            END IF;
        END IF;

        IF v_role = 'it_support' THEN
            IF OLD.assigned_to IS DISTINCT FROM auth.uid() THEN
                RAISE EXCEPTION 'Unauthorized: IT Support can only update tickets assigned to them.'
                    USING ERRCODE = '42501';
            END IF;

            IF NEW.subject IS DISTINCT FROM OLD.subject
               OR NEW.description IS DISTINCT FROM OLD.description
               OR NEW.department_id IS DISTINCT FROM OLD.department_id
               OR NEW.requester_name IS DISTINCT FROM OLD.requester_name
               OR NEW.requester_email IS DISTINCT FROM OLD.requester_email
               OR NEW.request_source IS DISTINCT FROM OLD.request_source
               OR NEW.ticket_number IS DISTINCT FROM OLD.ticket_number THEN
                RAISE EXCEPTION 'Unauthorized: IT Support cannot modify original requester submission fields.'
                    USING ERRCODE = '42501';
            END IF;
        END IF;
    END IF;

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
        IF v_role = 'it_support' THEN
            RAISE EXCEPTION 'IT Support cannot directly confirm resolution. End-User confirmation is required.'
                USING ERRCODE = '42501';
        END IF;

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

-- -----------------------------------------------------------------------------
-- 3. Block Admin from Resetting Super Admin / Admin Passwords
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.enforce_password_reset_target_rbac()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_caller_role TEXT;
    v_target_role TEXT;
BEGIN
    IF auth.uid() IS NOT NULL AND NEW.target_user_id IS NOT NULL THEN
        v_caller_role := public.current_user_role();
        SELECT r.name INTO v_target_role
        FROM public.profiles p
        JOIN public.roles r ON r.id = p.role_id
        WHERE p.id = NEW.target_user_id;

        IF v_caller_role = 'admin' AND v_target_role IN ('super_admin', 'admin') THEN
            RAISE EXCEPTION 'Forbidden: Admins cannot reset passwords for Super Admin or other Admin accounts.'
                USING ERRCODE = '42501';
        END IF;
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_password_reset_target_rbac ON public.ticket_password_resets;
CREATE TRIGGER trg_enforce_password_reset_target_rbac
    BEFORE INSERT ON public.ticket_password_resets
    FOR EACH ROW
    EXECUTE FUNCTION public.enforce_password_reset_target_rbac();

-- -----------------------------------------------------------------------------
-- 4. Harden Storage Policies for ticket-attachments
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS "ticket_attachments_storage_select" ON storage.objects;
CREATE POLICY "ticket_attachments_storage_select"
ON storage.objects FOR SELECT
TO authenticated
USING (
    bucket_id = 'ticket-attachments'
    AND (
        public.current_user_role() IN ('super_admin', 'admin')
        OR EXISTS (
            SELECT 1
            FROM public.ticket_attachments ta
            JOIN public.tickets t ON t.id = ta.ticket_id
            LEFT JOIN public.ticket_messages tm ON tm.id = ta.message_id
            WHERE ta.storage_path = storage.objects.name
              AND (
                  (public.current_user_role() = 'it_support' AND t.assigned_to = auth.uid())
                  OR (t.requester_id = auth.uid() AND COALESCE(tm.is_internal, FALSE) = FALSE)
              )
        )
    )
);

DROP POLICY IF EXISTS "ticket_attachments_storage_insert" ON storage.objects;
CREATE POLICY "ticket_attachments_storage_insert"
ON storage.objects FOR INSERT
TO authenticated
WITH CHECK (
    bucket_id = 'ticket-attachments'
    AND auth.uid() IS NOT NULL
    AND EXISTS (
        SELECT 1
        FROM public.profiles p
        WHERE p.id = auth.uid()
          AND p.is_active = TRUE
    )
);

-- -----------------------------------------------------------------------------
-- 5. Performance Indexes on Foreign Keys & High-Traffic Filter Columns
-- -----------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_ticket_assignments_ticket ON public.ticket_assignments(ticket_id);
CREATE INDEX IF NOT EXISTS idx_ticket_assignments_tech ON public.ticket_assignments(technician_id);
CREATE INDEX IF NOT EXISTS idx_ticket_assignments_status ON public.ticket_assignments(status);

CREATE INDEX IF NOT EXISTS idx_tickets_priority ON public.tickets(priority);
CREATE INDEX IF NOT EXISTS idx_tickets_request_source ON public.tickets(request_source);
CREATE INDEX IF NOT EXISTS idx_tickets_requester_email_lower ON public.tickets(LOWER(requester_email));

CREATE INDEX IF NOT EXISTS idx_profiles_email_lower ON public.profiles(LOWER(email));
CREATE INDEX IF NOT EXISTS idx_profiles_is_active ON public.profiles(is_active);

CREATE INDEX IF NOT EXISTS idx_ticket_password_resets_processed_by ON public.ticket_password_resets(processed_by);
CREATE INDEX IF NOT EXISTS idx_kb_articles_author ON public.knowledge_base_articles(author_id);
CREATE INDEX IF NOT EXISTS idx_kb_articles_keywords_gin ON public.knowledge_base_articles USING GIN (keywords);
CREATE INDEX IF NOT EXISTS idx_assistant_messages_user ON public.assistant_messages(user_id);

COMMIT;
