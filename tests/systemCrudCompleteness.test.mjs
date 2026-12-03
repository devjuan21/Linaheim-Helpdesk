import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  fetchCategoriesWithSubcategories,
  createTicketCategory,
  updateTicketCategory,
  setTicketCategoryActiveStatus,
  deleteTicketCategory,
  createTicketSubcategory,
  updateTicketSubcategory,
  setTicketSubcategoryActiveStatus,
  deleteTicketSubcategory,
  updateCompanyEntity,
  deleteCompanyEntity,
  updateDepartmentEntity,
  deleteDepartmentEntity,
} from '../src/services/admin/adminService.js';

const rootDir = path.resolve('.');

function createMockDb(initialState = {}) {
  const db = {
    ticket_categories: [...(initialState.ticket_categories || [])],
    ticket_subcategories: [...(initialState.ticket_subcategories || [])],
    tickets: [...(initialState.tickets || [])],
    knowledge_base_articles: [...(initialState.knowledge_base_articles || [])],
    companies: [...(initialState.companies || [])],
    departments: [...(initialState.departments || [])],
    profiles: [...(initialState.profiles || [])],
  };
  let nextId = 100;

  return {
    db,
    from(table) {
      let filters = [];
      let inFilters = [];
      let orderCol = null;
      let wantCount = false;
      let headOnly = false;
      let op = 'select';
      let payload = null;
      let singleRow = false;

      const applyFilters = (rows) =>
        rows.filter((row) => {
          for (const [col, val] of filters) {
            if (row[col] !== val) return false;
          }
          for (const [col, vals] of inFilters) {
            if (!vals.includes(row[col])) return false;
          }
          return true;
        });

      const execute = async () => {
        if (op === 'insert') {
          const newRow = { id: ++nextId, ...payload };
          db[table].push(newRow);
          return { data: singleRow ? newRow : [newRow], error: null };
        }
        if (op === 'update') {
          const matched = applyFilters(db[table]);
          matched.forEach((row) => Object.assign(row, payload));
          return { data: singleRow ? matched[0] || null : matched, error: null };
        }
        if (op === 'delete') {
          const toDelete = new Set(applyFilters(db[table]));
          db[table] = db[table].filter((r) => !toDelete.has(r));
          if (table === 'ticket_categories') {
            const deletedIds = new Set([...toDelete].map((c) => c.id));
            db.ticket_subcategories = db.ticket_subcategories.filter(
              (s) => !deletedIds.has(s.category_id)
            );
          }
          return { data: null, error: null };
        }

        let rows = applyFilters(db[table]);
        if (table === 'ticket_categories') {
          rows = rows.map((c) => ({
            ...c,
            ticket_subcategories: db.ticket_subcategories.filter((s) => s.category_id === c.id),
          }));
        }
        if (orderCol) {
          rows = [...rows].sort((a, b) => (a[orderCol] ?? 0) - (b[orderCol] ?? 0));
        }
        if (wantCount && headOnly) {
          return { count: rows.length, data: null, error: null };
        }
        return { data: rows, count: wantCount ? rows.length : undefined, error: null };
      };

      const chain = {
        select(_cols, opts = {}) {
          if (opts.count) wantCount = true;
          if (opts.head) headOnly = true;
          return chain;
        },
        insert(data) {
          op = 'insert';
          payload = data;
          return chain;
        },
        update(data) {
          op = 'update';
          payload = data;
          return chain;
        },
        delete() {
          op = 'delete';
          return chain;
        },
        eq(col, val) {
          filters.push([col, val]);
          return chain;
        },
        in(col, vals) {
          inFilters.push([col, vals]);
          return chain;
        },
        order(col) {
          orderCol = col;
          return chain;
        },
        single() {
          singleRow = true;
          return execute();
        },
        then(resolve, reject) {
          return execute().then(resolve, reject);
        },
      };
      return chain;
    },
  };
}

test('1. Category CRUD: create, update, archive, activeOnly filter, and safe delete', async () => {
  const client = createMockDb({
    ticket_categories: [
      { id: 1, name: 'Hardware', description: 'Devices', is_active: true, display_order: 1 },
    ],
    ticket_subcategories: [
      { id: 10, category_id: 1, name: 'Laptop', is_active: true, display_order: 1 },
    ],
    tickets: [
      { id: 't1', category_id: 1, subcategory_id: 10 },
    ],
  });

  // Create new category
  const created = await createTicketCategory({ name: 'Cloud Apps', description: 'SaaS tools', displayOrder: 2 }, client);
  assert.equal(created.error, null);
  assert.equal(created.data.name, 'Cloud Apps');
  const newCatId = created.data.id;

  // Edit category
  const updated = await updateTicketCategory(newCatId, { name: 'Cloud & SaaS', description: 'Updated' }, client);
  assert.equal(updated.error, null);
  assert.equal(updated.data.name, 'Cloud & SaaS');

  // Archive referenced Hardware category -> hidden from activeOnly ticket creation, preserved in full list
  const archived = await setTicketCategoryActiveStatus(1, false, client);
  assert.equal(archived.error, null);
  assert.equal(archived.data.is_active, false);

  const activeOnlyRes = await fetchCategoriesWithSubcategories({ activeOnly: true }, client);
  assert.equal(activeOnlyRes.data.length, 1);
  assert.equal(activeOnlyRes.data[0].name, 'Cloud & SaaS');

  // Attempt to delete referenced Hardware category -> blocked
  const blockedDelete = await deleteTicketCategory(1, client);
  assert.equal(blockedDelete.blockedByDependencies, true);
  assert.ok(blockedDelete.error.message.includes('1 existing ticket'));

  // Delete unreferenced Cloud & SaaS category -> succeeds
  const cleanDelete = await deleteTicketCategory(newCatId, client);
  assert.equal(cleanDelete.error, null);
  assert.equal(cleanDelete.blockedByDependencies, false);
});

test('2. Subcategory CRUD: create, edit, archive, and dependency-protected delete', async () => {
  const client = createMockDb({
    ticket_categories: [{ id: 1, name: 'Network', is_active: true, display_order: 1 }],
    ticket_subcategories: [{ id: 10, category_id: 1, name: 'VPN', is_active: true, display_order: 1 }],
    tickets: [{ id: 't1', category_id: 1, subcategory_id: 10 }],
  });

  const subCreate = await createTicketSubcategory({ categoryId: 1, name: 'Wi-Fi', displayOrder: 2 }, client);
  assert.equal(subCreate.error, null);

  const subUpdate = await updateTicketSubcategory(subCreate.data.id, { name: 'Office Wi-Fi' }, client);
  assert.equal(subUpdate.data.name, 'Office Wi-Fi');

  const subArchive = await setTicketSubcategoryActiveStatus(subCreate.data.id, false, client);
  assert.equal(subArchive.data.is_active, false);

  const blockedSubDelete = await deleteTicketSubcategory(10, client);
  assert.equal(blockedSubDelete.blockedByDependencies, true);

  const cleanSubDelete = await deleteTicketSubcategory(subCreate.data.id, client);
  assert.equal(cleanSubDelete.error, null);
});

test('3. Organization CRUD: company and department edit + dependency-protected delete', async () => {
  const client = createMockDb({
    companies: [
      { id: 1, name: 'Linaheim Corp', code: 'LINA' },
      { id: 2, name: 'Unused Subsidiary', code: 'SUB' },
    ],
    departments: [
      { id: 10, name: 'IT Ops', company_id: 1, is_active: true },
      { id: 11, name: 'Temp Dept', company_id: 1, is_active: true },
    ],
    profiles: [{ id: 'u1', company_id: 1, department_id: 10 }],
    tickets: [{ id: 't1', department_id: 10 }],
  });

  const compUpd = await updateCompanyEntity(1, { name: 'Linaheim Corporate', code: 'lh' }, client);
  assert.equal(compUpd.data.name, 'Linaheim Corporate');
  assert.equal(compUpd.data.code, 'LH');

  const compBlocked = await deleteCompanyEntity(1, client);
  assert.equal(compBlocked.blockedByDependencies, true);

  const compDeleted = await deleteCompanyEntity(2, client);
  assert.equal(compDeleted.error, null);

  const deptUpd = await updateDepartmentEntity(11, { name: 'Special Projects', companyId: 1 }, client);
  assert.equal(deptUpd.data.name, 'Special Projects');

  const deptBlocked = await deleteDepartmentEntity(10, client);
  assert.equal(deptBlocked.blockedByDependencies, true);

  const deptDeleted = await deleteDepartmentEntity(11, client);
  assert.equal(deptDeleted.error, null);
});

test('4. Management UIs include complete Edit/Archive/Delete actions and error handling', () => {
  const catUi = fs.readFileSync(path.join(rootDir, 'src/pages/admin/AdminCategoriesManagement.jsx'), 'utf8');
  assert.ok(catUi.includes('deleteTicketCategory'));
  assert.ok(catUi.includes('updateTicketCategory'));
  assert.ok(catUi.includes('Archive Category Instead'));
  assert.ok(catUi.includes('fetchCategoriesWithArticleSubcategories'));

  const createTicketUi = fs.readFileSync(path.join(rootDir, 'src/pages/end-user/CreateTicket.jsx'), 'utf8');
  assert.ok(createTicketUi.includes('fetchCategoriesWithSubcategories({ activeOnly: true })'));

  const orgUi = fs.readFileSync(path.join(rootDir, 'src/pages/admin/AdminOrganizationsManagement.jsx'), 'utf8');
  assert.ok(orgUi.includes('updateCompanyEntity'));
  assert.ok(orgUi.includes('deleteCompanyEntity'));
  assert.ok(orgUi.includes('updateDepartmentEntity'));
  assert.ok(orgUi.includes('deleteDepartmentEntity'));

  const itUi = fs.readFileSync(path.join(rootDir, 'src/pages/admin/AdminITSupportManagement.jsx'), 'utf8');
  assert.ok(itUi.includes('onUserProvisioned={loadTeam}'));
  assert.ok(itUi.includes('adminUpdateUserAccount'));
  assert.ok(itUi.includes('adminSetUserActiveStatus'));
  assert.ok(itUi.includes('adminDeleteUser'));

  const adminsUi = fs.readFileSync(path.join(rootDir, 'src/pages/super-admin/SuperAdminAdminsManagement.jsx'), 'utf8');
  assert.ok(adminsUi.includes('adminUpdateUserAccount'));
  assert.ok(adminsUi.includes('Edit Admin Account'));

  const settingsUi = fs.readFileSync(path.join(rootDir, 'src/pages/admin/AdminSystemSettings.jsx'), 'utf8');
  assert.ok(settingsUi.includes('const { error } = await updateSystemSetting'));
  assert.ok(settingsUi.includes('handleResetChanges'));
});
