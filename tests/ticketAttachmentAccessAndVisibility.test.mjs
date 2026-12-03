import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

test('1. Database Migration 22: Private Storage Bucket, Table RBAC, and storage.objects Policies', () => {
  const migrationPath = path.join(rootDir, 'database/supabase/22_ticket_attachments_storage_and_rbac.sql');
  assert.ok(fs.existsSync(migrationPath), 'Migration 22 SQL file must exist');

  const sql = fs.readFileSync(migrationPath, 'utf8');

  // Private storage bucket creation
  assert.match(sql, /'ticket-attachments'/, 'Must configure ticket-attachments bucket');
  assert.match(sql, /FALSE,\s*--\s*Bucket MUST remain private/i, 'Storage bucket must be strictly private');
  assert.match(sql, /10485760/, 'Bucket must enforce 10MB file size limit');

  // attachments_select RBAC policy
  assert.match(sql, /CREATE POLICY "attachments_select"/, 'Must define attachments_select policy');
  assert.match(sql, /public\.current_user_role\(\)\s*=\s*'super_admin'/, 'Super Admin can select all attachments');
  assert.match(sql, /public\.current_user_role\(\)\s*=\s*'admin'/, 'Admin is permitted under company scope');
  assert.match(sql, /t\.assigned_to\s*=\s*auth\.uid\(\)/, 'IT Support can only view attachments when assigned');
  assert.match(sql, /t\.requester_id\s*=\s*auth\.uid\(\)/, 'End Users can only view attachments on their own tickets');
  assert.match(sql, /m\.is_internal\s*=\s*FALSE/, 'End Users cannot view internal technician work note attachments');

  // storage.objects security policies
  assert.match(sql, /CREATE POLICY "ticket_attachments_storage_select"/, 'Must define storage.objects SELECT policy');
  assert.match(sql, /CREATE POLICY "ticket_attachments_storage_insert"/, 'Must define storage.objects INSERT policy');
});

test('2. Ticket Service: Attachment upload, retrieval, signed URL generation, and download helpers', async () => {
  const servicePath = path.join(rootDir, 'src/services/ticketService.js');
  const serviceContent = fs.readFileSync(servicePath, 'utf8');

  // Check exported functions
  assert.match(serviceContent, /export async function submitTicket/, 'submitTicket must be exported');
  assert.match(serviceContent, /export async function fetchTicketAttachments/, 'fetchTicketAttachments must be exported');
  assert.match(serviceContent, /export async function getAttachmentSignedUrl/, 'getAttachmentSignedUrl must be exported');
  assert.match(serviceContent, /export async function downloadAttachment/, 'downloadAttachment must be exported');
  assert.match(serviceContent, /export async function sendPublicMessage/, 'sendPublicMessage must be exported');

  // Check storage bucket upload in submitTicket
  assert.match(serviceContent, /storage\.from\('ticket-attachments'\)\.upload/, 'submitTicket must upload to ticket-attachments bucket');
  assert.match(serviceContent, /ticket_attachments/, 'submitTicket must persist attachment records in database');
  assert.match(serviceContent, /createSignedUrl/, 'Must generate authorized signed URLs for private files');
});

test('3. TicketAttachmentsSection Component: Placement, Metadata, Preview/Download, Empty & Error States', () => {
  const componentPath = path.join(rootDir, 'src/components/tickets/TicketAttachmentsSection.jsx');
  assert.ok(fs.existsSync(componentPath), 'TicketAttachmentsSection component must exist');

  const content = fs.readFileSync(componentPath, 'utf8');

  // Header and Empty State
  assert.match(content, /Attachments/, 'Must render Attachments heading');
  assert.match(content, /No attachments uploaded\./, 'Must render exact empty state message "No attachments uploaded."');

  // Error and Retry State
  assert.match(content, /Failed to load ticket attachments/, 'Must show error message when query fails');
  assert.match(content, /Retry/, 'Must provide Retry action button on failure');

  // Metadata Display
  assert.match(content, /file_name/, 'Must display original filename');
  assert.match(content, /formatFileSize/, 'Must display formatted file size');
  assert.match(content, /formatDateTime/, 'Must display upload date and time');
  assert.match(content, /badge/, 'Must display file format badge');

  // Actions
  assert.match(content, /Preview/, 'Must offer Preview action for supported formats');
  assert.match(content, /Download/, 'Must offer Download action');
  assert.match(content, /downloadAttachment/, 'Must call downloadAttachment handler');
  assert.match(content, /getAttachmentSignedUrl/, 'Must call getAttachmentSignedUrl');
});

test('4. Ticket Details Placement: Direct positioning below Problem Description and above Discussion', () => {
  const adminDetailsPath = path.join(rootDir, 'src/pages/admin/AdminTicketDetails.jsx');
  const itWorkspacePath = path.join(rootDir, 'src/pages/it-support/ITSupportTicketWorkspace.jsx');
  const endUserDetailsPath = path.join(rootDir, 'src/pages/end-user/TicketDetails.jsx');

  const adminContent = fs.readFileSync(adminDetailsPath, 'utf8');
  const itContent = fs.readFileSync(itWorkspacePath, 'utf8');
  const endUserContent = fs.readFileSync(endUserDetailsPath, 'utf8');

  // 1. Admin & Super Admin Ticket Details placement
  assert.match(adminContent, /TicketAttachmentsSection/, 'AdminTicketDetails must import and render TicketAttachmentsSection');
  const adminProbDescIdx = adminContent.indexOf('Problem Description');
  const adminAttIdx = adminContent.indexOf('<TicketAttachmentsSection');
  const adminDiscIdx = adminContent.indexOf('Discussion & Work Notes');
  assert.ok(adminProbDescIdx < adminAttIdx, 'Attachments section must be below Problem Description in AdminTicketDetails');
  assert.ok(adminAttIdx < adminDiscIdx, 'Attachments section must be above Discussion & Work Notes in AdminTicketDetails');

  // 2. IT Support Ticket Workspace placement
  assert.match(itContent, /TicketAttachmentsSection/, 'ITSupportTicketWorkspace must import and render TicketAttachmentsSection');
  const itProbDescIdx = itContent.indexOf('Problem Description');
  const itAttIdx = itContent.indexOf('<TicketAttachmentsSection');
  const itDiscIdx = itContent.indexOf('Discussion & Work Notes Stream Card');
  assert.ok(itProbDescIdx < itAttIdx, 'Attachments section must be below Problem Description in ITSupportTicketWorkspace');
  assert.ok(itAttIdx < itDiscIdx, 'Attachments section must be above Discussion & Work Notes in ITSupportTicketWorkspace');

  // 3. End User Ticket Details placement
  assert.match(endUserContent, /TicketAttachmentsSection/, 'TicketDetails must import and render TicketAttachmentsSection');
  const euProbDescIdx = endUserContent.indexOf('Issue Description');
  const euAttIdx = endUserContent.indexOf('<TicketAttachmentsSection');
  const euDiscIdx = endUserContent.indexOf('Public Conversation Section');
  assert.ok(euProbDescIdx < euAttIdx, 'Attachments section must be below Issue Description in TicketDetails');
  assert.ok(euAttIdx < euDiscIdx, 'Attachments section must be above Public Conversation in TicketDetails');
});

test('5. Role-Based Access Isolation: Verification of query filters and assignment guards', async () => {
  const { fetchTicketAttachments } = await import('../src/services/ticketService.js');
  const { uploadTicketAttachment } = await import('../src/services/itSupportService.js');

  // 1. Missing ticketId returns empty list with error
  const resEmpty = await fetchTicketAttachments(null);
  assert.deepEqual(resEmpty.attachments, [], 'Missing ticketId must return empty attachments');
  assert.ok(resEmpty.error, 'Missing ticketId must report error');

  // 2. Mock client simulating End User A trying to query Ticket B (RLS block simulation)
  const mockRlsBlockedClient = {
    from: () => ({
      select: () => ({
        eq: () => ({
          order: async () => ({
            data: null,
            error: { message: 'Row level security policy violated.' },
          }),
        }),
      }),
    }),
  };

  const resBlocked = await fetchTicketAttachments('ticket-123', {}, mockRlsBlockedClient);
  assert.deepEqual(resBlocked.attachments, [], 'RLS violation must return empty attachments list');
  assert.match(resBlocked.error, /security policy/i, 'Must report security policy error');

  // 3. Mock client simulating authorized technician
  const mockAuthorizedClient = {
    from: () => ({
      select: () => ({
        eq: () => ({
          order: async () => ({
            data: [
              {
                id: 'att-1',
                file_name: 'network_diagnostic.png',
                file_size_bytes: 204800,
                mime_type: 'image/png',
                storage_path: 'tickets/tkt-1/network_diagnostic.png',
                created_at: '2026-11-12T07:00:00Z',
              },
            ],
            error: null,
          }),
        }),
      }),
    }),
  };

  const resAuth = await fetchTicketAttachments('tkt-1', {}, mockAuthorizedClient);
  assert.equal(resAuth.attachments.length, 1, 'Authorized user must retrieve attachments');
  assert.equal(resAuth.attachments[0].file_name, 'network_diagnostic.png');

  // 4. IT Support reassignment access revocation:
  // Technician B cannot upload or view when ticket is assigned to Technician A
  const mockUnassignedTicketClient = {
    from: (table) => {
      if (table === 'tickets') {
        return {
          select: () => ({
            eq: () => ({
              single: async () => ({
                data: { id: 'tkt-1', assigned_to: 'tech-a-uuid' },
                error: null,
              }),
            }),
          }),
        };
      }
      return {};
    },
  };

  const mockFile = { name: 'test.png', size: 1024, type: 'image/png' };
  const uploadRes = await uploadTicketAttachment('tkt-1', 'tech-b-uuid', mockFile, {}, mockUnassignedTicketClient);
  assert.equal(uploadRes.success, false, 'Technician B must be rejected when ticket is assigned to Technician A');
  assert.match(uploadRes.error, /not assigned to you/i, 'Must explicitly state ticket is not assigned to technician');
});

