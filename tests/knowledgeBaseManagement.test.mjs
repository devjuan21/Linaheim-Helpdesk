import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  fetchKnowledgeBaseArticles,
  fetchKnowledgeBaseArticleById,
  createKnowledgeBaseArticle,
  updateKnowledgeBaseArticle,
  publishKnowledgeBaseArticle,
  unpublishKnowledgeBaseArticle,
  deleteKnowledgeBaseArticle,
} from '../src/services/knowledgeBaseService.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '..');

/**
 * Creates a mock Supabase client simulating the knowledge_base_articles table
 * and RLS policies.
 */
function createMockKnowledgeBaseClient({ callerRole = 'super_admin', callerId = 'sa-1' } = {}) {
  let articles = [
    {
      id: 'art-001',
      title: "Computer Won't Turn On",
      category: 'Hardware',
      subcategory: 'Power Issue',
      summary: 'Diagnose power supply and cables.',
      content: 'Detailed diagnostic overview for computer boot failures.',
      steps: [
        { title: 'Check Power Cables', instruction: 'Ensure plug is firm in wall socket.', tip: 'Look for LED light.' },
      ],
      attachments: [],
      status: 'published',
      estimated_time: '3-5 mins',
      author_id: callerId,
      author_name: 'Super Admin',
      created_at: '2026-11-01T00:00:00Z',
      updated_at: '2026-11-01T00:00:00Z',
      published_at: '2026-11-01T00:00:00Z',
    },
    {
      id: 'art-002',
      title: 'VPN Dual-Factor Authentication Setup',
      category: 'Network/Internet',
      subcategory: 'VPN',
      summary: 'Configuring corporate 2FA for remote network access.',
      content: 'Internal draft guide for pending VPN rollout.',
      steps: [
        { title: 'Install Authenticator App', instruction: 'Download company authenticator.', tip: 'Use official store.' },
      ],
      attachments: [],
      status: 'draft',
      estimated_time: '5-10 mins',
      author_id: callerId,
      author_name: 'Super Admin',
      created_at: '2026-11-02T00:00:00Z',
      updated_at: '2026-11-02T00:00:00Z',
      published_at: null,
    },
  ];

  const client = {
    _articles: articles,
    from(table) {
      if (table !== 'knowledge_base_articles') {
        throw new Error(`Unexpected table: ${table}`);
      }

      let currentFilters = [];
      let isSingle = false;

      const builder = {
        select() {
          return builder;
        },
        eq(col, val) {
          currentFilters.push({ col, val });
          return builder;
        },
        order() {
          return builder;
        },
        single() {
          isSingle = true;
          return builder;
        },
        async then(resolve) {
          // Simulate RLS:
          // Super Admin and Admin can see all articles; IT Support & End User only see published
          let result = articles.filter((a) => {
            if (!['super_admin', 'admin'].includes(callerRole) && a.status !== 'published') {
              return false;
            }
            for (const f of currentFilters) {
              if (a[f.col] !== f.val) return false;
            }
            return true;
          });

          if (isSingle) {
            if (result.length === 0) {
              return resolve({ data: null, error: { message: 'Row not found' } });
            }
            return resolve({ data: { ...result[0] }, error: null });
          }

          return resolve({ data: result.map((r) => ({ ...r })), error: null });
        },
        insert(payload) {
          return {
            select() {
              return {
                single() {
                  // Simulate RLS for INSERT (Super Admin & Admin)
                  if (!['super_admin', 'admin'].includes(callerRole)) {
                    return Promise.resolve({
                      data: null,
                      error: { message: 'new row violates row-level security policy for table "knowledge_base_articles"' },
                    });
                  }
                  const newRecord = {
                    id: payload.id || `art-${Date.now()}`,
                    ...payload,
                    created_at: new Date().toISOString(),
                    updated_at: new Date().toISOString(),
                  };
                  articles.unshift(newRecord);
                  return Promise.resolve({ data: { ...newRecord }, error: null });
                },
              };
            },
          };
        },
        update(payload) {
          return {
            eq(col, val) {
              return {
                select() {
                  return {
                    single() {
                      // Simulate RLS for UPDATE (Super Admin & Admin)
                      if (!['super_admin', 'admin'].includes(callerRole)) {
                        return Promise.resolve({
                          data: null,
                          error: { message: 'violates row-level security policy for table "knowledge_base_articles"' },
                        });
                      }
                      const idx = articles.findIndex((a) => a[col] === val);
                      if (idx === -1) {
                        return Promise.resolve({ data: null, error: { message: 'Not found' } });
                      }
                      articles[idx] = {
                        ...articles[idx],
                        ...payload,
                        updated_at: new Date().toISOString(),
                      };
                      return Promise.resolve({ data: { ...articles[idx] }, error: null });
                    },
                  };
                },
              };
            },
          };
        },
        delete() {
          return {
            eq(col, val) {
              // Simulate RLS for DELETE
              if (callerRole !== 'super_admin') {
                return Promise.resolve({
                  data: null,
                  error: { message: 'violates row-level security policy for table "knowledge_base_articles"' },
                });
              }
              const initLen = articles.length;
              articles = articles.filter((a) => a[col] !== val);
              if (articles.length === initLen) {
                return Promise.resolve({ data: null, error: { message: 'Not found' } });
              }
              return Promise.resolve({ data: null, error: null });
            },
          };
        },
      };

      return builder;
    },
  };

  return client;
}

// -----------------------------------------------------------------------------
// TEST SUITE
// -----------------------------------------------------------------------------

test('1. Super Admin can create a new Knowledge Base article (draft or published)', async () => {
  const client = createMockKnowledgeBaseClient({ callerRole: 'super_admin' });

  // Create Draft
  const draftResult = await createKnowledgeBaseArticle(
    {
      title: 'Printer Network Configuration Guide',
      category: 'Printer',
      summary: 'Setting up departmental multi-function printers.',
      content: 'Detailed administrative procedures for TCP/IP network printing.',
      status: 'draft',
      steps: [
        { title: 'Locate IP address', instruction: 'Print a network config sheet from printer LCD.', tip: 'Port 9100.' },
      ],
    },
    { callerRole: 'super_admin', profile: { id: 'sa-1', fullName: 'Super Administrator' }, client }
  );

  assert.ok(!draftResult.error, `Creation should not produce error: ${draftResult.error?.message}`);
  assert.equal(draftResult.data.title, 'Printer Network Configuration Guide');
  assert.equal(draftResult.data.category, 'Printer');
  assert.equal(draftResult.data.status, 'draft');
  assert.equal(draftResult.data.steps.length, 1);

  // Create Published
  const pubResult = await createKnowledgeBaseArticle(
    {
      title: 'Company Wi-Fi Troubleshooting',
      category: 'Network/Internet',
      summary: 'Resolving employee wireless authentication issues.',
      content: 'Full walkthrough for 802.1X certificate validation.',
      status: 'published',
      steps: [
        { title: 'Reconnect SSID', instruction: 'Forget network and re-enter credentials.', tip: 'Use work email.' },
      ],
    },
    { callerRole: 'super_admin', profile: { id: 'sa-1', fullName: 'Super Administrator' }, client }
  );

  assert.ok(!pubResult.error, 'Should create published article');
  assert.equal(pubResult.data.status, 'published');
});

test('2. Super Admin can edit an existing article without creating duplicates', async () => {
  const client = createMockKnowledgeBaseClient({ callerRole: 'super_admin' });

  const updateResult = await updateKnowledgeBaseArticle(
    'art-001',
    {
      title: "Computer Won't Turn On (Updated Title)",
      content: 'Updated hardware diagnostics content.',
      steps: [
        { title: 'Step 1 New', instruction: 'New instruction text', tip: 'New tip' },
        { title: 'Step 2 New', instruction: 'Another step instruction', tip: '' },
      ],
    },
    { callerRole: 'super_admin', client }
  );

  assert.ok(!updateResult.error, `Update should succeed: ${updateResult.error?.message}`);
  assert.equal(updateResult.data.title, "Computer Won't Turn On (Updated Title)");
  assert.equal(updateResult.data.steps.length, 2);

  // Verify article count remains identical (no duplicate created)
  const allArticles = await fetchKnowledgeBaseArticles({ role: 'super_admin', client });
  const matches = allArticles.data.filter((a) => a.id === 'art-001');
  assert.equal(matches.length, 1, 'Exactly one article with ID art-001 must exist');
});

test('3. Super Admin can publish and unpublish articles', async () => {
  const client = createMockKnowledgeBaseClient({ callerRole: 'super_admin' });

  // 1. Publish art-002 (initially draft)
  const pubResult = await publishKnowledgeBaseArticle('art-002', { callerRole: 'super_admin', client });
  assert.ok(!pubResult.error);
  assert.equal(pubResult.data.status, 'published');

  // 2. Unpublish art-001 (initially published)
  const unpubResult = await unpublishKnowledgeBaseArticle('art-001', { callerRole: 'super_admin', client });
  assert.ok(!unpubResult.error);
  assert.equal(unpubResult.data.status, 'draft');
});

test('4. Super Admin can delete an article', async () => {
  const client = createMockKnowledgeBaseClient({ callerRole: 'super_admin' });

  const delResult = await deleteKnowledgeBaseArticle('art-001', { callerRole: 'super_admin', client });
  assert.ok(delResult.success, 'Delete operation should report success');

  // Verify deletion
  const getResult = await fetchKnowledgeBaseArticleById('art-001', { role: 'super_admin', client });
  assert.ok(getResult.error, 'Deleted article should no longer be retrieved');
});

test('5. Admin can create/edit/publish/unpublish (no delete); IT Support and End User cannot modify articles', async () => {
  // Admin can create, edit, publish, unpublish, but CANNOT delete
  const adminClient = createMockKnowledgeBaseClient({ callerRole: 'admin' });
  const adminCreate = await createKnowledgeBaseArticle(
    { title: 'Admin KB Guide', category: 'Software', content: 'Admin authored guide', status: 'draft' },
    { callerRole: 'admin', profile: { id: 'adm-1', fullName: 'Admin User' }, client: adminClient }
  );
  assert.equal(adminCreate.error, null, 'Admin must be allowed to create articles');
  assert.equal(adminCreate.data.status, 'draft');

  const adminEdit = await updateKnowledgeBaseArticle(
    adminCreate.data.id,
    { title: 'Admin KB Guide Updated' },
    { callerRole: 'admin', client: adminClient }
  );
  assert.equal(adminEdit.error, null, 'Admin must be allowed to edit articles');
  assert.equal(adminEdit.data.status, 'draft', 'Edit must preserve existing publication status');

  const adminPub = await publishKnowledgeBaseArticle(adminCreate.data.id, { callerRole: 'admin', client: adminClient });
  assert.equal(adminPub.data.status, 'published');

  const adminUnpub = await unpublishKnowledgeBaseArticle(adminCreate.data.id, { callerRole: 'admin', client: adminClient });
  assert.equal(adminUnpub.data.status, 'draft');

  const adminDelete = await deleteKnowledgeBaseArticle('art-001', { callerRole: 'admin', client: adminClient });
  assert.equal(adminDelete.success, false, 'Admin must NOT be allowed to delete articles');
  assert.match(adminDelete.error.message, /Unauthorized: Only Super Administrators/);

  // IT Support and End User are blocked from create, update, and delete
  const readOnlyRoles = ['it_support', 'end_user'];
  for (const role of readOnlyRoles) {
    const client = createMockKnowledgeBaseClient({ callerRole: role });

    const createRes = await createKnowledgeBaseArticle(
      { title: 'Unauthorized Article', category: 'Other', content: 'Blocked' },
      { callerRole: role, client }
    );
    assert.ok(createRes.error, `Role ${role} must be rejected on create`);
    assert.match(createRes.error.message, /Unauthorized:/);

    const updateRes = await updateKnowledgeBaseArticle(
      'art-001',
      { title: 'Blocked Title' },
      { callerRole: role, client }
    );
    assert.ok(updateRes.error, `Role ${role} must be rejected on update`);
    assert.match(updateRes.error.message, /Unauthorized:/);

    const deleteRes = await deleteKnowledgeBaseArticle('art-001', { callerRole: role, client });
    assert.equal(deleteRes.success, false, `Role ${role} must not be allowed to delete`);
    assert.match(deleteRes.error.message, /Unauthorized: Only Super Administrators/);
  }
});

test('6. Draft articles are strictly hidden from End Users and IT Support; Published articles are visible', async () => {
  const client = createMockKnowledgeBaseClient({ callerRole: 'end_user' });

  // Query as End User
  const endUserRes = await fetchKnowledgeBaseArticles({ role: 'end_user', client });
  assert.ok(!endUserRes.error);

  // Should only receive art-001 (published), NOT art-002 (draft)
  const draftFound = endUserRes.data.some((a) => a.id === 'art-002' || a.status === 'draft');
  assert.equal(draftFound, false, 'End-User must never see draft articles');
  const publishedFound = endUserRes.data.some((a) => a.id === 'art-001');
  assert.equal(publishedFound, true, 'End-User must see published articles');

  // Query single draft article directly by ID as End User
  const directDraftQuery = await fetchKnowledgeBaseArticleById('art-002', { role: 'end_user', client });
  assert.ok(directDraftQuery.error, 'End user querying draft article by ID must receive not found error');

  // Query as IT Support
  const itSupportClient = createMockKnowledgeBaseClient({ callerRole: 'it_support' });
  const itSupportRes = await fetchKnowledgeBaseArticles({ role: 'it_support', client: itSupportClient });
  const itDraftFound = itSupportRes.data.some((a) => a.status === 'draft');
  assert.equal(itDraftFound, false, 'IT Support must never see draft articles');

  // Query as Super Admin
  const saClient = createMockKnowledgeBaseClient({ callerRole: 'super_admin' });
  const saRes = await fetchKnowledgeBaseArticles({ role: 'super_admin', client: saClient });
  assert.equal(saRes.data.length, 2, 'Super Admin must see all articles including drafts');
});

test('7. Field validation prevents blank title, category, or content', async () => {
  const client = createMockKnowledgeBaseClient({ callerRole: 'super_admin' });

  // Missing title
  const noTitle = await createKnowledgeBaseArticle(
    { title: '   ', category: 'Hardware', content: 'Some content' },
    { callerRole: 'super_admin', client }
  );
  assert.ok(noTitle.error);
  assert.match(noTitle.error.message, /Title is required/);

  // Missing category
  const noCat = await createKnowledgeBaseArticle(
    { title: 'Valid Title', category: '   ', content: 'Some content' },
    { callerRole: 'super_admin', client }
  );
  assert.ok(noCat.error);
  assert.match(noCat.error.message, /Category is required/);

  // Missing content
  const noContent = await createKnowledgeBaseArticle(
    { title: 'Valid Title', category: 'Hardware', content: '   ' },
    { callerRole: 'super_admin', client }
  );
  assert.ok(noContent.error);
  assert.match(noContent.error.message, /Content is required/);
});

test('8. Database Migration 18 SQL File Integrity', () => {
  const sqlPath = path.join(projectRoot, 'database/supabase/18_knowledge_base_management.sql');
  assert.ok(fs.existsSync(sqlPath), '18_knowledge_base_management.sql must exist');
  const sqlContent = fs.readFileSync(sqlPath, 'utf8');

  // Table definition
  assert.match(sqlContent, /CREATE TABLE IF NOT EXISTS public\.knowledge_base_articles/);
  assert.match(sqlContent, /title VARCHAR\(255\) NOT NULL/);
  assert.match(sqlContent, /category VARCHAR\(100\) NOT NULL/);
  assert.match(sqlContent, /content TEXT NOT NULL/);
  assert.match(sqlContent, /steps JSONB/);
  assert.match(sqlContent, /status VARCHAR\(20\)/);

  // RLS Policies
  assert.match(sqlContent, /ALTER TABLE public\.knowledge_base_articles ENABLE ROW LEVEL SECURITY/);
  assert.match(sqlContent, /CREATE POLICY "kb_articles_select_policy"/);
  assert.match(sqlContent, /CREATE POLICY "kb_articles_insert_super_admin"/);
  assert.match(sqlContent, /CREATE POLICY "kb_articles_update_super_admin"/);
  assert.match(sqlContent, /CREATE POLICY "kb_articles_delete_super_admin"/);

  // current_user_role() = 'super_admin'
  assert.match(sqlContent, /public\.current_user_role\(\)\s*=\s*'super_admin'/);

  // Initial seed preservation
  assert.match(sqlContent, /INSERT INTO public\.knowledge_base_articles/);
  assert.match(sqlContent, /Computer Won''t Turn On/);
});

test('9. Super Admin Knowledge Base Component & Modal Structural Verification', () => {
  // SuperAdminKnowledgeBase.jsx exists
  const pagePath = path.join(projectRoot, 'src/pages/super-admin/SuperAdminKnowledgeBase.jsx');
  assert.ok(fs.existsSync(pagePath), 'SuperAdminKnowledgeBase.jsx must exist');
  const pageContent = fs.readFileSync(pagePath, 'utf8');

  // Verification of Super Admin action triggers
  assert.match(pageContent, /Add Article/, 'Must have Add Article button');
  assert.match(pageContent, /Publish/, 'Must have Publish action');
  assert.match(pageContent, /Unpublish/, 'Must have Unpublish action');
  assert.match(pageContent, /Delete/, 'Must have Delete action');
  assert.match(pageContent, /Preview/, 'Must have Preview action');
  assert.match(pageContent, /KnowledgeBaseArticleModal/, 'Must integrate article editor modal');

  // KnowledgeBaseArticleModal.jsx exists
  const modalPath = path.join(projectRoot, 'src/components/knowledge-base/KnowledgeBaseArticleModal.jsx');
  assert.ok(fs.existsSync(modalPath), 'KnowledgeBaseArticleModal.jsx must exist');
  const modalContent = fs.readFileSync(modalPath, 'utf8');

  // Form fields verification
  assert.match(modalContent, /Article Title/);
  assert.match(modalContent, /Category/);
  assert.match(modalContent, /Article Content/);
  assert.match(modalContent, /Step-by-Step/);
  assert.match(modalContent, /Save as Draft/);
  assert.match(modalContent, /Live Preview/);

  // App.jsx routing verification
  const appPath = path.join(projectRoot, 'src/App.jsx');
  const appContent = fs.readFileSync(appPath, 'utf8');
  assert.match(appContent, /<Route path="knowledge-base" element={<SuperAdminKnowledgeBase \/>} \/>/);

  // SuperAdminDashboard.jsx shortcut verification
  const dashPath = path.join(projectRoot, 'src/pages/super-admin/SuperAdminDashboard.jsx');
  const dashContent = fs.readFileSync(dashPath, 'utf8');
  assert.match(dashContent, /\/super-admin\/knowledge-base/);
});

test('10. Migration 25 SQL Integrity, Admin Route, and Unpublish Confirmation Modal', () => {
  const mig25Path = path.join(projectRoot, 'database/supabase/25_knowledge_base_admin_rbac_and_schema.sql');
  assert.ok(fs.existsSync(mig25Path), '25_knowledge_base_admin_rbac_and_schema.sql must exist');
  const sql25 = fs.readFileSync(mig25Path, 'utf8');

  assert.match(sql25, /CREATE TABLE IF NOT EXISTS public\.knowledge_base_articles/i);
  assert.match(sql25, /public\.current_user_role\(\)\s+IN\s+\('super_admin',\s*'admin'\)/i);
  assert.match(sql25, /NOTIFY pgrst,\s*'reload schema'/i);

  const pageSrc = fs.readFileSync(
    path.join(projectRoot, 'src/pages/super-admin/SuperAdminKnowledgeBase.jsx'),
    'utf8'
  );
  assert.match(pageSrc, /Unpublish Knowledge Base Article/);
  assert.match(pageSrc, /togglingArticleId/);

  const appSrc = fs.readFileSync(path.join(projectRoot, 'src/App.jsx'), 'utf8');
  assert.match(appSrc, /path="knowledge-base"\s+element=\{<SuperAdminKnowledgeBase \/>\}/);
});
