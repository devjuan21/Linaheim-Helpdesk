-- =============================================================================
-- Migration 32: Ticket Attachments Delete RLS & Storage Object Delete Policy
--
-- Reuses the existing private 'ticket-attachments' Storage bucket and
-- public.ticket_attachments table without creating duplicate buckets or tables.
-- Adds DELETE policies for authorized uploaders, Admins, and Super Admins.
-- =============================================================================

BEGIN;

DROP POLICY IF EXISTS "attachments_delete" ON public.ticket_attachments;
CREATE POLICY "attachments_delete"
ON public.ticket_attachments FOR DELETE
TO authenticated
USING (
    public.current_user_role() IN ('super_admin', 'admin')
    OR (
        uploaded_by = auth.uid()
        AND EXISTS (
            SELECT 1 FROM public.tickets t
            WHERE t.id = ticket_attachments.ticket_id
              AND (
                  t.requester_id = auth.uid()
                  OR (public.current_user_role() = 'it_support' AND t.assigned_to = auth.uid())
              )
        )
    )
);

DROP POLICY IF EXISTS "ticket_attachments_storage_delete" ON storage.objects;
CREATE POLICY "ticket_attachments_storage_delete"
ON storage.objects FOR DELETE
TO authenticated
USING (
    bucket_id = 'ticket-attachments'
    AND (
        public.current_user_role() IN ('super_admin', 'admin')
        OR EXISTS (
            SELECT 1
            FROM public.ticket_attachments ta
            JOIN public.tickets t ON t.id = ta.ticket_id
            WHERE ta.storage_path = storage.objects.name
              AND ta.uploaded_by = auth.uid()
              AND (
                  t.requester_id = auth.uid()
                  OR (public.current_user_role() = 'it_support' AND t.assigned_to = auth.uid())
              )
        )
    )
);

COMMIT;
