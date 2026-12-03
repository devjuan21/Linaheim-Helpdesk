import { supabase } from '../utils/supabase.js';
import { TROUBLESHOOTING_TOPICS } from '../data/troubleshootingTopics.js';
import { ensureTicketSubcategory } from './admin/adminService.js';

function normalizeKeywordsList(rawKeywords) {
  if (Array.isArray(rawKeywords)) {
    return rawKeywords.map((k) => String(k || '').trim()).filter(Boolean);
  }
  if (typeof rawKeywords === 'string') {
    return rawKeywords
      .split(',')
      .map((k) => k.trim())
      .filter(Boolean);
  }
  return [];
}

/**
 * Normalizes a topic or article object into standard schema
 */
export function normalizeArticle(raw) {
  if (!raw) return null;
  const resolvedCategoryName = raw.ticket_categories?.name || raw.category || 'General';
  const resolvedCategoryId = raw.category_id ?? raw.ticket_categories?.id ?? null;
  const resolvedCategoryActive =
    raw.ticket_categories?.is_active !== undefined ? Boolean(raw.ticket_categories.is_active) : true;
  const resolvedSubcategoryName = raw.ticket_subcategories?.name || raw.subcategory || '';
  const resolvedSubcategoryId = raw.subcategory_id ?? raw.ticket_subcategories?.id ?? null;
  const resolvedSubcategoryActive =
    raw.ticket_subcategories?.is_active !== undefined ? Boolean(raw.ticket_subcategories.is_active) : true;

  return {
    id: raw.id,
    title: raw.title || '',
    categoryId: resolvedCategoryId,
    category: resolvedCategoryName,
    categoryIsActive: resolvedCategoryActive,
    subcategoryId: resolvedSubcategoryId,
    subcategory: resolvedSubcategoryName,
    subcategoryIsActive: resolvedSubcategoryActive,
    keywords: normalizeKeywordsList(raw.keywords),
    summary: raw.summary || raw.description || '',
    content: raw.content || raw.summary || '',
    steps: Array.isArray(raw.steps) ? raw.steps : [],
    attachments: Array.isArray(raw.attachments) ? raw.attachments : [],
    status: raw.status || 'published',
    estimatedTime: raw.estimated_time || raw.estimatedTime || '3-5 mins',
    authorId: raw.author_id || raw.authorId || null,
    authorName: raw.author_name || raw.authorName || 'Super Admin',
    createdAt: raw.created_at || raw.createdAt || new Date().toISOString(),
    updatedAt: raw.updated_at || raw.updatedAt || new Date().toISOString(),
    publishedAt: raw.published_at || raw.publishedAt || null,
  };
}

/**
 * Default fallback articles derived from TROUBLESHOOTING_TOPICS
 */
const DEFAULT_FALLBACK_ARTICLES = TROUBLESHOOTING_TOPICS.map((topic, idx) => ({
  id: topic.id || `fallback-${idx + 1}`,
  title: topic.title,
  category: topic.category,
  subcategory: topic.subcategory || '',
  summary: topic.summary,
  content: topic.summary,
  steps: topic.steps || [],
  attachments: [],
  status: 'published',
  estimated_time: topic.estimatedTime || '3-5 mins',
  author_name: 'Super Admin',
  created_at: new Date('2026-01-01').toISOString(),
  updated_at: new Date('2026-01-01').toISOString(),
  published_at: new Date('2026-01-01').toISOString(),
})).map(normalizeArticle);

const MANAGEMENT_ROLES = ['super_admin', 'admin'];

export function canManageKnowledgeBase(role) {
  return MANAGEMENT_ROLES.includes(role);
}

/**
 * Translates raw Supabase/PostgREST errors into clear, user-friendly messages
 * without exposing raw database schema or SQL details.
 */
export function classifyKnowledgeBaseError(err, fallbackMsg = 'Unable to complete Knowledge Base operation.') {
  const msg = String(err?.message || '').toLowerCase();
  const code = String(err?.code || '');

  if (code === 'PGRST205' || msg.includes('schema cache') || msg.includes('does not exist')) {
    return new Error(
      'Knowledge Base database table is not initialized yet. Please apply Migration 25 (database/supabase/25_knowledge_base_admin_rbac_and_schema.sql) in Supabase SQL Editor.'
    );
  }
  if (code === '42501' || msg.includes('row-level security') || msg.includes('permission denied')) {
    return new Error('You do not have permission to perform this Knowledge Base action.');
  }
  if (code === 'PGRST116' || msg.includes('row not found') || msg.includes('0 rows')) {
    return new Error('The selected Knowledge Base article could not be found.');
  }
  return err instanceof Error ? err : new Error(fallbackMsg);
}

/**
 * Query Knowledge Base Articles
 * Defense-in-depth: IT Support & End Users are restricted to status === 'published'.
 * Super Admin and Admin can view both published and draft articles.
 */
export async function fetchKnowledgeBaseArticles({
  role = 'end_user',
  category = 'All',
  categoryId = null,
  status = 'All',
  search = '',
  client = supabase,
} = {}) {
  const canManage = canManageKnowledgeBase(role);

  const buildQuery = (selectExpr) => {
    let query = client
      .from('knowledge_base_articles')
      .select(selectExpr)
      .order('created_at', { ascending: false });

    // Non-management roles are strictly restricted to published articles
    if (!canManage) {
      query = query.eq('status', 'published');
    } else if (status && status !== 'All') {
      query = query.eq('status', status.toLowerCase());
    }

    if (categoryId != null && categoryId !== 'All') {
      query = query.eq('category_id', Number(categoryId));
    } else if (category && category !== 'All') {
      query = query.eq('category', category);
    }
    return query;
  };

  try {
    let { data, error } = await buildQuery(
      '*, ticket_categories(id, name, is_active), ticket_subcategories(id, name, is_active, category_id)'
    );

    // Graceful compatibility if Migration 28/29 FKs have not been executed yet
    if (error && (String(error.code || '') === 'PGRST200' || String(error.message || '').toLowerCase().includes('relationship'))) {
      const retryWithCat = await buildQuery('*, ticket_categories(id, name, is_active)');
      data = retryWithCat.data;
      error = retryWithCat.error;
      if (error && (String(error.code || '') === 'PGRST200' || String(error.message || '').toLowerCase().includes('relationship'))) {
        const retryLegacy = await buildQuery('*');
        data = retryLegacy.data;
        error = retryLegacy.error;
      }
    }

    if (error) {
      if (canManage) {
        return { data: [], error: classifyKnowledgeBaseError(error) };
      }
      // Graceful fallback for read-only End User / IT Support views if table is not yet provisioned
      let fallbackList = DEFAULT_FALLBACK_ARTICLES.filter((a) => a.status === 'published');
      if (category && category !== 'All') {
        fallbackList = fallbackList.filter((a) => a.category.toLowerCase() === category.toLowerCase());
      }
      if (search && search.trim()) {
        const q = search.trim().toLowerCase();
        fallbackList = fallbackList.filter(
          (a) =>
            a.title.toLowerCase().includes(q) ||
            a.summary.toLowerCase().includes(q) ||
            a.content.toLowerCase().includes(q)
        );
      }
      return { data: fallbackList, error: null };
    }

    let normalized = (Array.isArray(data) ? data : []).map(normalizeArticle);

    if (search && search.trim()) {
      const q = search.trim().toLowerCase();
      normalized = normalized.filter(
        (a) =>
          a.title.toLowerCase().includes(q) ||
          a.summary.toLowerCase().includes(q) ||
          a.content.toLowerCase().includes(q) ||
          (a.subcategory || '').toLowerCase().includes(q) ||
          (Array.isArray(a.keywords) && a.keywords.some((k) => k.toLowerCase().includes(q)))
      );
    }

    return { data: normalized, error: null };
  } catch (err) {
    if (canManage) {
      return { data: [], error: classifyKnowledgeBaseError(err) };
    }
    return { data: DEFAULT_FALLBACK_ARTICLES, error: null };
  }
}

/**
 * Fetch a single Knowledge Base article by ID
 */
export async function fetchKnowledgeBaseArticleById(articleId, { role = 'end_user', client = supabase } = {}) {
  if (!articleId) {
    return { data: null, error: new Error('Article ID is required.') };
  }

  const canManage = canManageKnowledgeBase(role);

  try {
    let query = client
      .from('knowledge_base_articles')
      .select('*')
      .eq('id', articleId);

    if (!canManage) {
      query = query.eq('status', 'published');
    }

    const { data, error } = await query.single();

    if (error || !data) {
      if (!canManage) {
        const found = DEFAULT_FALLBACK_ARTICLES.find(
          (a) => a.id === articleId && a.status === 'published'
        );
        if (found) return { data: found, error: null };
      }
      return { data: null, error: classifyKnowledgeBaseError(error, 'Article not found.') };
    }

    return { data: normalizeArticle(data), error: null };
  } catch (err) {
    return { data: null, error: classifyKnowledgeBaseError(err) };
  }
}

/**
 * Create a new Knowledge Base article (Super Admin & Admin)
 */
export async function createKnowledgeBaseArticle(
  articleData,
  { callerRole, profile, client = supabase } = {}
) {
  // 1. Strict RBAC Gate
  if (!canManageKnowledgeBase(callerRole)) {
    return {
      data: null,
      error: new Error('Unauthorized: Only Super Administrators and Administrators can create Knowledge Base articles.'),
    };
  }

  // 2. Field Validations
  const title = (articleData?.title || '').trim();
  const category = (articleData?.category || '').trim();
  const content = (articleData?.content || '').trim();
  const summary = (articleData?.summary || articleData?.description || '').trim() || content.slice(0, 160);
  const status = (articleData?.status || 'draft').toLowerCase() === 'published' ? 'published' : 'draft';
  const estimatedTime = (articleData?.estimatedTime || articleData?.estimated_time || '3-5 mins').trim();

  if (!title) {
    return { data: null, error: new Error('Article Title is required.') };
  }
  if (!category) {
    return { data: null, error: new Error('Category is required.') };
  }
  if (!content) {
    return { data: null, error: new Error('Article Content is required.') };
  }

  // 3. Format Steps Array
  const steps = Array.isArray(articleData?.steps)
    ? articleData.steps
        .map((s) => ({
          title: (s?.title || '').trim(),
          instruction: (s?.instruction || '').trim(),
          tip: (s?.tip || '').trim(),
        }))
        .filter((s) => s.title || s.instruction)
    : [];

  const authorName =
    profile?.fullName ||
    `${profile?.firstName || ''} ${profile?.lastName || ''}`.trim() ||
    profile?.name ||
    'Super Admin';

  let resolvedSubcategoryId = articleData?.subcategoryId != null ? Number(articleData.subcategoryId) : null;
  let resolvedSubcategoryName = (articleData?.subcategory || '').trim() || null;

  if (
    resolvedSubcategoryId != null &&
    articleData?.categoryId != null &&
    articleData?.subcategoryCategoryId != null &&
    Number(articleData.subcategoryCategoryId) !== Number(articleData.categoryId)
  ) {
    return {
      data: null,
      error: new Error('Selected subcategory does not belong to the selected category.'),
    };
  }

  if (articleData?.newSubcategoryName && String(articleData.newSubcategoryName).trim()) {
    if (articleData?.categoryId == null) {
      return {
        data: null,
        error: new Error('A parent category must be selected before creating a subcategory.'),
      };
    }
    const ensured = await ensureTicketSubcategory(
      {
        categoryId: Number(articleData.categoryId),
        name: String(articleData.newSubcategoryName).trim(),
      },
      client
    );
    if (ensured.error || !ensured.data) {
      return { data: null, error: ensured.error || new Error('Failed to create subcategory.') };
    }
    resolvedSubcategoryId = ensured.data.id;
    resolvedSubcategoryName = ensured.data.name;
  }

  const normalizedKeywords = normalizeKeywordsList(articleData?.keywords);

  const insertPayload = {
    title,
    category,
    ...(articleData?.categoryId != null ? { category_id: Number(articleData.categoryId) } : {}),
    ...(resolvedSubcategoryId != null ? { subcategory_id: resolvedSubcategoryId } : {}),
    subcategory: resolvedSubcategoryName,
    keywords: normalizedKeywords,
    summary,
    content,
    steps,
    attachments: Array.isArray(articleData?.attachments) ? articleData.attachments : [],
    status,
    estimated_time: estimatedTime,
    author_id: profile?.id || null,
    author_name: authorName,
    published_at: status === 'published' ? new Date().toISOString() : null,
  };

  try {
    let { data, error } = await client
      .from('knowledge_base_articles')
      .insert(insertPayload)
      .select('*, ticket_categories(id, name, is_active), ticket_subcategories(id, name, is_active, category_id)')
      .single();

    if (
      error &&
      (String(error.code || '') === 'PGRST200' ||
        String(error.message || '').toLowerCase().includes('relationship') ||
        String(error.message || '').toLowerCase().includes('category_id') ||
        String(error.message || '').toLowerCase().includes('subcategory_id') ||
        String(error.message || '').toLowerCase().includes('keywords'))
    ) {
      const legacyPayload = { ...insertPayload };
      delete legacyPayload.category_id;
      delete legacyPayload.subcategory_id;
      delete legacyPayload.keywords;
      const retry = await client
        .from('knowledge_base_articles')
        .insert(legacyPayload)
        .select()
        .single();
      data = retry.data;
      error = retry.error;
    }

    if (error) {
      return { data: null, error: classifyKnowledgeBaseError(error) };
    }

    return { data: normalizeArticle(data), error: null };
  } catch (err) {
    return { data: null, error: classifyKnowledgeBaseError(err) };
  }
}

/**
 * Update an existing Knowledge Base article (Super Admin & Admin)
 */
export async function updateKnowledgeBaseArticle(
  articleId,
  updates,
  { callerRole, client = supabase } = {}
) {
  // 1. Strict RBAC Gate
  if (!canManageKnowledgeBase(callerRole)) {
    return {
      data: null,
      error: new Error('Unauthorized: Only Super Administrators and Administrators can modify Knowledge Base articles.'),
    };
  }

  if (!articleId) {
    return { data: null, error: new Error('Article ID is required.') };
  }

  const payload = {
    updated_at: new Date().toISOString(),
  };

  if (updates.title !== undefined) {
    const t = (updates.title || '').trim();
    if (!t) return { data: null, error: new Error('Article Title cannot be empty.') };
    payload.title = t;
  }

  if (updates.categoryId !== undefined) {
    payload.category_id = updates.categoryId != null ? Number(updates.categoryId) : null;
  }

  if (updates.category !== undefined) {
    const c = (updates.category || '').trim();
    if (!c) return { data: null, error: new Error('Category cannot be empty.') };
    payload.category = c;
  }

  if (updates.content !== undefined) {
    const cont = (updates.content || '').trim();
    if (!cont) return { data: null, error: new Error('Article Content cannot be empty.') };
    payload.content = cont;
  }

  if (updates.summary !== undefined || updates.description !== undefined) {
    payload.summary = (updates.summary ?? updates.description ?? '').trim();
  }

  if (
    updates.subcategoryId != null &&
    updates.categoryId != null &&
    updates.subcategoryCategoryId != null &&
    Number(updates.subcategoryCategoryId) !== Number(updates.categoryId)
  ) {
    return {
      data: null,
      error: new Error('Selected subcategory does not belong to the selected category.'),
    };
  }

  if (updates.newSubcategoryName && String(updates.newSubcategoryName).trim()) {
    if (updates.categoryId == null) {
      return {
        data: null,
        error: new Error('A parent category must be selected before creating a subcategory.'),
      };
    }
    const ensured = await ensureTicketSubcategory(
      {
        categoryId: Number(updates.categoryId),
        name: String(updates.newSubcategoryName).trim(),
      },
      client
    );
    if (ensured.error || !ensured.data) {
      return { data: null, error: ensured.error || new Error('Failed to create subcategory.') };
    }
    payload.subcategory_id = ensured.data.id;
    payload.subcategory = ensured.data.name;
  } else {
    if (updates.subcategoryId !== undefined) {
      payload.subcategory_id = updates.subcategoryId != null ? Number(updates.subcategoryId) : null;
    }
    if (updates.subcategory !== undefined) {
      payload.subcategory = (updates.subcategory || '').trim() || null;
    }
  }

  if (updates.keywords !== undefined) {
    payload.keywords = normalizeKeywordsList(updates.keywords);
  }

  if (updates.estimatedTime !== undefined || updates.estimated_time !== undefined) {
    payload.estimated_time = (updates.estimatedTime ?? updates.estimated_time ?? '3-5 mins').trim();
  }

  if (updates.steps !== undefined && Array.isArray(updates.steps)) {
    payload.steps = updates.steps
      .map((s) => ({
        title: (s?.title || '').trim(),
        instruction: (s?.instruction || '').trim(),
        tip: (s?.tip || '').trim(),
      }))
      .filter((s) => s.title || s.instruction);
  }

  if (updates.attachments !== undefined && Array.isArray(updates.attachments)) {
    payload.attachments = updates.attachments;
  }

  if (updates.status !== undefined) {
    const cleanStatus = updates.status.toLowerCase() === 'published' ? 'published' : 'draft';
    payload.status = cleanStatus;
    if (cleanStatus === 'published') {
      payload.published_at = new Date().toISOString();
    }
  }

  try {
    let { data, error } = await client
      .from('knowledge_base_articles')
      .update(payload)
      .eq('id', articleId)
      .select('*, ticket_categories(id, name, is_active), ticket_subcategories(id, name, is_active, category_id)')
      .single();

    if (
      error &&
      (String(error.code || '') === 'PGRST200' ||
        String(error.message || '').toLowerCase().includes('relationship') ||
        String(error.message || '').toLowerCase().includes('category_id') ||
        String(error.message || '').toLowerCase().includes('subcategory_id') ||
        String(error.message || '').toLowerCase().includes('keywords'))
    ) {
      const legacyPayload = { ...payload };
      delete legacyPayload.category_id;
      delete legacyPayload.subcategory_id;
      delete legacyPayload.keywords;
      const retry = await client
        .from('knowledge_base_articles')
        .update(legacyPayload)
        .eq('id', articleId)
        .select()
        .single();
      data = retry.data;
      error = retry.error;
    }

    if (error) {
      return { data: null, error: classifyKnowledgeBaseError(error) };
    }

    return { data: normalizeArticle(data), error: null };
  } catch (err) {
    return { data: null, error: classifyKnowledgeBaseError(err) };
  }
}

/**
 * Publish an article (Super Admin & Admin)
 */
export async function publishKnowledgeBaseArticle(articleId, options = {}) {
  return updateKnowledgeBaseArticle(articleId, { status: 'published' }, options);
}

/**
 * Unpublish an article to draft (Super Admin & Admin)
 */
export async function unpublishKnowledgeBaseArticle(articleId, options = {}) {
  return updateKnowledgeBaseArticle(articleId, { status: 'draft' }, options);
}

/**
 * Delete a Knowledge Base article (Super Admin ONLY)
 */
export async function deleteKnowledgeBaseArticle(articleId, { callerRole, client = supabase } = {}) {
  // 1. Strict RBAC Gate
  if (callerRole !== 'super_admin') {
    return {
      success: false,
      error: new Error('Unauthorized: Only Super Administrators can delete Knowledge Base articles.'),
    };
  }

  if (!articleId) {
    return { success: false, error: new Error('Article ID is required.') };
  }

  try {
    const { error } = await client
      .from('knowledge_base_articles')
      .delete()
      .eq('id', articleId);

    if (error) {
      return { success: false, error: classifyKnowledgeBaseError(error) };
    }

    return { success: true, error: null };
  } catch (err) {
    return { success: false, error: classifyKnowledgeBaseError(err) };
  }
}
