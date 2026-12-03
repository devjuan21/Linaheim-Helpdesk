import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Plus,
  Search,
  Edit2,
  Trash2,
  Archive,
  RotateCcw,
  RefreshCw,
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  BookOpen,
} from 'lucide-react';
import Card from '../../components/ui/Card';
import Button from '../../components/ui/Button';
import Modal from '../../components/ui/Modal';
import { supabase } from '../../utils/supabase';
import {
  fetchCategoriesWithArticleSubcategories,
  createTicketCategory,
  updateTicketCategory,
  setTicketCategoryActiveStatus,
  deleteTicketCategory,
} from '../../services/admin/adminService';
import { useToast } from '../../context/useToast';

export default function AdminCategoriesManagement() {
  const [categories, setCategories] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('All'); // 'All' | 'Active' | 'Archived'

  // Category Create / Edit Modal
  const [categoryModal, setCategoryModal] = useState({ open: false, mode: 'create', category: null });
  const [categoryForm, setCategoryForm] = useState({ name: '', description: '' });
  const [isSavingCategory, setIsSavingCategory] = useState(false);

  // Category Delete Confirmation Modal
  const [deleteCategoryTarget, setDeleteCategoryTarget] = useState(null);
  const [deleteCategoryBlockedMsg, setDeleteCategoryBlockedMsg] = useState(null);
  const [isDeletingCategory, setIsDeletingCategory] = useState(false);

  const [pendingToggleId, setPendingToggleId] = useState(null);
  const [collapsedCategories, setCollapsedCategories] = useState({});
  const [archiveConfirm, setArchiveConfirm] = useState(null);

  const { toast } = useToast();
  const setFeedback = useCallback(
    (f) => {
      if (!f) return;
      if (f.type === 'success') toast.success(f.message);
      else if (f.type === 'error') toast.error(f.message);
      else if (f.type === 'warning') toast.warning(f.message);
      else toast.info(f.message || String(f));
    },
    [toast]
  );

  const loadCategories = useCallback(async () => {
    setIsLoading(true);
    try {
      const { data, error } = await fetchCategoriesWithArticleSubcategories({ activeOnly: false });
      if (error) {
        setFeedback({ type: 'error', message: error.message || 'Failed to load categories.' });
      } else {
        setCategories(data || []);
      }
    } finally {
      setIsLoading(false);
    }
  }, [setFeedback]);

  useEffect(() => {
    loadCategories();
  }, [loadCategories]);

  useEffect(() => {
    const channel = supabase
      .channel('admin-categories-kb-sync')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'ticket_categories' },
        () => loadCategories()
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'knowledge_base_articles' },
        () => loadCategories()
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [loadCategories]);

  const toggleCategoryExpanded = (catId) => {
    setCollapsedCategories((prev) => ({ ...prev, [catId]: !prev[catId] }));
  };

  // --- Category Handlers ---
  const openCreateCategory = () => {
    setCategoryForm({ name: '', description: '' });
    setCategoryModal({ open: true, mode: 'create', category: null });
  };

  const openEditCategory = (cat) => {
    setCategoryForm({ name: cat.name || '', description: cat.description || '' });
    setCategoryModal({ open: true, mode: 'edit', category: cat });
  };

  const handleSaveCategory = async (e) => {
    e.preventDefault();
    if (!categoryForm.name.trim() || isSavingCategory) return;
    setIsSavingCategory(true);
    try {
      if (categoryModal.mode === 'create') {
        const { error } = await createTicketCategory({
          name: categoryForm.name,
          description: categoryForm.description,
          displayOrder: categories.length + 1,
        });
        if (error) throw error;
        setFeedback({ type: 'success', message: `Category "${categoryForm.name.trim()}" created successfully.` });
      } else {
        const { error } = await updateTicketCategory(categoryModal.category.id, {
          name: categoryForm.name,
          description: categoryForm.description,
        });
        if (error) throw error;
        setFeedback({ type: 'success', message: `Category "${categoryForm.name.trim()}" updated successfully.` });
      }
      setCategoryModal({ open: false, mode: 'create', category: null });
      await loadCategories();
    } catch (err) {
      setFeedback({ type: 'error', message: err.message || 'Failed to save category.' });
    } finally {
      setIsSavingCategory(false);
    }
  };

  const handleToggleCategoryActive = async (cat) => {
    const nextActive = cat.is_active === false;
    setPendingToggleId(`cat-${cat.id}`);
    try {
      const { error } = await setTicketCategoryActiveStatus(cat.id, nextActive);
      if (error) throw error;
      setFeedback({
        type: 'success',
        message: `Category "${cat.name}" ${nextActive ? 'restored to Active' : 'archived'}.`,
      });
      await loadCategories();
    } catch (err) {
      setFeedback({ type: 'error', message: err.message || 'Failed to update category status.' });
    } finally {
      setPendingToggleId(null);
    }
  };

  const handleConfirmDeleteCategory = async () => {
    if (!deleteCategoryTarget || isDeletingCategory) return;
    setIsDeletingCategory(true);
    setDeleteCategoryBlockedMsg(null);
    try {
      const res = await deleteTicketCategory(deleteCategoryTarget.id);
      if (res.error) {
        if (res.blockedByDependencies) {
          setDeleteCategoryBlockedMsg(res.error.message);
        } else {
          setFeedback({ type: 'error', message: res.error.message });
        }
        return;
      }
      setFeedback({
        type: 'success',
        message: `Category "${deleteCategoryTarget.name}" permanently deleted.`,
      });
      setDeleteCategoryTarget(null);
      await loadCategories();
    } finally {
      setIsDeletingCategory(false);
    }
  };

  const handleArchiveBlockedCategory = async () => {
    if (!deleteCategoryTarget) return;
    await handleToggleCategoryActive({ ...deleteCategoryTarget, is_active: true });
    setDeleteCategoryTarget(null);
    setDeleteCategoryBlockedMsg(null);
  };

  const filteredCategories = useMemo(() => {
    return categories.filter((c) => {
      const isActive = c.is_active !== false;
      if (statusFilter === 'Active' && !isActive) return false;
      if (statusFilter === 'Archived' && isActive) return false;
      if (!searchQuery.trim()) return true;
      const q = searchQuery.toLowerCase();
      const name = (c.name || '').toLowerCase();
      const desc = (c.description || '').toLowerCase();
      const subMatch = (c.articleSubcategories || []).some((s) =>
        (s.name || '').toLowerCase().includes(q)
      );
      return name.includes(q) || desc.includes(q) || subMatch;
    });
  }, [categories, statusFilter, searchQuery]);

  return (
    <div className="space-y-5">
      {/* Search, Filter & Actions Card */}
      <Card className="p-4">
        <div className="flex flex-col md:flex-row items-stretch md:items-center gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
            <input
              type="text"
              placeholder="Search category or Knowledge Base article subcategory..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-4 py-2 border border-gray-300 rounded-[6px] text-xs focus:outline-none focus:border-[#ed1c24]"
            />
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <div className="inline-flex rounded-[6px] border border-gray-200 bg-gray-50 p-0.5 text-xs">
              {['All', 'Active', 'Archived'].map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setStatusFilter(tab)}
                  className={`px-2.5 py-1 rounded-[4px] font-medium transition-colors cursor-pointer ${
                    statusFilter === tab
                      ? 'bg-white text-gray-900 shadow-xs'
                      : 'text-gray-600 hover:text-gray-900'
                  }`}
                >
                  {tab}
                </button>
              ))}
            </div>

            <Button
              variant="secondary"
              size="sm"
              icon={RefreshCw}
              onClick={loadCategories}
              disabled={isLoading}
            >
              Refresh
            </Button>

            <Button
              variant="primary"
              size="sm"
              icon={Plus}
              onClick={openCreateCategory}
            >
              Add Category
            </Button>
          </div>
        </div>
      </Card>

      {/* Categories Grid */}
      {isLoading ? (
        <div className="py-16 text-center text-xs text-gray-500">Loading categories...</div>
      ) : filteredCategories.length === 0 ? (
        <Card className="p-10 text-center text-xs text-gray-500">
          No ticket categories match your current filter.
        </Card>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {filteredCategories.map((cat) => {
            const isActive = cat.is_active !== false;
            const subs = cat.articleSubcategories || [];
            const isExpanded = !collapsedCategories[cat.id];
            return (
              <Card key={cat.id} className={`p-5 space-y-4 ${!isActive ? 'opacity-85 bg-gray-50/40' : ''}`}>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="text-sm font-bold text-gray-900">{cat.name}</h3>
                      <span
                        className={`text-[10px] font-semibold px-2 py-0.5 rounded-[4px] border ${
                          isActive
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : 'bg-gray-100 text-gray-600 border-gray-300'
                        }`}
                      >
                        {isActive ? 'Active' : 'Archived'}
                      </span>
                    </div>
                    <p className="text-xs text-gray-500 mt-1">
                      {cat.description || 'No description provided.'}
                    </p>
                  </div>

                  {/* Category Actions */}
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => openEditCategory(cat)}
                      className="p-1.5 rounded-[6px] border border-gray-200 text-gray-600 hover:text-gray-900 hover:bg-gray-50 transition-colors cursor-pointer"
                      aria-label={`Edit category ${cat.name}`}
                      title="Edit Category"
                    >
                      <Edit2 className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setArchiveConfirm(cat)}
                      disabled={pendingToggleId === `cat-${cat.id}`}
                      className={`p-1.5 rounded-[6px] border text-xs transition-colors cursor-pointer disabled:opacity-50 ${
                        isActive
                          ? 'border-gray-200 text-gray-600 hover:text-amber-700 hover:bg-amber-50'
                          : 'border-emerald-200 text-emerald-700 hover:bg-emerald-50'
                      }`}
                      aria-label={isActive ? `Archive category ${cat.name}` : `Restore category ${cat.name}`}
                      title={isActive ? 'Archive Category' : 'Restore Category'}
                    >
                      {isActive ? (
                        <Archive className="w-3.5 h-3.5" aria-hidden="true" />
                      ) : (
                        <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setDeleteCategoryBlockedMsg(null);
                        setDeleteCategoryTarget(cat);
                      }}
                      className="p-1.5 rounded-[6px] border border-gray-200 text-gray-600 hover:text-[#c1121f] hover:bg-red-50 transition-colors cursor-pointer"
                      aria-label={`Delete category ${cat.name}`}
                      title="Delete Category"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>

                {/* Expandable Subcategories (Derived from Knowledge Base Article Titles) */}
                <div className="border-t border-gray-100 pt-3">
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <button
                      type="button"
                      onClick={() => toggleCategoryExpanded(cat.id)}
                      className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-gray-600 uppercase tracking-wider hover:text-gray-900 cursor-pointer"
                      aria-expanded={isExpanded}
                    >
                      {isExpanded ? (
                        <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                      ) : (
                        <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                      )}
                      <span>Subcategories ({subs.length})</span>
                    </button>
                    <span className="text-[11px] text-gray-400 inline-flex items-center gap-1">
                      <BookOpen className="w-3 h-3" aria-hidden="true" />
                      Synced from Knowledge Base
                    </span>
                  </div>

                  {isExpanded && (
                    <>
                      {subs.length === 0 ? (
                        <span className="text-xs text-gray-400 italic">
                          No Knowledge Base articles linked to this category yet.
                        </span>
                      ) : (
                        <ul className="divide-y divide-gray-100 border border-gray-100 rounded-[6px] bg-gray-50/40">
                          {subs.map((sub) => (
                            <li
                              key={`${cat.id}-${sub.id}`}
                              className="px-3 py-2 flex items-center justify-between gap-2 text-xs"
                            >
                              <span className="font-medium text-gray-800 truncate">{sub.name}</span>
                              {sub.status === 'draft' && (
                                <span className="text-[10px] px-1.5 py-0.5 rounded-[4px] bg-amber-50 text-amber-700 border border-amber-200 shrink-0">
                                  Draft
                                </span>
                              )}
                            </li>
                          ))}
                        </ul>
                      )}
                    </>
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* Create / Edit Category Modal */}
      <Modal
        isOpen={categoryModal.open}
        onClose={() => !isSavingCategory && setCategoryModal({ open: false, mode: 'create', category: null })}
        title={categoryModal.mode === 'create' ? 'Create Ticket Category' : 'Edit Ticket Category'}
      >
        <form onSubmit={handleSaveCategory} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-gray-700 mb-1">
              Category Name <span className="text-[#ed1c24]">*</span>
            </label>
            <input
              type="text"
              required
              placeholder="e.g. Network & Connectivity"
              value={categoryForm.name}
              onChange={(e) => setCategoryForm((p) => ({ ...p, name: e.target.value }))}
              className="w-full p-2 border border-gray-300 rounded-[6px] text-xs focus:outline-none focus:border-[#ed1c24]"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-gray-700 mb-1">Description</label>
            <textarea
              rows={3}
              placeholder="Explain when this category should be selected..."
              value={categoryForm.description}
              onChange={(e) => setCategoryForm((p) => ({ ...p, description: e.target.value }))}
              className="w-full p-2 border border-gray-300 rounded-[6px] text-xs focus:outline-none focus:border-[#ed1c24]"
            />
          </div>
          <div className="flex items-center justify-end gap-2 pt-2 border-t border-gray-100">
            <Button
              variant="secondary"
              size="sm"
              type="button"
              onClick={() => setCategoryModal({ open: false, mode: 'create', category: null })}
              disabled={isSavingCategory}
            >
              Cancel
            </Button>
            <Button variant="primary" size="sm" type="submit" disabled={isSavingCategory}>
              {isSavingCategory
                ? 'Saving...'
                : categoryModal.mode === 'create'
                ? 'Create Category'
                : 'Save Changes'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Delete Category Confirmation Modal */}
      <Modal
        isOpen={Boolean(deleteCategoryTarget)}
        onClose={() => !isDeletingCategory && setDeleteCategoryTarget(null)}
        title="Delete Ticket Category"
      >
        {deleteCategoryTarget && (
          <div className="space-y-4">
            <p className="text-xs text-gray-700 leading-relaxed">
              Are you sure you want to delete category{' '}
              <strong className="text-gray-900">&ldquo;{deleteCategoryTarget.name}&rdquo;</strong>?
            </p>

            {deleteCategoryBlockedMsg && (
              <div className="p-3 rounded-[6px] bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{deleteCategoryBlockedMsg}</span>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-gray-100">
              <Button
                variant="secondary"
                size="sm"
                type="button"
                onClick={() => setDeleteCategoryTarget(null)}
                disabled={isDeletingCategory}
              >
                Cancel
              </Button>
              {deleteCategoryBlockedMsg && deleteCategoryTarget.is_active !== false ? (
                <Button
                  variant="primary"
                  size="sm"
                  type="button"
                  icon={Archive}
                  onClick={handleArchiveBlockedCategory}
                >
                  Archive Category Instead
                </Button>
              ) : (
                <Button
                  variant="primary"
                  size="sm"
                  type="button"
                  icon={Trash2}
                  onClick={handleConfirmDeleteCategory}
                  disabled={isDeletingCategory || Boolean(deleteCategoryBlockedMsg)}
                >
                  {isDeletingCategory ? 'Deleting...' : 'Delete Category'}
                </Button>
              )}
            </div>
          </div>
        )}
      </Modal>

      {/* Archive / Restore Confirmation Modal */}
      <Modal
        isOpen={Boolean(archiveConfirm)}
        onClose={() => setArchiveConfirm(null)}
        title={archiveConfirm?.is_active !== false ? 'Archive Category' : 'Restore Category'}
      >
        {archiveConfirm && (
          <div className="space-y-4">
            <p className="text-xs text-gray-700 leading-relaxed">
              {archiveConfirm.is_active !== false ? (
                <>
                  Archive <strong className="text-gray-900">&ldquo;{archiveConfirm.name}&rdquo;</strong>?
                  It will no longer be selectable for new tickets or Knowledge Base articles, while
                  existing historical records remain intact.
                </>
              ) : (
                <>
                  Restore <strong className="text-gray-900">&ldquo;{archiveConfirm.name}&rdquo;</strong>{' '}
                  to Active so it can be selected for new tickets and Knowledge Base articles?
                </>
              )}
            </p>
            <div className="flex items-center justify-end gap-2 pt-2 border-t border-gray-100">
              <Button variant="secondary" size="sm" type="button" onClick={() => setArchiveConfirm(null)}>
                Cancel
              </Button>
              <Button
                variant="primary"
                size="sm"
                type="button"
                onClick={async () => {
                  const current = archiveConfirm;
                  setArchiveConfirm(null);
                  await handleToggleCategoryActive(current);
                }}
              >
                {archiveConfirm.is_active !== false ? 'Confirm Archive' : 'Confirm Restore'}
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
