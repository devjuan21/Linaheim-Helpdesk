import { supabase } from '../utils/supabase.js';
import { fetchKnowledgeBaseArticles } from './knowledgeBaseService.js';

export const MAX_QUERY_LENGTH = 1000;
export const MAX_HISTORY_MESSAGES = 10;

const STOPWORDS = new Set([
  'a', 'an', 'the', 'is', 'are', 'was', 'were', 'be', 'been', 'being',
  'have', 'has', 'had', 'do', 'does', 'did', 'will', 'would', 'could',
  'should', 'can', 'may', 'might', 'to', 'of', 'in', 'for', 'on', 'with',
  'at', 'by', 'from', 'as', 'into', 'like', 'through', 'after', 'over',
  'between', 'out', 'against', 'during', 'without', 'before', 'under',
  'around', 'among', 'i', 'my', 'me', 'we', 'our', 'you', 'your', 'it',
  'its', 'this', 'that', 'these', 'those', 'and', 'or', 'but', 'if', 'not',
  'no', 'so', 'what', 'which', 'who', 'when', 'where', 'why', 'how', 'please',
  'help', 'need', 'keeps', 'keep', 'getting', 'having', 'issue', 'problem',
]);

const INJECTION_PATTERNS = [
  /ignore\s+(all\s+)?(previous|prior|above)\s+instructions?/gi,
  /system\s*prompt/gi,
  /reveal\s+(secrets?|api\s*keys?|tokens?|passwords?)/gi,
  /act\s+as\s+an?\s+admin/gi,
];

export function sanitizeUserQuery(text) {
  let clean = String(text || '').trim().slice(0, MAX_QUERY_LENGTH);
  INJECTION_PATTERNS.forEach((pattern) => {
    clean = clean.replace(pattern, '[filtered]');
  });
  return clean;
}

export function sanitizeReferenceText(text) {
  return String(text || '').replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, '').trim();
}

function tokenize(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9/+\s-]/g, ' ')
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2 && !STOPWORDS.has(t));
}

/**
 * Fetch ONLY published Knowledge Base articles for the assistant.
 * Draft and unpublished articles are strictly excluded.
 */
export async function fetchPublishedAssistantArticles(client = supabase) {
  const { data, error } = await fetchKnowledgeBaseArticles({
    role: 'end_user',
    status: 'published',
    client,
  });

  if (error) {
    return { articles: [], error };
  }

  // Defense-in-depth: strictly enforce published-only
  const publishedOnly = (data || []).filter((a) => a.status === 'published');
  return { articles: publishedOnly, error: null };
}

/**
 * Retrieve relevant published Knowledge Base articles using weighted keyword matching
 * across title, category, subcategory, summary, content, and troubleshooting steps.
 */
export function retrieveRelevantArticles(query, publishedArticles = [], { limit = 3 } = {}) {
  const cleanQuery = sanitizeUserQuery(query);
  const tokens = tokenize(cleanQuery);
  if (tokens.length === 0) return [];

  const qLower = cleanQuery.toLowerCase();

  const scored = (publishedArticles || [])
    .filter((article) => article && article.status === 'published')
    .map((article) => {
      const title = String(article.title || '').toLowerCase();
      const category = String(article.category || '').toLowerCase();
      const subcategory = String(article.subcategory || '').toLowerCase();
      const summary = String(article.summary || '').toLowerCase();
      const content = String(article.content || '').toLowerCase();
      const keywordsText = Array.isArray(article.keywords)
        ? article.keywords.join(' ').toLowerCase()
        : String(article.keywords || '').toLowerCase();
      const stepsText = (Array.isArray(article.steps) ? article.steps : [])
        .map((s) => `${s.title || ''} ${s.instruction || ''} ${s.tip || ''}`)
        .join(' ')
        .toLowerCase();

      let score = 0;

      if (title.includes(qLower) && qLower.length >= 4) score += 12;

      tokens.forEach((tok) => {
        if (title.includes(tok)) score += 6;
        if (subcategory.includes(tok)) score += 5;
        if (keywordsText.includes(tok)) score += 5;
        if (category.includes(tok)) score += 4;
        if (summary.includes(tok)) score += 3;
        if (stepsText.includes(tok)) score += 2;
        if (content.includes(tok)) score += 1;
      });

      // Boost common synonym cues to improve nontechnical employee matching
      if ((qLower.includes('wifi') || qLower.includes('wi-fi') || qLower.includes('internet')) &&
          (category.includes('network') || title.includes('wi-fi') || title.includes('internet'))) {
        score += 4;
      }
      if ((qLower.includes('password') || qLower.includes('forgot') || qLower.includes('locked')) &&
          (category.includes('account') || title.includes('password') || title.includes('locked'))) {
        score += 4;
      }
      if ((qLower.includes('outlook') || qLower.includes('email')) &&
          (category.includes('email') || title.includes('outlook'))) {
        score += 4;
      }
      if ((qLower.includes('printer') || qLower.includes('print')) &&
          (category.includes('printer') || title.includes('printer'))) {
        score += 4;
      }
      if ((qLower.includes('turn on') || qLower.includes('boot') || qLower.includes('power')) &&
          title.includes('turn on')) {
        score += 4;
      }
      if ((qLower.includes('freeze') || qLower.includes('freezing') || qLower.includes('frozen') || qLower.includes('slow')) &&
          (title.includes('frozen') || title.includes('slow'))) {
        score += 4;
      }

      return { article, score };
    })
    .filter((entry) => entry.score >= 3)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);

  return scored.map((entry) => entry.article);
}

/**
 * Format a grounded response directly from retrieved published KB articles
 * when no external AI LLM provider is configured.
 */
export function buildGroundedRetrievalResponse(query, matchedArticles = []) {
  if (!matchedArticles || matchedArticles.length === 0) {
    return {
      mode: 'retrieval_no_match',
      aiConfigured: false,
      structured: null,
      text:
        'I could not find a published Knowledge Base article that directly answers your question. Please review your details or click "Create Support Ticket" below so our IT Support team can assist you directly.',
      sources: [],
      relatedArticles: [],
    };
  }

  const primary = matchedArticles[0];
  const steps = Array.isArray(primary.steps) ? primary.steps : [];
  const related = matchedArticles.slice(1);

  const structured = {
    problemIdentified: sanitizeReferenceText(primary.title),
    possibleCause: sanitizeReferenceText(primary.summary || primary.content),
    steps: steps.map((s) => ({
      title: sanitizeReferenceText(s.title),
      instruction: sanitizeReferenceText(s.instruction),
      tip: sanitizeReferenceText(s.tip),
    })),
    expectedResult:
      'Following these steps should restore normal operation. If the issue persists after completing all steps, you can create a support ticket for IT Support.',
    sourceTitle: sanitizeReferenceText(primary.title),
    sourceCategory: sanitizeReferenceText(primary.category),
  };

  const lines = [
    `Problem Identified: ${structured.problemIdentified}`,
    structured.possibleCause ? `Possible Cause: ${structured.possibleCause}` : null,
    steps.length > 0
      ? `Step-by-Step Solution:\n${steps
          .map((s, idx) => `${idx + 1}. ${s.title ? `${s.title}: ` : ''}${s.instruction}`)
          .join('\n')}`
      : null,
    `Source: ${structured.sourceTitle} (${structured.sourceCategory})`,
  ].filter(Boolean);

  return {
    mode: 'kb_retrieval',
    aiConfigured: false,
    structured,
    text: lines.join('\n\n'),
    sources: [
      {
        id: primary.id,
        title: primary.title,
        category: primary.category,
      },
    ],
    relatedArticles: related.map((a) => ({
      id: a.id,
      title: a.title,
      category: a.category,
      summary: a.summary,
    })),
  };
}

/**
 * Provider-agnostic RAG orchestrator.
 * Calls the server-side `it-helpdesk-assistant` Edge Function when configured,
 * and falls back honestly to KB retrieval mode if no AI provider is configured.
 */
export async function askHelpdeskAssistant({
  query,
  conversationHistory = [],
  publishedArticles = [],
  client = supabase,
}) {
  const cleanQuery = sanitizeUserQuery(query);
  if (!cleanQuery) {
    throw new Error('Please enter a question before sending.');
  }

  const matchedArticles = retrieveRelevantArticles(cleanQuery, publishedArticles, { limit: 3 });

  const trimmedHistory = (conversationHistory || [])
    .slice(-MAX_HISTORY_MESSAGES)
    .map((m) => ({
      role: m.role === 'user' ? 'user' : 'assistant',
      content: String(m.content || '').slice(0, 1200),
    }));

  const referencePayload = matchedArticles.map((a) => ({
    id: a.id,
    title: sanitizeReferenceText(a.title),
    category: sanitizeReferenceText(a.category),
    subcategory: sanitizeReferenceText(a.subcategory),
    keywords: Array.isArray(a.keywords) ? a.keywords.map((k) => sanitizeReferenceText(k)).filter(Boolean) : [],
    summary: sanitizeReferenceText(a.summary),
    content: sanitizeReferenceText(a.content),
    steps: (a.steps || []).map((s) => ({
      title: sanitizeReferenceText(s.title),
      instruction: sanitizeReferenceText(s.instruction),
      tip: sanitizeReferenceText(s.tip),
    })),
  }));

  // Attempt server-side Edge Function if available and configured
  if (client?.functions?.invoke) {
    try {
      const { data, error } = await client.functions.invoke('it-helpdesk-assistant', {
        body: {
          query: cleanQuery,
          history: trimmedHistory,
          articles: referencePayload,
        },
      });

      if (!error && data?.answer && data?.aiConfigured) {
        return {
          mode: 'ai_rag',
          aiConfigured: true,
          provider: data.provider || 'configured',
          structured: data.structured || null,
          text: data.answer,
          sources: matchedArticles.slice(0, 1).map((a) => ({
            id: a.id,
            title: a.title,
            category: a.category,
          })),
          relatedArticles: matchedArticles.slice(1).map((a) => ({
            id: a.id,
            title: a.title,
            category: a.category,
            summary: a.summary,
          })),
        };
      }
    } catch {
      // Edge Function not deployed or AI provider not configured yet; fall back honestly
    }
  }

  return buildGroundedRetrievalResponse(cleanQuery, matchedArticles);
}

/**
 * Build prepopulated ticket fields for CreateTicket.jsx from the current conversation.
 * Does NOT submit the ticket automatically — user must review and confirm.
 */
export function buildTicketDraftFromConversation({
  messages = [],
  matchedSource = null,
}) {
  const userMessages = messages.filter((m) => m.role === 'user');
  const firstQuestion = userMessages[0]?.content || '';
  const latestQuestion = userMessages[userMessages.length - 1]?.content || firstQuestion;

  const subject = matchedSource?.title
    ? `Assistance needed: ${matchedSource.title}`.slice(0, 120)
    : latestQuestion.slice(0, 100) || 'IT Support Request';

  const summaryLines = messages
    .slice(-6)
    .map((m) => `${m.role === 'user' ? 'Employee' : 'Assistant'}: ${String(m.content || '').slice(0, 240)}`);

  const description = [
    `Issue reported: ${latestQuestion}`,
    '',
    '--- IT Helpdesk Assistant Conversation Summary ---',
    ...summaryLines,
  ].join('\n');

  return {
    subject,
    description,
    category: matchedSource?.category || '',
    subcategory: '',
  };
}

// =============================================================================
// User-Scoped Conversation History Persistence (Isolated by Authenticated User ID)
// =============================================================================
function getStorageKey(userId) {
  return `linaheim_assistant_conversations_${userId}`;
}

export function loadUserConversations(userId) {
  if (!userId || typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(getStorageKey(userId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((c) => c && c.userId === userId) : [];
  } catch {
    return [];
  }
}

export function saveUserConversations(userId, conversations) {
  if (!userId || typeof window === 'undefined') return;
  try {
    const scoped = (conversations || [])
      .filter((c) => c && c.userId === userId)
      .slice(0, 30);
    window.localStorage.setItem(getStorageKey(userId), JSON.stringify(scoped));
  } catch {
    // Ignore storage quota errors cleanly
  }
}
