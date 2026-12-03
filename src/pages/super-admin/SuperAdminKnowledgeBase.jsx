import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  Search,
  X,
  Plus,
  Edit3,
  Trash2,
  Eye,
  EyeOff,
  BookOpen,
  CheckCircle2,
  AlertTriangle,
  Clock,
  RefreshCw,
  Lightbulb,
  ArrowLeft,
  Check,
  ChevronRight,
  ChevronLeft,
  Laptop,
  AppWindow,
  Wifi,
  Mail,
  KeyRound,
  Printer,
  Cpu,
  HelpCircle,
} from 'lucide-react';
import Card from '../../components/ui/Card';
import Button from '../../components/ui/Button';
import EmptyState from '../../components/ui/EmptyState';
import Modal from '../../components/ui/Modal';
import KnowledgeBaseArticleModal from '../../components/knowledge-base/KnowledgeBaseArticleModal';
import { useAuth } from '../../context/useAuth';
import { useToast } from '../../context/useToast';
import {
  fetchKnowledgeBaseArticles,
  createKnowledgeBaseArticle,
  updateKnowledgeBaseArticle,
  publishKnowledgeBaseArticle,
  unpublishKnowledgeBaseArticle,
  deleteKnowledgeBaseArticle,
  canManageKnowledgeBase,
} from '../../services/knowledgeBaseService';
import { fetchCategoriesWithSubcategories } from '../../services/admin/adminService';
import { supabase } from '../../utils/supabase';

const categoryIcons = {
  Hardware: Laptop,
  Software: AppWindow,
  'Network/Internet': Wifi,
  'Email/Outlook': Mail,
  'Account/Access': KeyRound,
  Printer: Printer,
  'System/Application': Cpu,
  Other: HelpCircle,
};

export default function SuperAdminKnowledgeBase() {
  const { profile, role } = useAuth();
  const isSuperAdmin = role === 'super_admin';
  const canManage = canManageKnowledgeBase(role || 'super_admin');

  const [articles, setArticles] = useState([]);
  const [categories, setCategories] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [selectedStatus, setSelectedStatus] = useState('All'); // 'All' | 'published' | 'draft'
  const { toast } = useToast();
  const setFeedback = useCallback((f) => {
    if (!f) return;
    if (f.type === 'success') toast.success(f.message);
    else if (f.type === 'error') toast.error(f.message);
    else if (f.type === 'warning') toast.warning(f.message);
    else toast.info(f.message || String(f));
  }, [toast]);

  // Modal States
  const [isEditorModalOpen, setIsEditorModalOpen] = useState(false);
  const [editingArticle, setEditingArticle] = useState(null); // null = new article
  const [isSavingArticle, setIsSavingArticle] = useState(false);

  // Delete & Unpublish Confirmation Modal States
  const [deletingArticle, setDeletingArticle] = useState(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [unpublishingArticle, setUnpublishingArticle] = useState(null);
  const [togglingArticleId, setTogglingArticleId] = useState(null);

  // Guided Flow Preview State
  const [previewArticle, setPreviewArticle] = useState(null);
  const [currentStepIndex, setCurrentStepIndex] = useState(0);
  const [completedSteps, setCompletedSteps] = useState({});

  const loadCategories = useCallback(async () => {
    const { data, error } = await fetchCategoriesWithSubcategories({ activeOnly: false });
    if (!error && Array.isArray(data)) {
      setCategories(data);
    }
  }, []);

  const loadArticles = useCallback(async () => {
    setIsLoading(true);
    try {
      const selectedCatObj =
        selectedCategory !== 'All'
          ? categories.find(
              (c) => String(c.id) === String(selectedCategory) || c.name === selectedCategory
            )
          : null;

      const res = await fetchKnowledgeBaseArticles({
        role: role || 'super_admin',
        category: selectedCatObj ? selectedCatObj.name : selectedCategory,
        categoryId: selectedCatObj?.id ?? null,
        status: selectedStatus,
        search: searchQuery,
      });

      if (res?.error) {
        setFeedback({ type: 'error', message: res.error.message || 'Failed to load Knowledge Base articles.' });
      }
      if (res?.data) {
        setArticles(res.data);
      }
    } catch (err) {
      setFeedback({ type: 'error', message: err.message || 'Failed to load Knowledge Base articles.' });
    } finally {
      setIsLoading(false);
    }
  }, [role, selectedCategory, selectedStatus, searchQuery, categories, setFeedback]);

  useEffect(() => {
    loadCategories();
  }, [loadCategories]);

  useEffect(() => {
    loadArticles();
  }, [selectedCategory, selectedStatus, categories.length]);

  useEffect(() => {
    const channel = supabase
      .channel(`kb-shared-categories-${role || 'admin'}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'ticket_categories' },
        () => {
          loadCategories();
          loadArticles();
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'ticket_subcategories' },
        () => {
          loadCategories();
          loadArticles();
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'knowledge_base_articles' },
        () => {
          loadArticles();
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [role, loadCategories, loadArticles]);

  const filterCategoryOptions = useMemo(() => {
    const activeCats = categories.filter((c) => c.is_active !== false);
    const archivedWithArticles = categories.filter(
      (c) =>
        c.is_active === false &&
        articles.some(
          (a) =>
            (a.categoryId != null && Number(a.categoryId) === Number(c.id)) ||
            a.category?.toLowerCase() === c.name?.toLowerCase()
        )
    );
    return [
      { key: 'All', label: 'All', isActive: true },
      ...activeCats.map((c) => ({ key: String(c.id), label: c.name, isActive: true })),
      ...archivedWithArticles.map((c) => ({
        key: String(c.id),
        label: `${c.name} (Archived)`,
        isActive: false,
      })),
    ];
  }, [categories, articles]);

  // Handle client-side search filtering if needed
  const filteredArticles = useMemo(() => {
    if (!searchQuery.trim()) return articles;
    const q = searchQuery.toLowerCase().trim();
    return articles.filter(
      (a) =>
        a.title.toLowerCase().includes(q) ||
        a.category.toLowerCase().includes(q) ||
        a.summary.toLowerCase().includes(q) ||
        a.content.toLowerCase().includes(q)
    );
  }, [articles, searchQuery]);

  // Metric counts
  const totalCount = articles.length;
  const publishedCount = articles.filter((a) => a.status === 'published').length;
  const draftCount = articles.filter((a) => a.status === 'draft').length;

  // Save Article Handler (Create or Update)
  const handleSaveArticle = async (payload, articleId) => {
    setIsSavingArticle(true);
    setFeedback(null);
    try {
      if (articleId) {
        // Edit existing
        const res = await updateKnowledgeBaseArticle(articleId, payload, {
          callerRole: role,
        });

        if (res.error) {
          setFeedback({ type: 'error', message: res.error.message || 'Failed to update article.' });
          return;
        }

        if (previewArticle?.id === articleId && res.data) {
          setPreviewArticle(res.data);
        }

        setFeedback({
          type: 'success',
          message: `Article "${payload.title}" updated successfully!`,
        });
      } else {
        // Create new
        const res = await createKnowledgeBaseArticle(payload, {
          callerRole: role,
          profile,
        });

        if (res.error) {
          setFeedback({ type: 'error', message: res.error.message || 'Failed to create article.' });
          return;
        }

        setFeedback({
          type: 'success',
          message: `Article "${payload.title}" created successfully as ${payload.status}!`,
        });
      }

      setIsEditorModalOpen(false);
      setEditingArticle(null);
      await Promise.all([loadCategories(), loadArticles()]);
    } catch (err) {
      setFeedback({ type: 'error', message: err.message || 'Error processing article request.' });
    } finally {
      setIsSavingArticle(false);
    }
  };

  // Publish immediately or open confirmation modal before unpublishing
  const handleTogglePublish = async (art) => {
    if (!art || togglingArticleId === art.id) return;
    if (art.status === 'published') {
      setUnpublishingArticle(art);
      return;
    }

    setTogglingArticleId(art.id);
    setFeedback(null);
    try {
      const res = await publishKnowledgeBaseArticle(art.id, { callerRole: role });
      if (res.error) throw res.error;
      if (previewArticle?.id === art.id && res.data) {
        setPreviewArticle(res.data);
      }
      setFeedback({
        type: 'success',
        message: `Article "${art.title}" published successfully to the live Knowledge Base!`,
      });
      await loadArticles();
    } catch (err) {
      setFeedback({ type: 'error', message: err.message || 'Failed to publish article.' });
    } finally {
      setTogglingArticleId(null);
    }
  };

  // Confirm Unpublish to Draft
  const handleConfirmUnpublish = async () => {
    if (!unpublishingArticle || togglingArticleId === unpublishingArticle.id) return;
    const target = unpublishingArticle;
    setTogglingArticleId(target.id);
    setFeedback(null);
    try {
      const res = await unpublishKnowledgeBaseArticle(target.id, { callerRole: role });
      if (res.error) throw res.error;
      if (previewArticle?.id === target.id && res.data) {
        setPreviewArticle(res.data);
      }
      setFeedback({
        type: 'success',
        message: `Article "${target.title}" moved to draft (unpublished).`,
      });
      setUnpublishingArticle(null);
      await loadArticles();
    } catch (err) {
      setFeedback({ type: 'error', message: err.message || 'Failed to unpublish article.' });
    } finally {
      setTogglingArticleId(null);
    }
  };

  // Delete Article
  const handleConfirmDelete = async () => {
    if (!deletingArticle) return;
    setIsDeleting(true);
    setFeedback(null);
    try {
      const res = await deleteKnowledgeBaseArticle(deletingArticle.id, { callerRole: role });
      if (res.error) throw res.error;

      setFeedback({
        type: 'success',
        message: `Article "${deletingArticle.title}" was permanently deleted.`,
      });
      setDeletingArticle(null);
      await loadArticles();
    } catch (err) {
      setFeedback({ type: 'error', message: err.message || 'Failed to delete article.' });
    } finally {
      setIsDeleting(false);
    }
  };

  // Start Interactive Guided Preview
  const handleStartInteractivePreview = (article) => {
    setPreviewArticle(article);
    setCurrentStepIndex(0);
    setCompletedSteps({});
  };

  return (
    <div className="space-y-6">
      {/* Main Mode 1: Interactive Guided Preview */}
      {previewArticle ? (
        <div className="space-y-6">
          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={() => setPreviewArticle(null)}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-gray-600 hover:text-gray-900 transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back to Knowledge Base Management</span>
            </button>

            <div className="flex items-center gap-2">
              <span
                className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold ${
                  previewArticle.status === 'published'
                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                    : 'bg-amber-50 text-amber-700 border border-amber-200'
                }`}
              >
                {previewArticle.status === 'published' ? 'Live Published' : 'Draft Article'}
              </span>
              <Button
                variant="primary"
                size="sm"
                icon={Edit3}
                onClick={() => {
                  setEditingArticle(previewArticle);
                  setIsEditorModalOpen(true);
                }}
              >
                Edit Article
              </Button>
            </div>
          </div>

          {/* Guide Header Card */}
          <div className="bg-white border border-gray-200 rounded-[8px] p-5 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-red-50 text-[#ed1c24] border border-red-100">
                  {previewArticle.category}
                </span>
                <span className="text-xs text-gray-400 font-medium flex items-center gap-1">
                  <Clock className="w-3 h-3" />
                  {previewArticle.estimatedTime}
                </span>
              </div>
              <h3 className="text-xl font-bold text-gray-900 tracking-tight">
                {previewArticle.title}
              </h3>
              <p className="text-xs text-gray-500 max-w-2xl leading-relaxed">
                {previewArticle.summary}
              </p>
            </div>

            <Button
              variant="secondary"
              size="sm"
              icon={RefreshCw}
              onClick={() => {
                setCurrentStepIndex(0);
                setCompletedSteps({});
              }}
            >
              Restart Guide
            </Button>
          </div>

          {/* Steps Progress Bar */}
          {Array.isArray(previewArticle.steps) && previewArticle.steps.length > 0 ? (
            <>
              <div className="bg-white border border-gray-200 rounded-[8px] p-4 shadow-xs space-y-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-gray-700">
                    Step {currentStepIndex + 1} of {previewArticle.steps.length}
                  </span>
                  <span className="text-gray-500">
                    {Math.round(((currentStepIndex + 1) / previewArticle.steps.length) * 100)}% Completed
                  </span>
                </div>
                <div className="w-full bg-gray-100 rounded-full h-2 overflow-hidden">
                  <div
                    className="bg-[#ed1c24] h-2 rounded-full transition-all duration-300"
                    style={{
                      width: `${((currentStepIndex + 1) / previewArticle.steps.length) * 100}%`,
                    }}
                  />
                </div>
              </div>

              {/* Step Navigation Pill Strip */}
              <div className="bg-white border border-gray-200 rounded-[8px] p-4 shadow-xs">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {previewArticle.steps.map((step, idx) => {
                    const isCurrent = idx === currentStepIndex;
                    const isDone = Boolean(completedSteps[idx]);

                    return (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => setCurrentStepIndex(idx)}
                        className={`px-3 py-2 rounded-lg text-xs text-left border transition-all cursor-pointer flex items-center justify-between gap-1.5 ${
                          isCurrent
                            ? 'border-[#ed1c24] bg-red-50/50 font-bold text-[#ed1c24]'
                            : isDone
                            ? 'border-emerald-200 bg-emerald-50/40 text-emerald-900'
                            : 'border-gray-200 bg-white text-gray-600 hover:bg-gray-50'
                        }`}
                      >
                        <span className="truncate">
                          {idx + 1}. {step.title}
                        </span>
                        {isDone ? (
                          <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                        ) : (
                          <span className="w-1.5 h-1.5 rounded-full bg-gray-300 shrink-0" />
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Step Card */}
              <Card>
                <div className="space-y-5">
                  <div className="flex items-start gap-3.5 pb-4 border-b border-gray-100">
                    <div className="w-8 h-8 rounded-lg bg-[#ed1c24] text-white flex items-center justify-center font-bold text-sm shrink-0 shadow-xs">
                      {currentStepIndex + 1}
                    </div>
                    <div>
                      <h4 className="text-base font-bold text-gray-900">
                        {previewArticle.steps[currentStepIndex].title}
                      </h4>
                      <p className="text-xs text-gray-500 mt-0.5">
                        Carefully review and perform the instructions below.
                      </p>
                    </div>
                  </div>

                  <div className="p-4 bg-gray-50/70 border border-gray-200 rounded-[8px] text-sm text-gray-800 leading-relaxed space-y-2">
                    <p>{previewArticle.steps[currentStepIndex].instruction}</p>
                  </div>

                  {previewArticle.steps[currentStepIndex].tip && (
                    <div className="p-3.5 bg-amber-50/70 border border-amber-200 rounded-[8px] flex items-start gap-2.5 text-xs text-amber-900">
                      <Lightbulb className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                      <div>
                        <span className="font-bold">Helpful Tip: </span>
                        <span>{previewArticle.steps[currentStepIndex].tip}</span>
                      </div>
                    </div>
                  )}

                  <div className="pt-2">
                    <label className="inline-flex items-center gap-2.5 text-xs font-medium text-gray-700 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={Boolean(completedSteps[currentStepIndex])}
                        onChange={() =>
                          setCompletedSteps((prev) => ({
                            ...prev,
                            [currentStepIndex]: !prev[currentStepIndex],
                          }))
                        }
                        className="w-4 h-4 rounded text-[#ed1c24] border-gray-300 focus:ring-[#ed1c24] cursor-pointer"
                      />
                      <span>I have verified and completed this diagnostic step</span>
                    </label>
                  </div>

                  <div className="flex items-center justify-between pt-4 border-t border-gray-100">
                    <Button
                      variant="secondary"
                      size="sm"
                      icon={ChevronLeft}
                      disabled={currentStepIndex === 0}
                      onClick={() => setCurrentStepIndex((prev) => Math.max(0, prev - 1))}
                    >
                      Previous Step
                    </Button>

                    {currentStepIndex < previewArticle.steps.length - 1 ? (
                      <Button
                        variant="primary"
                        size="sm"
                        onClick={() => setCurrentStepIndex((prev) => prev + 1)}
                      >
                        Next Step
                        <ChevronRight className="w-4 h-4 ml-1" />
                      </Button>
                    ) : (
                      <span className="text-xs font-semibold text-gray-500">Final Step Reached</span>
                    )}
                  </div>
                </div>
              </Card>
            </>
          ) : (
            <Card>
              <div className="p-6 space-y-3">
                <h4 className="text-sm font-bold text-gray-900">Article Content</h4>
                <div className="p-4 bg-gray-50 rounded-[8px] text-xs text-gray-700 leading-relaxed">
                  {previewArticle.content}
                </div>
              </div>
            </Card>
          )}
        </div>
      ) : (
        /* ================= MAIN MANAGEMENT DASHBOARD ================= */
        <div className="space-y-6">
          {/* Top Metric Strip: Total, Published, Drafts */}
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            <div className="bg-white border border-gray-200 rounded-[8px] p-4 shadow-xs flex items-center justify-between">
              <div>
                <span className="text-xs text-gray-500 font-semibold uppercase">Total Articles</span>
                <div className="text-2xl font-bold text-gray-900 tabular-nums">{totalCount}</div>
              </div>
              <div className="w-9 h-9 rounded-lg bg-gray-100 flex items-center justify-center text-gray-700">
                <BookOpen className="w-5 h-5" />
              </div>
            </div>

            <div className="bg-white border border-gray-200 rounded-[8px] p-4 shadow-xs flex items-center justify-between">
              <div>
                <span className="text-xs text-emerald-600 font-semibold uppercase">Published Live</span>
                <div className="text-2xl font-bold text-emerald-700 tabular-nums">{publishedCount}</div>
              </div>
              <div className="w-9 h-9 rounded-lg bg-emerald-50 flex items-center justify-center text-emerald-600">
                <Eye className="w-5 h-5" />
              </div>
            </div>

            <div className="bg-white border border-gray-200 rounded-[8px] p-4 shadow-xs flex items-center justify-between col-span-2 sm:col-span-1">
              <div>
                <span className="text-xs text-amber-600 font-semibold uppercase">Unpublished Drafts</span>
                <div className="text-2xl font-bold text-amber-700 tabular-nums">{draftCount}</div>
              </div>
              <div className="w-9 h-9 rounded-lg bg-amber-50 flex items-center justify-center text-amber-600">
                <EyeOff className="w-5 h-5" />
              </div>
            </div>
          </div>

          {/* Search, Filter & Action Container */}
          <div className="bg-white border border-gray-200 rounded-[8px] p-4 shadow-xs space-y-4">
            <div className="flex flex-col md:flex-row items-stretch md:items-center gap-3">
              {/* Search Field */}
              <div className="relative flex-1">
                <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-gray-400">
                  <Search className="w-4 h-4" />
                </div>
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search articles by title, category, summary, or symptoms..."
                  className="w-full pl-10 pr-9 h-9 text-xs bg-white border border-gray-300 rounded-lg focus:outline-none focus:border-[#ed1c24] focus:ring-1 focus:ring-[#ed1c24]"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="absolute inset-y-0 right-0 pr-3 flex items-center text-gray-400 hover:text-gray-600 cursor-pointer"
                    aria-label="Clear search"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {/* Status Filter */}
              <div className="flex items-center gap-2 shrink-0">
                <span className="text-xs text-gray-500 font-semibold">Status:</span>
                <select
                  value={selectedStatus}
                  onChange={(e) => setSelectedStatus(e.target.value)}
                  className="h-9 px-2.5 border border-gray-300 rounded-lg text-xs bg-white text-gray-700 focus:outline-none focus:border-[#ed1c24]"
                >
                  <option value="All">All Statuses ({totalCount})</option>
                  <option value="published">Published Only ({publishedCount})</option>
                  <option value="draft">Drafts Only ({draftCount})</option>
                </select>
              </div>

              {/* Action Buttons: Refresh & Add Article */}
              <div className="flex items-center gap-2 shrink-0">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    loadCategories();
                    loadArticles();
                  }}
                  icon={RefreshCw}
                  disabled={isLoading}
                  className="h-9"
                >
                  Refresh
                </Button>

                {canManage && (
                  <Button
                    variant="primary"
                    size="sm"
                    icon={Plus}
                    onClick={() => {
                      setEditingArticle(null);
                      setIsEditorModalOpen(true);
                    }}
                    className="bg-[#ED1C24] hover:bg-[#C1121F] shadow-xs h-9"
                  >
                    Add Article
                  </Button>
                )}
              </div>
            </div>

            {/* Category Filter Pills */}
            <div className="flex items-center gap-2 overflow-x-auto pb-1 text-xs">
              {filterCategoryOptions.map((cat) => {
                const isSelected = String(selectedCategory) === String(cat.key);
                const Icon = cat.key === 'All' ? BookOpen : categoryIcons[cat.label] || HelpCircle;

                return (
                  <button
                    key={cat.key}
                    type="button"
                    onClick={() => setSelectedCategory(cat.key)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-medium whitespace-nowrap transition-colors cursor-pointer border ${
                      isSelected
                        ? 'bg-red-50 text-[#ed1c24] border-[#ed1c24] font-semibold'
                        : 'bg-white text-gray-600 border-gray-200 hover:bg-gray-50 hover:text-gray-900'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{cat.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Articles Management Grid */}
          {isLoading ? (
            <div className="py-20 text-center text-xs text-gray-500 flex items-center justify-center gap-2">
              <RefreshCw className="w-5 h-5 animate-spin text-[#ED1C24]" />
              <span>Loading Knowledge Base articles...</span>
            </div>
          ) : filteredArticles.length === 0 ? (
            <Card>
              <EmptyState
                icon={BookOpen}
                title="No knowledge base articles found"
                description={
                  searchQuery
                    ? `No articles match query "${searchQuery}". Try adjusting your keywords or clearing active filters.`
                    : 'There are no articles available under this category or status filter.'
                }
                action={
                  <div className="flex items-center gap-2">
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => {
                        setSearchQuery('');
                        setSelectedCategory('All');
                        setSelectedStatus('All');
                      }}
                    >
                      Clear Filters
                    </Button>
                    {isSuperAdmin && (
                      <Button
                        variant="primary"
                        size="sm"
                        icon={Plus}
                        onClick={() => {
                          setEditingArticle(null);
                          setIsEditorModalOpen(true);
                        }}
                        className="bg-[#ED1C24] hover:bg-[#C1121F]"
                      >
                        Create First Article
                      </Button>
                    )}
                  </div>
                }
              />
            </Card>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {filteredArticles.map((article) => {
                const Icon = categoryIcons[article.category] || BookOpen;
                const isPublished = article.status === 'published';

                return (
                  <div
                    key={article.id}
                    className="bg-white border border-gray-200 rounded-[8px] p-5 shadow-xs hover:border-gray-300 transition-all flex flex-col justify-between space-y-4 group"
                  >
                    <div className="space-y-3">
                      {/* Top Badges: Category, Status, Estimated Time */}
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-gray-100 text-gray-700 border border-gray-200">
                          <Icon className="w-3.5 h-3.5 text-gray-500" />
                          <span>{article.category}</span>
                        </span>

                        <div className="flex items-center gap-1.5">
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold border ${
                              isPublished
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                : 'bg-amber-50 text-amber-700 border-amber-200'
                            }`}
                          >
                            {isPublished ? 'Published' : 'Draft'}
                          </span>
                        </div>
                      </div>

                      {/* Title & Summary */}
                      <div>
                        <h3 className="text-base font-bold text-gray-900 group-hover:text-[#ed1c24] transition-colors leading-snug line-clamp-2">
                          {article.title}
                        </h3>
                        <p className="text-xs text-gray-500 mt-1.5 line-clamp-3 leading-relaxed">
                          {article.summary || article.content}
                        </p>
                      </div>

                      {/* Metadata tags */}
                      <div className="flex items-center gap-3 text-[11px] text-gray-400 pt-1 border-t border-gray-100">
                        <span className="flex items-center gap-1 font-medium">
                          <Clock className="w-3 h-3" />
                          {article.estimatedTime}
                        </span>
                        <span>•</span>
                        <span>{Array.isArray(article.steps) ? `${article.steps.length} Steps` : 'General Guide'}</span>
                      </div>
                    </div>

                    {/* Super Admin Action Controls */}
                    <div className="pt-3 border-t border-gray-100 flex items-center justify-between gap-1">
                      {/* Left: Preview button */}
                      <button
                        type="button"
                        onClick={() => handleStartInteractivePreview(article)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-gray-600 hover:text-gray-900 hover:bg-gray-100 rounded-lg transition-colors cursor-pointer"
                        title="Preview Guided Diagnostics"
                      >
                        <Eye className="w-3.5 h-3.5 text-gray-500" />
                        <span>Preview</span>
                      </button>

                      {/* Right: Publish/Unpublish, Edit, Delete */}
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => handleTogglePublish(article)}
                          disabled={togglingArticleId === article.id}
                          className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer border disabled:opacity-50 disabled:cursor-not-allowed ${
                            isPublished
                              ? 'text-amber-700 bg-amber-50/70 border-amber-200 hover:bg-amber-100'
                              : 'text-emerald-700 bg-emerald-50/70 border-emerald-200 hover:bg-emerald-100'
                          }`}
                          title={isPublished ? 'Unpublish to Draft' : 'Publish Article Live'}
                        >
                          {togglingArticleId === article.id ? (
                            <>
                              <RefreshCw className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                              <span>{isPublished ? 'Updating...' : 'Publishing...'}</span>
                            </>
                          ) : isPublished ? (
                            <>
                              <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>Unpublish</span>
                            </>
                          ) : (
                            <>
                              <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>Publish</span>
                            </>
                          )}
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            setEditingArticle(article);
                            setIsEditorModalOpen(true);
                          }}
                          disabled={togglingArticleId === article.id}
                          className="p-1.5 text-gray-500 hover:text-gray-900 hover:bg-gray-100 rounded-lg transition-colors cursor-pointer disabled:opacity-50"
                          aria-label={`Edit ${article.title}`}
                          title="Edit Article"
                        >
                          <Edit3 className="w-4 h-4" aria-hidden="true" />
                        </button>

                        {isSuperAdmin && (
                          <button
                            type="button"
                            onClick={() => setDeletingArticle(article)}
                            disabled={togglingArticleId === article.id}
                            className="p-1.5 text-gray-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors cursor-pointer disabled:opacity-50"
                            aria-label={`Delete ${article.title}`}
                            title="Delete Article"
                          >
                            <Trash2 className="w-4 h-4" aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ================= ADD / EDIT ARTICLE MODAL ================= */}
      {isEditorModalOpen && (
        <KnowledgeBaseArticleModal
          isOpen={isEditorModalOpen}
          onClose={() => {
            setIsEditorModalOpen(false);
            setEditingArticle(null);
          }}
          onSave={handleSaveArticle}
          article={editingArticle}
          categories={categories}
          isSaving={isSavingArticle}
        />
      )}

      {/* ================= UNPUBLISH CONFIRMATION DIALOG ================= */}
      {unpublishingArticle && (
        <Modal
          isOpen={Boolean(unpublishingArticle)}
          onClose={() => {
            if (togglingArticleId !== unpublishingArticle.id) setUnpublishingArticle(null);
          }}
          title="Unpublish Knowledge Base Article"
          size="sm"
        >
          <div className="space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-full bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
                <EyeOff className="w-5 h-5" aria-hidden="true" />
              </div>
              <div className="space-y-1">
                <h4 className="text-sm font-bold text-gray-900">
                  Move this article to Draft?
                </h4>
                <p className="text-xs text-gray-500 leading-relaxed">
                  <strong>"{unpublishingArticle.title}"</strong> will no longer appear in the End User or IT Support Knowledge Base, but will remain saved in management for future editing and publishing.
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-gray-100">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setUnpublishingArticle(null)}
                disabled={togglingArticleId === unpublishingArticle.id}
              >
                Cancel
              </Button>
              <Button
                variant="primary"
                size="sm"
                icon={EyeOff}
                onClick={handleConfirmUnpublish}
                isLoading={togglingArticleId === unpublishingArticle.id}
                disabled={togglingArticleId === unpublishingArticle.id}
              >
                Unpublish Article
              </Button>
            </div>
          </div>
        </Modal>
      )}

      {/* ================= DELETE CONFIRMATION DIALOG ================= */}
      {deletingArticle && (
        <Modal
          isOpen={Boolean(deletingArticle)}
          onClose={() => setDeletingArticle(null)}
          title="Delete Knowledge Base Article"
          maxWidth="max-w-md"
        >
          <div className="space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-full bg-red-100 text-[#ed1c24] flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <h4 className="text-sm font-bold text-gray-900">
                  Are you sure you want to delete this article?
                </h4>
                <p className="text-xs text-gray-500 leading-relaxed">
                  You are about to permanently delete <strong>"{deletingArticle.title}"</strong>. This will remove the article and all of its diagnostic steps from the Knowledge Base.
                </p>
              </div>
            </div>

            <div className="p-3 bg-gray-50 border border-gray-200 rounded-[8px] text-xs space-y-1">
              <div className="flex justify-between">
                <span className="text-gray-500">Category:</span>
                <span className="font-semibold text-gray-800">{deletingArticle.category}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-500">Status:</span>
                <span className="font-semibold capitalize text-gray-800">{deletingArticle.status}</span>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-gray-100">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setDeletingArticle(null)}
                disabled={isDeleting}
              >
                Cancel
              </Button>
              <Button
                variant="danger"
                size="sm"
                icon={Trash2}
                onClick={handleConfirmDelete}
                isLoading={isDeleting}
                disabled={isDeleting}
              >
                Delete Article
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}

