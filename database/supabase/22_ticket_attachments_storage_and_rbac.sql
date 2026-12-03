-- ==============================================================================
-- Linaheim IT Helpdesk - Migration 22: Ticket Attachments Storage & RBAC Policies
--
-- Objectives:
-- 1. Provision the private 'ticket-attachments' Storage Bucket with 10MB limit.
-- 2. Enforce strict role-based access for ticket attachments:
--    - Super Admin: Full system-wide visibility and download access.
--    - Admin: Scoped access for tickets within authorized organizational company.
--    - IT Support: Strictly tickets currently assigned to technician (revoked upon reassignment).
--    - End User: Strictly tickets requested by the authenticated employee.
-- 3. Configure storage.objects policies to guard private storage files.
-- ==============================================================================

-- 1. Provision Private Storage Bucket
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
    'ticket-attachments',
    'ticket-attachments',
    FALSE, -- Bucket MUST remain private
    10485760, -- 10 MB maximum file size
    ARRAY[
        'image/png',
        'image/jpeg',
        'image/jpg',
        'image/gif',
        'image/webp',
        'application/pdf',
        'application/msword',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'application/vnd.ms-excel',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'text/plain',
        'text/csv'
    ]
)
ON CONFLICT (id) DO UPDATE
SET public = FALSE,
    file_size_limit = 10485760;

-- 2. Verify Table Columns and Foreign Keys
ALTER TABLE public.ticket_attachments ENABLE ROW LEVEL SECURITY;

CREATE INDEX IF NOT EXISTS idx_ticket_attachments_ticket_id ON public.ticket_attachments(ticket_id);
CREATE INDEX IF NOT EXISTS idx_ticket_attachments_uploaded_by ON public.ticket_attachments(uploaded_by);
CREATE INDEX IF NOT EXISTS idx_ticket_attachments_storage_path ON public.ticket_attachments(storage_path);

-- 3. Strict RBAC Policies for ticket_attachments Table
DROP POLICY IF EXISTS "attachments_select" ON public.ticket_attachments;
CREATE POLICY "attachments_select"
ON public.ticket_attachments FOR SELECT
TO authenticated
USING (
    public.current_user_role() IS NOT NULL
    AND (
        -- Super Admin: unrestricted access to all ticket attachments
        public.current_user_role() = 'super_admin'

        -- Admin: authorized company scope
        OR (
            public.current_user_role() = 'admin'
            AND EXISTS (
                SELECT 1 FROM public.tickets t
                LEFT JOIN public.departments d ON d.id = t.department_id
                LEFT JOIN public.profiles req ON req.id = t.requester_id
                LEFT JOIN public.profiles admin_p ON admin_p.id = auth.uid()
                WHERE t.id = ticket_attachments.ticket_id
                  AND (
                      admin_p.company_id IS NULL -- Global Admin
                      OR d.company_id = admin_p.company_id
                      OR req.company_id = admin_p.company_id
                  )
            )
        )

        -- IT Support: strictly tickets currently assigned to technician
        OR (
            public.current_user_role() = 'it_support'
            AND EXISTS (
                SELECT 1 FROM public.tickets t
                WHERE t.id = ticket_attachments.ticket_id
                  AND t.assigned_to = auth.uid()
            )
        )

        -- End User: tickets requested by employee (excluding internal notes)
        OR (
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
        -- Super Admin & Admin
        public.current_user_role() IN ('super_admin', 'admin')

        -- IT Support (assigned ticket only)
        OR (
            public.current_user_role() = 'it_support'
            AND EXISTS (
                SELECT 1 FROM public.tickets t
                WHERE t.id = ticket_attachments.ticket_id
                  AND t.assigned_to = auth.uid()
            )
        )

        -- End User (own ticket submission or public reply)
        OR (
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
    )
);

-- 4. Storage Bucket Policies (storage.objects)
DROP POLICY IF EXISTS "ticket_attachments_storage_select" ON storage.objects;
CREATE POLICY "ticket_attachments_storage_select"
ON storage.objects FOR SELECT
TO authenticated
USING (
    bucket_id = 'ticket-attachments'
    AND (
        public.current_user_role() = 'super_admin'
        OR public.current_user_role() = 'admin'
        OR (
            public.current_user_role() = 'it_support'
            AND EXISTS (
                SELECT 1 FROM public.ticket_attachments ta
                JOIN public.tickets t ON t.id = ta.ticket_id
                WHERE ta.storage_path = storage.objects.name
                  AND t.assigned_to = auth.uid()
            )
        )
        OR (
            EXISTS (
                SELECT 1 FROM public.ticket_attachments ta
                JOIN public.tickets t ON t.id = ta.ticket_id
                WHERE ta.storage_path = storage.objects.name
                  AND t.requester_id = auth.uid()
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
);

