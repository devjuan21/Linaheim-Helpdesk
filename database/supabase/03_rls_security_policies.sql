-- =============================================================================
-- File: 03_rls_security_policies.sql (Order 3 of 7)
-- =============================================================================

BEGIN;

-- Preflight Guard
DO $$
BEGIN
    IF to_regprocedure('public.current_user_role()') IS NULL
       OR to_regprocedure('public.role_slug_by_id(integer)') IS NULL THEN
        RAISE EXCEPTION 'Precondition failed: Role helper functions missing. Apply 02_functions_and_triggers.sql first.';
    END IF;
END $$;

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.companies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.departments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ticket_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ticket_subcategories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tickets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ticket_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ticket_attachments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ticket_activity ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.system_settings ENABLE ROW LEVEL SECURITY;

-- 1. Profiles
DROP POLICY IF EXISTS "profiles_select_own_or_staff" ON public.profiles;
CREATE POLICY "profiles_select_own_or_staff"
ON public.profiles FOR SELECT
TO authenticated
USING (
    id = auth.uid()
    OR public.current_user_role() IN ('super_admin', 'admin')
    OR (
        public.current_user_role() = 'it_support'
        AND EXISTS (
            SELECT 1 FROM public.tickets t
            WHERE t.assigned_to = auth.uid()
              AND t.requester_id = profiles.id
        )
    )
);

DROP POLICY IF EXISTS "profiles_update_own" ON public.profiles;
CREATE POLICY "profiles_update_own"
ON public.profiles FOR UPDATE
TO authenticated
USING (id = auth.uid() AND is_active = TRUE)
WITH CHECK (id = auth.uid() AND is_active = TRUE);

DROP POLICY IF EXISTS "profiles_admin_all" ON public.profiles;
DROP POLICY IF EXISTS "profiles_admin_insert" ON public.profiles;
CREATE POLICY "profiles_admin_insert"
ON public.profiles FOR INSERT
TO authenticated
WITH CHECK (
    (
        public.current_user_role() = 'super_admin'
        AND public.role_slug_by_id(role_id) IN ('admin', 'it_support', 'end_user')
    )
    OR (
        public.current_user_role() = 'admin'
        AND public.role_slug_by_id(role_id) IN ('it_support', 'end_user')
    )
);

DROP POLICY IF EXISTS "profiles_admin_update" ON public.profiles;
CREATE POLICY "profiles_admin_update"
ON public.profiles FOR UPDATE
TO authenticated
USING (
    public.current_user_role() = 'super_admin'
    OR (
        public.current_user_role() = 'admin'
        AND public.role_slug_by_id(role_id) IN ('it_support', 'end_user')
    )
)
WITH CHECK (
    public.current_user_role() = 'super_admin'
    OR (
        public.current_user_role() = 'admin'
        AND public.role_slug_by_id(role_id) IN ('it_support', 'end_user')
    )
);

-- 2. Companies & Departments
DROP POLICY IF EXISTS "companies_read" ON public.companies;
CREATE POLICY "companies_read"
ON public.companies FOR SELECT
TO authenticated, anon
USING (TRUE);

DROP POLICY IF EXISTS "companies_admin_write" ON public.companies;
DROP POLICY IF EXISTS "companies_super_admin_write" ON public.companies;
CREATE POLICY "companies_super_admin_write"
ON public.companies FOR ALL
TO authenticated
USING (public.current_user_role() = 'super_admin')
WITH CHECK (public.current_user_role() = 'super_admin');

DROP POLICY IF EXISTS "departments_read_all" ON public.departments;
CREATE POLICY "departments_read_all"
ON public.departments FOR SELECT
TO authenticated, anon
USING (is_active = TRUE OR public.current_user_role() IN ('super_admin', 'admin'));

DROP POLICY IF EXISTS "departments_admin_write" ON public.departments;
CREATE POLICY "departments_admin_write"
ON public.departments FOR ALL
TO authenticated
USING (public.current_user_role() IN ('super_admin', 'admin'))
WITH CHECK (public.current_user_role() IN ('super_admin', 'admin'));

-- 3. Roles
DROP POLICY IF EXISTS "roles_read" ON public.roles;
CREATE POLICY "roles_read"
ON public.roles FOR SELECT
TO authenticated
USING (public.current_user_role() IS NOT NULL);

DROP POLICY IF EXISTS "roles_super_admin_write" ON public.roles;
CREATE POLICY "roles_super_admin_write"
ON public.roles FOR ALL
TO authenticated
USING (public.current_user_role() = 'super_admin')
WITH CHECK (public.current_user_role() = 'super_admin');

-- 4. Categories & Subcategories
DROP POLICY IF EXISTS "categories_read_all" ON public.ticket_categories;
CREATE POLICY "categories_read_all"
ON public.ticket_categories FOR SELECT
TO authenticated, anon
USING (is_active = TRUE OR public.current_user_role() IN ('super_admin', 'admin'));

DROP POLICY IF EXISTS "categories_admin_write" ON public.ticket_categories;
CREATE POLICY "categories_admin_write"
ON public.ticket_categories FOR ALL
TO authenticated
USING (public.current_user_role() IN ('super_admin', 'admin'))
WITH CHECK (public.current_user_role() IN ('super_admin', 'admin'));

DROP POLICY IF EXISTS "subcategories_read_all" ON public.ticket_subcategories;
CREATE POLICY "subcategories_read_all"
ON public.ticket_subcategories FOR SELECT
TO authenticated, anon
USING (is_active = TRUE OR public.current_user_role() IN ('super_admin', 'admin'));

DROP POLICY IF EXISTS "subcategories_admin_write" ON public.ticket_subcategories;
CREATE POLICY "subcategories_admin_write"
ON public.ticket_subcategories FOR ALL
TO authenticated
USING (public.current_user_role() IN ('super_admin', 'admin'))
WITH CHECK (public.current_user_role() IN ('super_admin', 'admin'));

-- 5. Tickets
DROP POLICY IF EXISTS "tickets_select" ON public.tickets;
CREATE POLICY "tickets_select"
ON public.tickets FOR SELECT
TO authenticated
USING (
    public.current_user_role() IS NOT NULL
    AND (
        requester_id = auth.uid()
        OR (public.current_user_role() = 'it_support' AND assigned_to = auth.uid())
        OR public.current_user_role() IN ('super_admin', 'admin')
    )
);

DROP POLICY IF EXISTS "tickets_insert" ON public.tickets;
CREATE POLICY "tickets_insert"
ON public.tickets FOR INSERT
TO authenticated
WITH CHECK (
    public.current_user_role() IS NOT NULL
    AND (
        requester_id = auth.uid()
        OR public.current_user_role() IN ('super_admin', 'admin')
    )
);

DROP POLICY IF EXISTS "tickets_update" ON public.tickets;
CREATE POLICY "tickets_update"
ON public.tickets FOR UPDATE
TO authenticated
USING (
    public.current_user_role() IS NOT NULL
    AND (
        requester_id = auth.uid()
        OR (public.current_user_role() = 'it_support' AND assigned_to = auth.uid())
        OR public.current_user_role() IN ('super_admin', 'admin')
    )
)
WITH CHECK (
    public.current_user_role() IS NOT NULL
    AND (
        requester_id = auth.uid()
        OR (public.current_user_role() = 'it_support' AND assigned_to = auth.uid())
        OR public.current_user_role() IN ('super_admin', 'admin')
    )
);

-- 6. Ticket Messages
DROP POLICY IF EXISTS "messages_select" ON public.ticket_messages;
CREATE POLICY "messages_select"
ON public.ticket_messages FOR SELECT
TO authenticated
USING (
    public.current_user_role() IS NOT NULL
    AND (
        (
            NOT is_internal
            AND EXISTS (
                SELECT 1 FROM public.tickets t
                WHERE t.id = ticket_messages.ticket_id
                  AND t.requester_id = auth.uid()
            )
        )
        OR (
            public.current_user_role() = 'it_support'
            AND EXISTS (
                SELECT 1 FROM public.tickets t
                WHERE t.id = ticket_messages.ticket_id
                  AND t.assigned_to = auth.uid()
            )
        )
        OR public.current_user_role() IN ('super_admin', 'admin')
    )
);

DROP POLICY IF EXISTS "messages_insert" ON public.ticket_messages;
CREATE POLICY "messages_insert"
ON public.ticket_messages FOR INSERT
TO authenticated
WITH CHECK (
    public.current_user_role() IS NOT NULL
    AND author_id = auth.uid()
    AND (
        (
            NOT is_internal
            AND EXISTS (
                SELECT 1 FROM public.tickets t
                WHERE t.id = ticket_messages.ticket_id
                  AND t.requester_id = auth.uid()
            )
        )
        OR (
            public.current_user_role() = 'it_support'
            AND EXISTS (
                SELECT 1 FROM public.tickets t
                WHERE t.id = ticket_messages.ticket_id
                  AND t.assigned_to = auth.uid()
            )
        )
        OR public.current_user_role() IN ('super_admin', 'admin')
    )
);

-- 7. Ticket Attachments
DROP POLICY IF EXISTS "attachments_select" ON public.ticket_attachments;
CREATE POLICY "attachments_select"
ON public.ticket_attachments FOR SELECT
TO authenticated
USING (
    public.current_user_role() IS NOT NULL
    AND (
        (
            EXISTS (
                SELECT 1 FROM public.tickets t
                WHERE t.id = ticket_attachments.ticket_id
                  AND t.requester_id = auth.uid()
            )
            AND (
                message_id IS NULL
                OR EXISTS (
                    SELECT 1 FROM public.ticket_messages m
                    WHERE m.id = ticket_attachments.message_id
                      AND m.ticket_id = ticket_attachments.ticket_id
                      AND m.is_internal = FALSE
                )
            )
        )
        OR (
            public.current_user_role() = 'it_support'
            AND EXISTS (
                SELECT 1 FROM public.tickets t
                WHERE t.id = ticket_attachments.ticket_id
                  AND t.assigned_to = auth.uid()
            )
        )
        OR public.current_user_role() IN ('super_admin', 'admin')
    )
);

DROP POLICY IF EXISTS "attachments_insert" ON public.ticket_attachments;
CREATE POLICY "attachments_insert"
ON public.ticket_attachments FOR INSERT
TO authenticated
WITH CHECK (
    public.current_user_role() IS NOT NULL
    AND uploaded_by = auth.uid()
    AND (
        message_id IS NULL
        OR EXISTS (
            SELECT 1 FROM public.ticket_messages m
            WHERE m.id = ticket_attachments.message_id
              AND m.ticket_id = ticket_attachments.ticket_id
        )
    )
    AND (
        (
            EXISTS (
                SELECT 1 FROM public.tickets t
                WHERE t.id = ticket_attachments.ticket_id
                  AND t.requester_id = auth.uid()
            )
            AND (
                message_id IS NULL
                OR EXISTS (
                    SELECT 1 FROM public.ticket_messages m
                    WHERE m.id = ticket_attachments.message_id
                      AND m.ticket_id = ticket_attachments.ticket_id
                      AND m.is_internal = FALSE
                )
            )
        )
        OR (
            public.current_user_role() = 'it_support'
            AND EXISTS (
                SELECT 1 FROM public.tickets t
                WHERE t.id = ticket_attachments.ticket_id
                  AND t.assigned_to = auth.uid()
            )
        )
        OR public.current_user_role() IN ('super_admin', 'admin')
    )
);

-- 8. Ticket Activity
DROP POLICY IF EXISTS "activity_select" ON public.ticket_activity;
CREATE POLICY "activity_select"
ON public.ticket_activity FOR SELECT
TO authenticated
USING (
    public.current_user_role() IS NOT NULL
    AND (
        EXISTS (
            SELECT 1 FROM public.tickets t
            WHERE t.id = ticket_activity.ticket_id
              AND t.requester_id = auth.uid()
        )
        OR (
            public.current_user_role() = 'it_support'
            AND EXISTS (
                SELECT 1 FROM public.tickets t
                WHERE t.id = ticket_activity.ticket_id
                  AND t.assigned_to = auth.uid()
            )
        )
        OR public.current_user_role() IN ('super_admin', 'admin')
    )
);

-- 9. Notifications
DROP POLICY IF EXISTS "notifications_own" ON public.notifications;
CREATE POLICY "notifications_own"
ON public.notifications FOR ALL
TO authenticated
USING (public.current_user_role() IS NOT NULL AND user_id = auth.uid())
WITH CHECK (public.current_user_role() IS NOT NULL AND user_id = auth.uid());

-- 10. Audit Logs
DROP POLICY IF EXISTS "audit_logs_select" ON public.audit_logs;
CREATE POLICY "audit_logs_select"
ON public.audit_logs FOR SELECT
TO authenticated
USING (public.current_user_role() IN ('super_admin', 'admin'));

-- 11. System Settings
DROP POLICY IF EXISTS "settings_read" ON public.system_settings;
CREATE POLICY "settings_read"
ON public.system_settings FOR SELECT
TO authenticated, anon
USING (is_public = TRUE OR public.current_user_role() IN ('super_admin', 'admin'));

DROP POLICY IF EXISTS "settings_admin_modify" ON public.system_settings;
DROP POLICY IF EXISTS "settings_super_admin_all" ON public.system_settings;
DROP POLICY IF EXISTS "settings_admin_update_authorized" ON public.system_settings;

CREATE POLICY "settings_super_admin_all"
ON public.system_settings FOR ALL
TO authenticated
USING (public.current_user_role() = 'super_admin')
WITH CHECK (public.current_user_role() = 'super_admin');

CREATE POLICY "settings_admin_update_authorized"
ON public.system_settings FOR UPDATE
TO authenticated
USING (
    public.current_user_role() = 'admin'
    AND setting_group IN ('tickets', 'storage')
)
WITH CHECK (
    public.current_user_role() = 'admin'
    AND setting_group IN ('tickets', 'storage')
);

COMMIT;
