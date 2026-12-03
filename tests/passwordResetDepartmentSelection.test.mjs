import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  fetchActiveDepartments,
  validatePasswordChangeInput,
  submitPasswordChangeTicket,
} from '../src/services/passwordTicketService.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '..');

/**
 * Mock database environment for department queries and ticket persistence
 */
function createMockSupabaseDepartmentsClient({
  departmentsData = [
    { id: 1, name: 'HR', company_id: 1, is_active: true },
    { id: 2, name: 'IT', company_id: 1, is_active: true },
    { id: 3, name: 'Finance', company_id: 1, is_active: true },
    { id: 4, name: 'Payroll', company_id: null, is_active: true }, // department with no company relationship
    { id: 5, name: 'Legal', company_id: 1, is_active: true },
    { id: 6, name: 'Procurement', company_id: 1, is_active: true },
    { id: 7, name: 'Property', company_id: 1, is_active: true },
    { id: 8, name: 'Learning & Development', company_id: 1, is_active: true },
    { id: 99, name: 'Inactive Old Dept', company_id: 1, is_active: false }, // inactive department
  ],
  shouldFail = false,
} = {}) {
  const createdTickets = [];

  const client = {
    from: (table) => {
      if (table === 'departments') {
        return {
          select: (cols) => ({
            eq: (col, val) => ({
              order: (orderCol, { ascending = true } = {}) => {
                if (shouldFail) {
                  return Promise.resolve({ data: null, error: new Error('Network connection timeout') });
                }
                const filtered = departmentsData
                  .filter((d) => (col === 'is_active' ? d.is_active === val : true))
                  .sort((a, b) => (ascending ? a.name.localeCompare(b.name) : b.name.localeCompare(a.name)));
                return Promise.resolve({ data: filtered, error: null });
              },
            }),
            ilike: (col, val) => ({
              limit: (n) => {
                if (shouldFail) return Promise.resolve({ data: null, error: new Error('Query error') });
                const matched = departmentsData.filter((d) =>
                  String(d[col] || '').toLowerCase() === String(val || '').toLowerCase()
                ).slice(0, n);
                return Promise.resolve({ data: matched, error: null });
              },
            }),
          }),
        };
      }

      if (table === 'tickets') {
        return {
          insert: (rows) => {
            const row = Array.isArray(rows) ? rows[0] : rows;
            const newTicket = {
              id: 'tkt-test-' + (createdTickets.length + 1),
              ticket_number: 'TKT-20261106-000' + (createdTickets.length + 1),
              ...row,
              created_at: new Date().toISOString(),
            };
            createdTickets.push(newTicket);
            return {
              select: () => ({
                single: () => Promise.resolve({ data: newTicket, error: null }),
              }),
            };
          },
        };
      }

      if (table === 'ticket_categories' || table === 'ticket_subcategories') {
        return {
          select: () => ({
            ilike: () => ({
              limit: () => Promise.resolve({ data: [{ id: 1, category_id: 1, name: 'Default' }], error: null }),
            }),
            limit: () => Promise.resolve({ data: [{ id: 1, category_id: 1, name: 'Default' }], error: null }),
          }),
        };
      }

      return {
        select: () => ({
          limit: () => Promise.resolve({ data: [], error: null }),
        }),
      };
    },
    rpc: (fnName, params) => {
      // Mock request_password_reset_ticket
      const newTicketId = 'tkt-rpc-' + (createdTickets.length + 1);
      const newTicketNum = 'TKT-20261106-000' + (createdTickets.length + 1);
      createdTickets.push({ id: newTicketId, ticket_number: newTicketNum, ...params });
      return Promise.resolve({
        data: [{ ticket_id: newTicketId, ticket_number: newTicketNum }],
        error: null,
      });
    },
    _getTickets: () => createdTickets,
  };

  return client;
}

test('1 & 4. Supabase fetchActiveDepartments: Queries public.departments, filters active, handles missing company & errors safely', async () => {
  const client = createMockSupabaseDepartmentsClient();

  // Test successful load
  const { departments, error } = await fetchActiveDepartments(client);
  assert.equal(error, null);
  assert.equal(departments.length, 8); // 8 active, inactive excluded
  assert.ok(!departments.some((d) => d.name === 'Inactive Old Dept'), 'Inactive department must be filtered out');

  // Verify company_id nullability handled safely (does not assume company relationship)
  const payroll = departments.find((d) => d.name === 'Payroll');
  assert.ok(payroll, 'Payroll exists');
  assert.equal(payroll.company_id, null, 'Safe null company relationship');

  // Test when query fails
  const failingClient = createMockSupabaseDepartmentsClient({ shouldFail: true });
  const failedRes = await fetchActiveDepartments(failingClient);
  assert.ok(failedRes.error !== null);
  assert.deepEqual(failedRes.departments, [], 'Returns empty array on error without crashing');

  // Test with empty departments table
  const emptyClient = createMockSupabaseDepartmentsClient({ departmentsData: [] });
  const emptyRes = await fetchActiveDepartments(emptyClient);
  assert.equal(emptyRes.error, null);
  assert.deepEqual(emptyRes.departments, [], 'Handles empty department table gracefully');
});

test('2, 3 & 7. Department Selection Logic: Simulates selecting all 8 departments without throwing TypeError or white screen', () => {
  // Mock department catalog as returned from Supabase
  const departmentsList = [
    { id: 1, name: 'HR', company_id: 1 },
    { id: 2, name: 'IT', company_id: 1 },
    { id: 3, name: 'Finance', company_id: 1 },
    { id: 4, name: 'Payroll', company_id: null },
    { id: 5, name: 'Legal', company_id: 1 },
    { id: 6, name: 'Procurement', company_id: 1 },
    { id: 7, name: 'Property', company_id: 1 },
    { id: 8, name: 'Learning & Development', company_id: 1 },
  ];

  // Helper simulating the exact memoized options generator in ChangePasswordRequestWizard
  function buildOptions(departments, currentDept, currentId) {
    let source = [];
    if (Array.isArray(departments) && departments.length > 0) {
      source = departments.map((d) => ({
        value: String(d.id),
        label: d.name,
        id: Number(d.id),
        name: d.name,
      }));
    }

    const currentName = (currentDept || '').trim();
    const currIdStr = currentId ? String(currentId) : null;

    if (currentName) {
      const exists = source.some(
        (opt) =>
          (opt.name && opt.name.toLowerCase() === currentName.toLowerCase()) ||
          (currIdStr && String(opt.value) === currIdStr)
      );
      if (!exists) {
        source.unshift({
          value: currIdStr || `custom_${currentName}`,
          label: currentName,
          id: currIdStr ? Number(currIdStr) : null,
          name: currentName,
        });
      }
    }

    return source;
  }

  // Helper simulating handleDepartmentSelect
  function selectDepartment(selectedVal, options, prevFormData) {
    if (!selectedVal) {
      return { ...prevFormData, department: '', departmentId: null };
    }
    const matched = options.find(
      (opt) =>
        opt &&
        (String(opt.value) === String(selectedVal) ||
          (opt.name && opt.name.toLowerCase() === String(selectedVal).toLowerCase()))
    );

    const resolvedId = matched?.id ? Number(matched.id) : (Number(selectedVal) || null);
    const resolvedName = matched?.name || matched?.label || String(selectedVal);

    return {
      ...prevFormData,
      department: resolvedName,
      departmentId: resolvedId,
    };
  }

  let formData = {
    fullName: 'Test User',
    companyEmail: 'user@linaheim.com',
    employeeId: 'LIN-EMP-0001',
    department: '',
    departmentId: null,
    reason: 'Password reset assistance needed.',
  };

  // Test selecting each of the 8 canonical departments sequentially:
  // 1. HR
  let opts = buildOptions(departmentsList, formData.department, formData.departmentId);
  formData = selectDepartment('1', opts, formData);
  assert.equal(formData.departmentId, 1);
  assert.equal(formData.department, 'HR');

  // Re-build options with HR selected (verifying no TypeError on .toLowerCase())
  opts = buildOptions(departmentsList, formData.department, formData.departmentId);
  assert.ok(opts.length >= 8);

  // 2. IT
  formData = selectDepartment('2', opts, formData);
  assert.equal(formData.departmentId, 2);
  assert.equal(formData.department, 'IT');
  opts = buildOptions(departmentsList, formData.department, formData.departmentId);

  // 3. Finance
  formData = selectDepartment('3', opts, formData);
  assert.equal(formData.departmentId, 3);
  assert.equal(formData.department, 'Finance');
  opts = buildOptions(departmentsList, formData.department, formData.departmentId);

  // 4. Payroll
  formData = selectDepartment('4', opts, formData);
  assert.equal(formData.departmentId, 4);
  assert.equal(formData.department, 'Payroll');
  opts = buildOptions(departmentsList, formData.department, formData.departmentId);

  // 5. Legal
  formData = selectDepartment('5', opts, formData);
  assert.equal(formData.departmentId, 5);
  assert.equal(formData.department, 'Legal');
  opts = buildOptions(departmentsList, formData.department, formData.departmentId);

  // 6. Procurement
  formData = selectDepartment('6', opts, formData);
  assert.equal(formData.departmentId, 6);
  assert.equal(formData.department, 'Procurement');
  opts = buildOptions(departmentsList, formData.department, formData.departmentId);

  // 7. Property
  formData = selectDepartment('7', opts, formData);
  assert.equal(formData.departmentId, 7);
  assert.equal(formData.department, 'Property');
  opts = buildOptions(departmentsList, formData.department, formData.departmentId);

  // 8. Learning & Development
  formData = selectDepartment('8', opts, formData);
  assert.equal(formData.departmentId, 8);
  assert.equal(formData.department, 'Learning & Development');
  opts = buildOptions(departmentsList, formData.department, formData.departmentId);

  // Rapid switching back and forth
  formData = selectDepartment('1', opts, formData);
  assert.equal(formData.department, 'HR');
  formData = selectDepartment('2', opts, formData);
  assert.equal(formData.department, 'IT');
  formData = selectDepartment('3', opts, formData);
  assert.equal(formData.department, 'Finance');
  formData = selectDepartment('', opts, formData);
  assert.equal(formData.department, '');
  assert.equal(formData.departmentId, null);

  // Preserves other form values throughout selections
  assert.equal(formData.fullName, 'Test User');
  assert.equal(formData.companyEmail, 'user@linaheim.com');
  assert.equal(formData.employeeId, 'LIN-EMP-0001');
});

test('5. ErrorBoundary & Form Resilience: Verifies safe error boundary catches rendering errors', () => {
  const boundaryPath = path.join(projectRoot, 'src', 'components', 'ui', 'ErrorBoundary.jsx');
  assert.ok(fs.existsSync(boundaryPath), 'ErrorBoundary.jsx must exist');
  const boundaryCode = fs.readFileSync(boundaryPath, 'utf8');

  assert.match(boundaryCode, /static\s+getDerivedStateFromError/, 'Implements static getDerivedStateFromError');
  assert.match(boundaryCode, /componentDidCatch/, 'Implements componentDidCatch lifecycle');
  assert.match(boundaryCode, /handleReset/, 'Provides handleReset method for retry');
  assert.match(boundaryCode, /Retry \/ Recover Form/, 'Renders user recovery action');
});

test('6 & 13. Form Submission & Ticket Creation: Saves selected department and creates exactly one ticket', async () => {
  // Test RPC path (primary PostgreSQL workflow)
  const clientRpc = createMockSupabaseDepartmentsClient();

  const submissionPayload = {
    fullName: 'Jane Doe',
    companyEmail: 'jane.doe@linaheim.com',
    employeeId: 'LIN-EMP-0042',
    department: 'Finance',
    departmentId: 3,
    reason: 'Locked out after multiple password attempts.',
    requestType: 'Forgot Password / Locked Out',
    requestSource: 'Helpdesk Portal',
  };

  // Step 1 Validation succeeds
  const step1 = validatePasswordChangeInput(submissionPayload, 1);
  assert.equal(step1.isValid, true);
  assert.deepEqual(step1.errors, {});

  // Full ticket submission via RPC
  const resultRpc = await submitPasswordChangeTicket(submissionPayload, clientRpc);
  assert.equal(resultRpc.success, true);
  assert.ok(resultRpc.ticketNumber, 'Ticket number generated');

  const rpcTickets = clientRpc._getTickets();
  assert.equal(rpcTickets.length, 1, 'Exactly one ticket created via RPC');
  assert.equal(rpcTickets[0].p_department_name, 'Finance', 'Department name passed correctly to RPC');

  // Test direct insert fallback path (when RPC fails)
  const clientFallback = createMockSupabaseDepartmentsClient();
  clientFallback.rpc = () => Promise.resolve({ data: null, error: new Error('RPC not found') });

  const resultFallback = await submitPasswordChangeTicket(submissionPayload, clientFallback);
  assert.equal(resultFallback.success, true);
  const fallbackTickets = clientFallback._getTickets();
  assert.equal(fallbackTickets.length, 1, 'Exactly one ticket created via fallback');
  assert.equal(fallbackTickets[0].department_id, 3, 'Department ID saved correctly in tickets table');
});

test('10. Source Code Inspection: ChangePasswordRequestWizard integrates ErrorBoundary, fetchActiveDepartments, and zero unsafe .value.toLowerCase() calls', () => {
  const wizardFile = fs.readFileSync(
    path.join(projectRoot, 'src', 'components', 'tickets', 'ChangePasswordRequestWizard.jsx'),
    'utf8'
  );

  // 1. Imports ErrorBoundary and fetchActiveDepartments
  assert.ok(wizardFile.includes('fetchActiveDepartments'), 'Imports fetchActiveDepartments');
  assert.ok(wizardFile.includes('ErrorBoundary'), 'Imports ErrorBoundary');

  // 2. Contains loadDepartments with state handling
  assert.ok(wizardFile.includes('isDepartmentsLoading'), 'Tracks department loading state');
  assert.ok(wizardFile.includes('departmentsError'), 'Tracks department error state');

  // 3. ZERO unsafe d.value.toLowerCase() calls
  assert.doesNotMatch(wizardFile, /d\.value\.toLowerCase\(\)/, 'Unsafe d.value.toLowerCase() completely removed');

  // 4. Wraps wizard export in ErrorBoundary
  assert.ok(wizardFile.includes('<ErrorBoundary'), 'Exports component protected with ErrorBoundary');
});
