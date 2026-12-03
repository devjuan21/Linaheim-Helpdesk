import React, { useState, useEffect, useId, useMemo } from 'react';
import {
  Plus,
  Trash2,
  BookOpen,
  Eye,
  Lightbulb,
  Clock,
  Laptop,
  AppWindow,
  Wifi,
  Mail,
  KeyRound,
  Printer,
  Cpu,
  HelpCircle,
  FileText,
} from 'lucide-react';
import Modal from '../ui/Modal';
import Button from '../ui/Button';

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

export default function KnowledgeBaseArticleModal({
  isOpen,
  onClose,
  onSave,
  article = null, // null for create mode, object for edit mode
  categories = [],
  isSaving = false,
}) {
  const isEdit = Boolean(article?.id);
  const formIdPrefix = useId();
  const titleInputId = `${formIdPrefix}-title`;
  const categorySelectId = `${formIdPrefix}-category`;
  const estimatedTimeInputId = `${formIdPrefix}-estimated-time`;
  const keywordsInputId = `${formIdPrefix}-keywords`;
  const summaryInputId = `${formIdPrefix}-summary`;
  const contentInputId = `${formIdPrefix}-content`;

  const selectableCategories = useMemo(() => {
    const activeList = (categories || []).filter((c) => c && c.is_active !== false);
    if (!isEdit || !article) return activeList;

    const currentMatched = (categories || []).find(
      (c) =>
        (article.categoryId != null && Number(c.id) === Number(article.categoryId)) ||
        (article.category && c.name?.toLowerCase() === article.category.toLowerCase())
    );
    if (currentMatched && currentMatched.is_active === false) {
      return [...activeList, currentMatched];
    }
    return activeList;
  }, [categories, isEdit, article]);

  const [activeTab, setActiveTab] = useState('editor'); // 'editor' | 'preview'
  const [title, setTitle] = useState('');
  const [selectedCategoryKey, setSelectedCategoryKey] = useState('');
  const [keywordsInput, setKeywordsInput] = useState('');
  const [summary, setSummary] = useState('');
  const [content, setContent] = useState('');
  const [estimatedTime, setEstimatedTime] = useState('3-5 mins');
  const [status, setStatus] = useState('published');
  const [steps, setSteps] = useState([]);
  const [errors, setErrors] = useState({});

  useEffect(() => {
    const activeDefault = (categories || []).find((c) => c.is_active !== false);
    if (article) {
      setTitle(article.title || '');
      const matched = (categories || []).find(
        (c) =>
          (article.categoryId != null && Number(c.id) === Number(article.categoryId)) ||
          (article.category && c.name?.toLowerCase() === article.category.toLowerCase())
      );
      if (matched) {
        setSelectedCategoryKey(String(matched.id));
      } else {
        setSelectedCategoryKey(article.category || '');
      }
      setKeywordsInput(Array.isArray(article.keywords) ? article.keywords.join(', ') : '');
      setSummary(article.summary || article.description || '');
      setContent(article.content || article.summary || '');
      setEstimatedTime(article.estimatedTime || article.estimated_time || '3-5 mins');
      setStatus(article.status || 'published');
      setSteps(
        Array.isArray(article.steps) && article.steps.length > 0
          ? article.steps.map((s) => ({
              title: s.title || '',
              instruction: s.instruction || '',
              tip: s.tip || '',
            }))
          : []
      );
    } else {
      // Default empty form for creation
      setTitle('');
      setSelectedCategoryKey(activeDefault ? String(activeDefault.id) : '');
      setKeywordsInput('');
      setSummary('');
      setContent('');
      setEstimatedTime('3-5 mins');
      setStatus('published');
      setSteps([
        {
          title: 'Initial Inspection',
          instruction: 'Verify physical cables and check device indicators.',
          tip: 'Look for status LEDs or error notifications.',
        },
      ]);
    }
    setErrors({});
    setActiveTab('editor');
  }, [article, isOpen, categories]);

  // Step operations
  const handleAddStep = () => {
    setSteps((prev) => [
      ...prev,
      {
        title: '',
        instruction: '',
        tip: '',
      },
    ]);
  };

  const handleUpdateStep = (index, field, value) => {
    setSteps((prev) => {
      const copy = [...prev];
      copy[index] = { ...copy[index], [field]: value };
      return copy;
    });
  };

  const handleRemoveStep = (index) => {
    setSteps((prev) => prev.filter((_, i) => i !== index));
  };

  const resolvedCategoryObj = useMemo(() => {
    return (
      selectableCategories.find((c) => String(c.id) === String(selectedCategoryKey)) ||
      (categories || []).find((c) => c.name === selectedCategoryKey) ||
      null
    );
  }, [selectableCategories, categories, selectedCategoryKey]);

  const currentCategory = resolvedCategoryObj?.name || selectedCategoryKey || '';

  const validate = () => {
    const errs = {};
    if (!title.trim()) errs.title = 'Article Title is required.';
    if (!currentCategory.trim()) errs.category = 'Category is required.';
    if (!content.trim()) errs.content = 'Article Content is required.';
    setErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const handleSubmit = (targetStatus = status) => {
    if (!validate()) {
      setActiveTab('editor');
      return;
    }

    const parsedKeywords = keywordsInput
      .split(',')
      .map((k) => k.trim())
      .filter(Boolean);

    const payload = {
      title: title.trim(),
      categoryId: resolvedCategoryObj?.id ?? article?.categoryId ?? null,
      category: currentCategory.trim(),
      keywords: parsedKeywords,
      summary: summary.trim() || content.trim().slice(0, 160),
      content: content.trim(),
      estimatedTime: estimatedTime.trim(),
      status: targetStatus,
      steps: steps
        .map((s) => ({
          title: s.title.trim(),
          instruction: s.instruction.trim(),
          tip: s.tip.trim(),
        }))
        .filter((s) => s.title || s.instruction),
    };

    onSave(payload, isEdit ? article.id : null);
  };

  const CategoryIcon = categoryIcons[currentCategory] || BookOpen;

  const inputBaseClass =
    'w-full px-3 py-2 text-sm text-gray-900 bg-white border border-gray-300 rounded-lg transition-colors focus:outline-none focus:border-[#ed1c24] focus:ring-2 focus:ring-[#ed1c24]/15 placeholder:text-gray-400';

  const modalFooter = (
    <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-2.5">
      <Button
        type="button"
        variant="secondary"
        size="sm"
        onClick={onClose}
        disabled={isSaving}
        className="w-full sm:w-auto min-h-[40px] sm:min-h-[36px]"
      >
        Cancel
      </Button>

      <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick={() => handleSubmit('draft')}
          isLoading={isSaving && status === 'draft'}
          disabled={isSaving}
          className="w-full sm:w-auto min-h-[40px] sm:min-h-[36px]"
        >
          Save as Draft
        </Button>
        <Button
          type="button"
          variant="primary"
          size="sm"
          onClick={() => handleSubmit(isEdit ? status : 'published')}
          isLoading={isSaving && (!isEdit || status === 'published')}
          disabled={isSaving}
          className="w-full sm:w-auto min-h-[40px] sm:min-h-[36px] bg-[#ed1c24] hover:bg-[#c1121f]"
        >
          {isEdit ? 'Save Changes' : 'Publish Article'}
        </Button>
      </div>
    </div>
  );

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={isEdit ? 'Edit Knowledge Base Article' : 'Create Knowledge Base Article'}
      subtitle="Manage article metadata, troubleshooting overview, publication visibility, and guided steps."
      className="w-[96vw] sm:w-[92vw] lg:w-[90vw] max-w-[1160px]"
      footer={modalFooter}
    >
      <div className="space-y-6">
        {/* Sticky Navigation Tabs (Single Modal Scroll Container) */}
        <div className="sticky top-0 z-10 bg-white -mx-4 px-4 sm:-mx-6 sm:px-6 -mt-4 pt-3 sm:-mt-5 sm:pt-3.5 pb-3 border-b border-gray-200 flex flex-wrap items-center justify-between gap-3">
          <div
            role="tablist"
            aria-label="Article editor views"
            className="flex items-center gap-1.5 overflow-x-auto max-w-full"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'editor'}
              onClick={() => setActiveTab('editor')}
              className={`px-3.5 py-2 rounded-lg text-xs font-semibold whitespace-nowrap flex items-center gap-1.5 transition-colors cursor-pointer shrink-0 ${
                activeTab === 'editor'
                  ? 'bg-gray-900 text-white'
                  : 'text-gray-600 hover:bg-gray-100 hover:text-gray-900'
              }`}
            >
              <FileText className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Article Details & Steps</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'preview'}
              onClick={() => setActiveTab('preview')}
              className={`px-3.5 py-2 rounded-lg text-xs font-semibold whitespace-nowrap flex items-center gap-1.5 transition-colors cursor-pointer shrink-0 ${
                activeTab === 'preview'
                  ? 'bg-gray-900 text-white'
                  : 'text-gray-600 hover:bg-gray-100 hover:text-gray-900'
              }`}
            >
              <Eye className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Live Preview</span>
            </button>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span className="text-[11px] text-gray-500 font-medium uppercase tracking-wide">
              Status:
            </span>
            <span
              className={`inline-flex items-center px-2.5 py-0.5 rounded-md text-xs font-semibold ${
                status === 'published'
                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                  : 'bg-amber-50 text-amber-700 border border-amber-200'
              }`}
            >
              {status === 'published' ? 'Published' : 'Draft'}
            </span>
          </div>
        </div>

        {activeTab === 'editor' ? (
          <div className="space-y-6">
            {/* Section A: Article Information (2-Column Responsive Grid) */}
            <section className="space-y-4">
              <div className="border-b border-gray-100 pb-2">
                <h4 className="text-xs font-bold text-gray-900 uppercase tracking-wider">
                  Article Information
                </h4>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Left Column: Article Title & Estimated Time */}
                <div className="space-y-4">
                  <div className="space-y-1.5">
                    <label
                      htmlFor={titleInputId}
                      className="text-xs font-semibold text-gray-700 flex items-center gap-1"
                    >
                      <span>Article Title</span>
                      <span className="text-[#ed1c24]" aria-hidden="true">*</span>
                    </label>
                    <input
                      id={titleInputId}
                      type="text"
                      value={title}
                      onChange={(e) => {
                        setTitle(e.target.value);
                        if (errors.title) setErrors((prev) => ({ ...prev, title: null }));
                      }}
                      placeholder="e.g. Computer Won't Turn On or Boot"
                      aria-invalid={Boolean(errors.title)}
                      className={`${inputBaseClass} ${
                        errors.title ? 'border-red-500 focus:border-[#ed1c24]' : ''
                      }`}
                    />
                    {errors.title && (
                      <p className="text-xs text-red-600 font-medium">{errors.title}</p>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor={estimatedTimeInputId}
                      className="block text-xs font-semibold text-gray-700"
                    >
                      Estimated Reading / Diagnostic Time
                    </label>
                    <input
                      id={estimatedTimeInputId}
                      type="text"
                      value={estimatedTime}
                      onChange={(e) => setEstimatedTime(e.target.value)}
                      placeholder="e.g. 3-5 mins"
                      className={inputBaseClass}
                    />
                  </div>
                </div>

                {/* Right Column: Category & Subcategory / Keyword */}
                <div className="space-y-4">
                  <div className="space-y-1.5">
                    <label
                      htmlFor={categorySelectId}
                      className="text-xs font-semibold text-gray-700 flex items-center gap-1"
                    >
                      <span>Category</span>
                      <span className="text-[#ed1c24]" aria-hidden="true">*</span>
                    </label>
                    <select
                      id={categorySelectId}
                      value={selectedCategoryKey}
                      onChange={(e) => {
                        setSelectedCategoryKey(e.target.value);
                        if (errors.category) setErrors((prev) => ({ ...prev, category: null }));
                      }}
                      aria-invalid={Boolean(errors.category)}
                      className={inputBaseClass}
                    >
                      {selectableCategories.length === 0 && (
                        <option value="">No active categories available</option>
                      )}
                      {selectableCategories.map((cat) => (
                        <option key={cat.id} value={String(cat.id)}>
                          {cat.is_active === false ? `${cat.name} (Archived)` : cat.name}
                        </option>
                      ))}
                      {isEdit &&
                        article?.category &&
                        !selectableCategories.some(
                          (c) =>
                            String(c.id) === String(selectedCategoryKey) ||
                            c.name?.toLowerCase() === article.category.toLowerCase()
                        ) && (
                          <option value={article.category}>{article.category}</option>
                        )}
                    </select>
                    {errors.category && (
                      <p className="text-xs text-red-600 font-medium">{errors.category}</p>
                    )}
                    <p className="text-[11px] text-gray-500">
                      This article&apos;s title automatically appears as a subcategory under the selected category.
                    </p>
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor={keywordsInputId}
                      className="block text-xs font-semibold text-gray-700"
                    >
                      Search &amp; Chatbot Keywords <span className="text-gray-400 font-normal">(Optional, comma-separated)</span>
                    </label>
                    <input
                      id={keywordsInputId}
                      type="text"
                      value={keywordsInput}
                      onChange={(e) => setKeywordsInput(e.target.value)}
                      placeholder="e.g. bios, boot loop, no power"
                      className={inputBaseClass}
                    />
                  </div>
                </div>

                {/* Full Width: Short Summary / Teaser */}
                <div className="md:col-span-2 space-y-1.5">
                  <label
                    htmlFor={summaryInputId}
                    className="block text-xs font-semibold text-gray-700"
                  >
                    Short Summary / Teaser
                  </label>
                  <textarea
                    id={summaryInputId}
                    rows={2}
                    value={summary}
                    onChange={(e) => setSummary(e.target.value)}
                    placeholder="Briefly describe what this article troubleshoots (shown in card summaries)..."
                    className={inputBaseClass}
                  />
                </div>
              </div>
            </section>

            {/* Section B: Article Content */}
            <section className="space-y-3">
              <div className="border-b border-gray-100 pb-2">
                <h4 className="text-xs font-bold text-gray-900 uppercase tracking-wider">
                  Article Content
                </h4>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor={contentInputId}
                  className="text-xs font-semibold text-gray-700 flex items-center gap-1"
                >
                  <span>Article Content & Overview</span>
                  <span className="text-[#ed1c24]" aria-hidden="true">*</span>
                </label>
                <textarea
                  id={contentInputId}
                  rows={4}
                  value={content}
                  onChange={(e) => {
                    setContent(e.target.value);
                    if (errors.content) setErrors((prev) => ({ ...prev, content: null }));
                  }}
                  placeholder="In-depth explanation, background technical details, or system prerequisites..."
                  aria-invalid={Boolean(errors.content)}
                  className={`${inputBaseClass} min-h-[104px] ${
                    errors.content ? 'border-red-500 focus:border-[#ed1c24]' : ''
                  }`}
                />
                {errors.content && (
                  <p className="text-xs text-red-600 font-medium">{errors.content}</p>
                )}
              </div>
            </section>

            {/* Section C: Publication Settings */}
            <section className="p-4 bg-[#f9fafb] border border-gray-200 rounded-lg flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div className="space-y-0.5">
                <span className="text-xs font-bold text-gray-900 block">
                  Publication State
                </span>
                <span className="text-xs text-gray-600 block leading-relaxed">
                  Draft articles are only visible to Super Admin and Admin. Published articles appear in the public helpdesk.
                </span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setStatus('draft')}
                  aria-pressed={status === 'draft'}
                  className={`flex-1 sm:flex-none px-3.5 py-2 rounded-lg text-xs font-semibold cursor-pointer transition-colors min-h-[38px] ${
                    status === 'draft'
                      ? 'bg-amber-600 text-white'
                      : 'bg-white text-gray-700 border border-gray-300 hover:bg-gray-100'
                  }`}
                >
                  Draft
                </button>
                <button
                  type="button"
                  onClick={() => setStatus('published')}
                  aria-pressed={status === 'published'}
                  className={`flex-1 sm:flex-none px-3.5 py-2 rounded-lg text-xs font-semibold cursor-pointer transition-colors min-h-[38px] ${
                    status === 'published'
                      ? 'bg-emerald-600 text-white'
                      : 'bg-white text-gray-700 border border-gray-300 hover:bg-gray-100'
                  }`}
                >
                  Published
                </button>
              </div>
            </section>

            {/* Section D: Step-by-Step Diagnostic Instructions */}
            <section className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-200 pb-2.5">
                <div>
                  <h4 className="text-xs font-bold text-gray-900 uppercase tracking-wider">
                    Step-by-Step Diagnostic Instructions ({steps.length})
                  </h4>
                  <p className="text-xs text-gray-500 mt-0.5">
                    Structured steps guide end users interactively to resolve incidents self-service.
                  </p>
                </div>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  icon={Plus}
                  onClick={handleAddStep}
                  className="min-h-[36px]"
                >
                  Add Step
                </Button>
              </div>

              {steps.length === 0 ? (
                <div className="p-6 border border-dashed border-gray-300 rounded-lg text-center text-xs text-gray-500 bg-[#f9fafb]">
                  <p>No sequential steps added yet.</p>
                  <button
                    type="button"
                    onClick={handleAddStep}
                    className="mt-1.5 text-[#ed1c24] font-semibold hover:underline cursor-pointer"
                  >
                    + Add first diagnostic step
                  </button>
                </div>
              ) : (
                <div className="space-y-3">
                  {steps.map((step, idx) => (
                    <div
                      key={idx}
                      className="p-4 bg-white border border-gray-200 rounded-lg space-y-3"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center px-2.5 py-0.5 rounded-md text-xs font-semibold bg-gray-100 text-gray-800">
                          Step {idx + 1}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleRemoveStep(idx)}
                          className="inline-flex items-center gap-1 text-xs font-medium text-gray-500 hover:text-[#ed1c24] px-2 py-1 rounded-md hover:bg-red-50 transition-colors cursor-pointer"
                          aria-label={`Remove Step ${idx + 1}`}
                          title="Remove Step"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Remove</span>
                        </button>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        <div className="space-y-1">
                          <label
                            htmlFor={`${formIdPrefix}-step-title-${idx}`}
                            className="block text-xs font-medium text-gray-700"
                          >
                            Step Title
                          </label>
                          <input
                            id={`${formIdPrefix}-step-title-${idx}`}
                            type="text"
                            value={step.title}
                            onChange={(e) => handleUpdateStep(idx, 'title', e.target.value)}
                            placeholder={`Step ${idx + 1} Title (e.g. Check Cable & Power Socket)`}
                            className={inputBaseClass}
                          />
                        </div>

                        <div className="space-y-1">
                          <label
                            htmlFor={`${formIdPrefix}-step-tip-${idx}`}
                            className="flex items-center gap-1.5 text-xs font-medium text-gray-700"
                          >
                            <Lightbulb className="w-3.5 h-3.5 text-amber-500" aria-hidden="true" />
                            <span>Pro Tip (Optional)</span>
                          </label>
                          <input
                            id={`${formIdPrefix}-step-tip-${idx}`}
                            type="text"
                            value={step.tip}
                            onChange={(e) => handleUpdateStep(idx, 'tip', e.target.value)}
                            placeholder="Helpful hint or shortcut..."
                            className={`${inputBaseClass} bg-amber-50/20`}
                          />
                        </div>
                      </div>

                      <div className="space-y-1">
                        <label
                          htmlFor={`${formIdPrefix}-step-instruction-${idx}`}
                          className="block text-xs font-medium text-gray-700"
                        >
                          Step Instruction
                        </label>
                        <textarea
                          id={`${formIdPrefix}-step-instruction-${idx}`}
                          rows={2}
                          value={step.instruction}
                          onChange={(e) => handleUpdateStep(idx, 'instruction', e.target.value)}
                          placeholder="Actionable, clear instructions for this step..."
                          className={inputBaseClass}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        ) : (
          /* ================= LIVE PREVIEW TAB ================= */
          <div className="space-y-4">
            <div className="bg-blue-50 border border-blue-200 rounded-lg p-3 text-xs text-blue-900 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Eye className="w-4 h-4 text-blue-600 shrink-0" aria-hidden="true" />
                <span>
                  <strong>Preview Mode:</strong> This is how the article will appear to End Users and IT Support.
                </span>
              </div>
              <span
                className={`px-2 py-0.5 rounded text-[11px] font-bold uppercase ${
                  status === 'published' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'
                }`}
              >
                {status}
              </span>
            </div>

            {/* Header Preview Card */}
            <div className="bg-white border border-gray-200 rounded-lg p-5 space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-xs font-semibold bg-red-50 text-[#ed1c24] border border-red-100">
                  <CategoryIcon className="w-3.5 h-3.5" aria-hidden="true" />
                  {currentCategory || 'General'}
                </span>
                {title.trim() && (
                  <span className="inline-flex items-center px-2 py-0.5 rounded-md text-xs font-medium bg-gray-100 text-gray-700">
                    Subcategory: {title.trim()}
                  </span>
                )}
                <span className="text-xs text-gray-500 font-medium flex items-center gap-1">
                  <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                  {estimatedTime || '3-5 mins'}
                </span>
              </div>

              <h2 className="text-xl font-bold text-gray-900">{title || 'Untitled Article'}</h2>

              {summary && <p className="text-sm text-gray-600 leading-relaxed">{summary}</p>}

              {content && (
                <div className="p-3.5 bg-[#f9fafb] border border-gray-200 rounded-lg text-sm text-gray-700 leading-relaxed whitespace-pre-line">
                  <p>{content}</p>
                </div>
              )}
            </div>

            {/* Steps Preview */}
            <div className="space-y-3">
              <h3 className="text-xs font-bold text-gray-900 uppercase tracking-wider">
                Guided Troubleshooting Steps ({steps.length})
              </h3>

              {steps.length === 0 ? (
                <div className="p-6 border border-gray-200 rounded-lg text-center text-xs text-gray-500 bg-white">
                  No interactive steps defined.
                </div>
              ) : (
                steps.map((s, idx) => (
                  <div key={idx} className="bg-white border border-gray-200 rounded-lg p-4 space-y-2">
                    <div className="flex items-center gap-2.5">
                      <div className="w-6 h-6 rounded-md bg-[#ed1c24] text-white flex items-center justify-center font-bold text-xs shrink-0">
                        {idx + 1}
                      </div>
                      <h4 className="text-sm font-bold text-gray-900">{s.title || `Step ${idx + 1}`}</h4>
                    </div>

                    <p className="text-sm text-gray-700 pl-8 leading-relaxed">
                      {s.instruction || 'No instruction text provided.'}
                    </p>

                    {s.tip && (
                      <div className="ml-8 p-2.5 bg-amber-50/70 border border-amber-200 rounded-lg text-xs text-amber-900 flex items-start gap-2">
                        <Lightbulb className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" aria-hidden="true" />
                        <div>
                          <span className="font-bold">Tip: </span>
                          <span>{s.tip}</span>
                        </div>
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}

