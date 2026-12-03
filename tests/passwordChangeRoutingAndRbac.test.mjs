/**
 * Linaheim IT Helpdesk — Password Change Request Routing & RBAC Tests
 *
 * Verifies:
 * 1. isPasswordChangeRequest classifies password requests vs. normal IT tickets.
 * 2. IT Support queues (fetchTechnicianMetrics, fetchTechnicianTickets) exclude password requests.
 * 3. IT Support workspace & mutations (fetchTechnicianTicketWorkspace, updateAssignedTicketStatus, submitTicketResolution) reject password requests.
 * 4. Admin assignment service & UI (adminService.assignTicket, AdminTicketDetails, AdminTicketManagement) block IT Support assignment for password requests.
 * 5. authCore.adminProcessPasswordResetTicketWithClient requires verified Supabase Auth update before legacy RPC fallback.
 * 6. Migration 30 SQL defines trigger & RESTRICTIVE RLS policies excluding it_support from password requests.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { isPasswordChangeRequest } from '../src/services/passwordTicketService.js';
import {
  fetchTechnicianMetrics,
  fetchTechnicianTickets,
  fetchTechnicianTicketWorkspace,
  updateAssignedTicketStatus,
  submitTicketResolution,
} from '../src/services/itSupportService.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

function createMockClient(tickets = []) {
  const db = {
    tickets: tickets.map((t) => ({ ...t })),
    ticket_messages: [],
    ticket_activity: [],
    ticket_attachments: [],
    notifications: [],
  };

  function makeBuilder(tableName) {
    const state = {
      filters: [],
      singleRow: false,
      action: 'select',
      payload: null,
    };

    const builder = {
      select() {
        return builder;
      },
      eq(col, val) {
        state.filters.push((row) => row[col] === val);
        return builder;
      },
      order() {
        return builder;
      },
      single() {
        state.singleRow = true;
        return builder;
      },
      update(payload) {
        state.action = 'update';
        state.payload = payload;
        return builder;
      },
      insert(payload) {
        state.action = 'insert';
        state.payload = Array.isArray(payload) ? payload : [payload];
        return builder;
      },
      then(resolve) {
        const rows = db[tableName] || [];
        const matched = rows.filter((r) => state.filters.every((fn) => fn(r)));

        if (state.action === 'update') {
          matched.forEach((r) => Object.assign(r, state.payload));
          return resolve({ data: matched.map((r) => ({ ...r })), error: null });
        }

        if (state.action === 'insert') {
          db[tableName].push(...state.payload.map((p) => ({ ...p })));
          return resolve({ data: state.payload, error: null });
        }

        if (state.singleRow) {
          return resolve({
            data: matched[0] ? { ...matched[0] } : null,
            error: matched[0] ? null : { message: 'Not found' },
          });
        }

        return resolve({ data: matched.map((r) => ({ ...r })), error: null });
      },
    };

    return builder;
  }

  return {
    db,
    from(tableName) {
      return makeBuilder(tableName);
    },
  };
}

test('1. isPasswordChangeRequest distinguishes password requests from normal IT tickets', () => {
  assert.equal(
    isPasswordChangeRequest({
      subject: 'Password Change Request',
      ticket_categories: { name: 'Account/Access' },
      ticket_subcategories: { name: 'Password or Login Issue' },
      request_source: 'Forgot Password Page',
    }),
    true
  );

  assert.equal(
    isPasswordChangeRequest({
      subject: 'Unable to sign in',
      description: 'Employee forgot password and needs temporary credentials',
      ticket_categories: { name: 'Account/Access' },
    }),
    true
  );

  assert.equal(
    isPasswordChangeRequest({
      subject: 'Monitor flickering on HDMI',
      description: 'Screen goes black intermittently',
      ticket_categories: { name: 'Hardware' },
      ticket_subcategories: { name: 'Monitor Display or Screen Flickering' },
      request_source: 'End User Portal',
    }),
    false
  );
});

test('2. IT Support queues exclude password change requests even if assigned_to matches', async () => {
  const client = createMockClient([
    {
      id: 't-pwd-1',
      ticket_number: 'TKT-000201',
      subject: 'Password Change Request',
      description: 'Need password reset',
      request_source: 'Forgot Password Page',
      ticket_categories: { id: 'cat-acc', name: 'Account/Access' },
      ticket_subcategories: { id: 'sub-pwd', name: 'Password or Login Issue' },
      status: 'New',
      priority: 'Medium',
      assigned_to: 'tech-1',
      requester_id: 'emp-1',
    },
    {
      id: 't-hw-1',
      ticket_number: 'TKT-000202',
      subject: 'Printer offline',
      description: 'Cannot print from 3rd floor',
      request_source: 'End User Portal',
      ticket_categories: { id: 'cat-prt', name: 'Printer' },
      ticket_subcategories: { id: 'sub-prt', name: 'Printer Offline' },
      status: 'New',
      priority: 'High',
      assigned_to: 'tech-1',
      requester_id: 'emp-2',
    },
  ]);

  const metrics = await fetchTechnicianMetrics('tech-1', client);
  assert.equal(metrics.assigned, 1);
  assert.equal(metrics.newAssignments, 1);

  const { tickets } = await fetchTechnicianTickets('tech-1', { status: 'All' }, client);
  assert.deepEqual(
    tickets.map((t) => t.id),
    ['t-hw-1'],
    'Password change request must never appear in IT Support queues'
  );
});

test('3. IT Support workspace and mutations reject password change requests', async () => {
  const client = createMockClient([
    {
      id: 't-pwd-2',
      ticket_number: 'TKT-000203',
      subject: 'Password Change Request',
      description: 'Forgot password',
      request_source: 'Forgot Password Page',
      ticket_categories: { id: 'cat-acc', name: 'Account/Access' },
      ticket_subcategories: { id: 'sub-pwd', name: 'Password or Login Issue' },
      status: 'New',
      priority: 'Medium',
      assigned_to: 'tech-1',
      requester_id: 'emp-1',
    },
  ]);

  const ws = await fetchTechnicianTicketWorkspace('t-pwd-2', 'tech-1', client);
  assert.equal(ws.isAuthorized, false);
  assert.match(ws.error, /Super Admin and Admin only/i);

  const statusRes = await updateAssignedTicketStatus('t-pwd-2', 'tech-1', 'In Progress', '', client);
  assert.equal(statusRes.success, false);
  assert.match(statusRes.error, /password change requests/i);

  const resolveRes = await submitTicketResolution(
    't-pwd-2',
    'tech-1',
    { resolutionSummary: 'Attempted reset' },
    client
  );
  assert.equal(resolveRes.success, false);
  assert.match(resolveRes.error, /password change requests/i);
});

test('4. Admin assignment service & UI prevent assigning password requests to IT Support', () => {
  const adminServiceSrc = fs.readFileSync(
    path.join(ROOT, 'src', 'services', 'admin', 'adminService.js'),
    'utf8'
  );
  assert.ok(
    adminServiceSrc.includes('isPasswordChangeRequest(ticketRecord)'),
    'adminService.assignTicket must reject password change requests'
  );

  const detailsSrc = fs.readFileSync(
    path.join(ROOT, 'src', 'pages', 'admin', 'AdminTicketDetails.jsx'),
    'utf8'
  );
  assert.ok(
    detailsSrc.includes('isPasswordRequest ? ('),
    'AdminTicketDetails must hide IT Support assignment dropdown for password requests'
  );

  const mgmtSrc = fs.readFileSync(
    path.join(ROOT, 'src', 'pages', 'admin', 'AdminTicketManagement.jsx'),
    'utf8'
  );
  assert.ok(
    mgmtSrc.includes('isPasswordChangeRequest(t) ? ('),
    'AdminTicketManagement must disable Assign action for password requests'
  );
});

test('5. authCore only falls back to legacy 4-param RPC when Edge Function confirmed auth update', () => {
  const authCoreSrc = fs.readFileSync(path.join(ROOT, 'src', 'services', 'authCore.js'), 'utf8');
  assert.ok(
    authCoreSrc.includes('authAdminUpdated &&\n    error &&\n    rpcPayload.p_temporary_password'),
    'Legacy RPC fallback must require authAdminUpdated === true'
  );
});

test('6. Migration 30 enforces password request routing via trigger and RESTRICTIVE RLS', () => {
  const sqlSrc = fs.readFileSync(
    path.join(ROOT, 'database', 'supabase', '30_password_change_routing_and_rbac.sql'),
    'utf8'
  );
  assert.ok(sqlSrc.includes('CREATE OR REPLACE FUNCTION public.is_password_change_request'));
  assert.ok(sqlSrc.includes('CREATE TRIGGER trg_enforce_password_request_routing'));
  assert.ok(sqlSrc.includes('AS RESTRICTIVE'));
  assert.ok(sqlSrc.includes('tickets_block_it_support_password_requests_select'));
  assert.ok(sqlSrc.includes('tickets_block_it_support_password_requests_update'));
});
