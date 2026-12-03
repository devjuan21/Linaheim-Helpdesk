import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  fetchCategoriesWithArticleSubcategories,
  createTicketCategory,
} from '../src/services/admin/adminService.js';
import {
  createKnowledgeBaseArticle,
  updateKnowledgeBaseArticle,
  unpublishKnowledgeBaseArticle,
  deleteKnowledgeBaseArticle,
} from '../src/services/knowledgeBaseService.js';

const rootDir = path.resolve('.');

function createRelationalMockDb() {
  const db = {
    ticket_categories: [
      { id: 1, name: 'Hardware', description: 'Devices', is_active: true, display_order: 1 },
      { id: 2, name: 'Software', description: 'Apps', is_active: true, display_order: 2 },
    ],
    knowledge_base_articles: [],
  };
  let nextCatId = 3;
  let nextArticleNum = 1;

  return {
    db,
    from(table) {
      let filters = [];
      let op = 'select';
      let payload = null;
      let singleRow = false;

      const applyFilters = (rows) =>
        rows.filter((row) => {
          for (const [col, val] of filters) {
            if (row[col] !== val) return false;
          }
          return true;
        });

      const attachJoins = (rows) => {
        if (table === 'knowledge_base_articles') {
          return rows.map((art) => {
            const cat = db.ticket_categories.find((c) => c.id === art.category_id) || null;
            return {
              ...art,
              ticket_categories: cat ? { id: cat.id, name: cat.name, is_active: cat.is_active } : null,
            };
          });
        }
        return rows;
      };

      const execute = async () => {
        if (op === 'insert') {
          const id = table === 'knowledge_base_articles' ? `kb-${nextArticleNum++}` : nextCatId++;
          const newRow = {
            id,
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
            ...payload,
          };
          db[table].push(newRow);
          const joined = attachJoins([newRow])[0];
          return { data: singleRow ? joined : [joined], error: null };
        }
        if (op === 'update') {
          const matched = applyFilters(db[table]);
          matched.forEach((row) => Object.assign(row, payload));
          const joined = attachJoins(matched);
          return { data: singleRow ? joined[0] || null : joined, error: null };
        }
        if (op === 'delete') {
          const toDelete = new Set(applyFilters(db[table]));
          db[table] = db[table].filter((r) => !toDelete.has(r));
          return { data: null, error: null };
        }

        const rows = attachJoins(applyFilters(db[table]));
        return { data: rows, error: null };
      };

      const chain = {
        select() {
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
        order() {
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

test('1. KB Article Title acts as Category Management Subcategory across create, rename, category move, unpublish, and delete', async () => {
  const client = createRelationalMockDb();

  // 1. Create an article titled "New Hardware Issue" under Hardware (categoryId: 1)
  const art1 = await createKnowledgeBaseArticle(
    {
      title: 'New Hardware Issue',
      categoryId: 1,
      category: 'Hardware',
      content: 'Check power adapter and cables.',
      status: 'published',
    },
    { callerRole: 'admin', profile: { id: 'admin-1', firstName: 'Admin' }, client }
  );
  assert.equal(art1.error, null);

  let catList = await fetchCategoriesWithArticleSubcategories({}, client);
  let hardware = catList.data.find((c) => c.name === 'Hardware');
  assert.deepEqual(
    hardware.articleSubcategories.map((s) => s.name),
    ['New Hardware Issue']
  );

  // 2. Rename article to "Hardware Installation Problem" -> subcategory name changes, no duplicate
  const renamed = await updateKnowledgeBaseArticle(
    art1.data.id,
    { title: 'Hardware Installation Problem' },
    { callerRole: 'admin', client }
  );
  assert.equal(renamed.error, null);

  catList = await fetchCategoriesWithArticleSubcategories({}, client);
  hardware = catList.data.find((c) => c.name === 'Hardware');
  assert.deepEqual(
    hardware.articleSubcategories.map((s) => s.name),
    ['Hardware Installation Problem']
  );

  // 3. Change category from Hardware (1) to Software (2) -> moves to Software
  const moved = await updateKnowledgeBaseArticle(
    art1.data.id,
    { categoryId: 2, category: 'Software' },
    { callerRole: 'admin', client }
  );
  assert.equal(moved.error, null);

  catList = await fetchCategoriesWithArticleSubcategories({}, client);
  hardware = catList.data.find((c) => c.name === 'Hardware');
  let software = catList.data.find((c) => c.name === 'Software');
  assert.deepEqual(hardware.articleSubcategories, []);
  assert.deepEqual(
    software.articleSubcategories.map((s) => s.name),
    ['Hardware Installation Problem']
  );

  // 4. Unpublish the article -> association is preserved with draft status
  const unpublished = await unpublishKnowledgeBaseArticle(art1.data.id, {
    callerRole: 'admin',
    client,
  });
  assert.equal(unpublished.error, null);

  catList = await fetchCategoriesWithArticleSubcategories({}, client);
  software = catList.data.find((c) => c.name === 'Software');
  assert.equal(software.articleSubcategories.length, 1);
  assert.equal(software.articleSubcategories[0].name, 'Hardware Installation Problem');
  assert.equal(software.articleSubcategories[0].status, 'draft');

  // 5. Delete article -> disappears when no other article uses that title
  // First add a duplicate-titled article, delete one -> still present; delete second -> disappears
  const art2 = await createKnowledgeBaseArticle(
    {
      title: 'Hardware Installation Problem',
      categoryId: 2,
      category: 'Software',
      content: 'Second guide with same title.',
      status: 'published',
    },
    { callerRole: 'super_admin', profile: { id: 'sa-1' }, client }
  );
  assert.equal(art2.error, null);

  await deleteKnowledgeBaseArticle(art1.data.id, { callerRole: 'super_admin', client });
  catList = await fetchCategoriesWithArticleSubcategories({}, client);
  software = catList.data.find((c) => c.name === 'Software');
  assert.equal(software.articleSubcategories.length, 1);

  await deleteKnowledgeBaseArticle(art2.data.id, { callerRole: 'super_admin', client });
  catList = await fetchCategoriesWithArticleSubcategories({}, client);
  software = catList.data.find((c) => c.name === 'Software');
  assert.deepEqual(software.articleSubcategories, []);

  // Creating a new category makes it immediately available
  const newCat = await createTicketCategory({ name: 'Security', displayOrder: 3 }, client);
  assert.equal(newCat.error, null);
  catList = await fetchCategoriesWithArticleSubcategories({}, client);
  assert.ok(catList.data.some((c) => c.name === 'Security'));
});

test('2. Category Management & KB Modal derive subcategories from article titles without manual subcategory entry', () => {
  const catMgmtSrc = fs.readFileSync(
    path.join(rootDir, 'src/pages/admin/AdminCategoriesManagement.jsx'),
    'utf8'
  );
  assert.ok(catMgmtSrc.includes('fetchCategoriesWithArticleSubcategories'));
  assert.ok(catMgmtSrc.includes('articleSubcategories'));
  assert.ok(!catMgmtSrc.includes('Add Subcategory'));
  assert.ok(catMgmtSrc.includes("table: 'knowledge_base_articles'"));

  const modalSrc = fs.readFileSync(
    path.join(rootDir, 'src/components/knowledge-base/KnowledgeBaseArticleModal.jsx'),
    'utf8'
  );
  assert.ok(!modalSrc.includes('+ Add Subcategory'));
  assert.ok(modalSrc.includes('Search &amp; Chatbot Keywords'));
});
