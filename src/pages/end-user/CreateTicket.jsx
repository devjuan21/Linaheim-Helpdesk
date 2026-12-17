import React, { useState, useEffect, useMemo } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import {
  Send,
  AlertTriangle,
  AlertCircle,
  Code2,
  ChevronDown,
  ChevronUp,
  KeyRound
} from 'lucide-react';
import Button from '../../components/ui/Button';
import FormField from '../../components/ui/FormField';
import Input from '../../components/ui/Input';
import Textarea from '../../components/ui/Textarea';
import Select from '../../components/ui/Select';
import Modal from '../../components/ui/Modal';
import FileAttachmentInput from '../../components/tickets/FileAttachmentInput';
import RequesterInfoSection from '../../components/tickets/RequesterInfoSection';
import ChangePasswordRequestWizard from '../../components/tickets/ChangePasswordRequestWizard';
import {
  CATEGORY_OPTIONS,
  getSubcategoriesForCategory,
  TICKET_PRIORITIES,
  TICKET_TYPES,
} from '../../data/categories';
import { submitTicket } from '../../services/ticketService';
import { fetchCategoriesWithSubcategories } from '../../services/admin/adminService';
import { useAuth } from '../../context/useAuth';
import { useHelpdesk } from '../../context/useHelpdesk';

export default function CreateTicket() {
  const navigate = useNavigate();
  const location = useLocation();
  const { profile } = useAuth();
  const { addTicket, userProfile, refreshUserTickets } = useHelpdesk();
  const activeProfile = profile || userProfile;
  const prefill = location.state || {};
  const searchParams = new URLSearchParams(location.search);

  const initialCategory = prefill.category || searchParams.get('category') || '';
  const initialSubcategory = prefill.subcategory || searchParams.get('subcategory') || '';
  const initialSubject = prefill.subject || searchParams.get('subject') || '';
  const initialDescription = prefill.description || searchParams.get('description') || '';
  const initialPriority = prefill.priority || searchParams.get('priority') || 'Medium';
  const initialTicketType = prefill.ticketType || searchParams.get('ticketType') || '';

  // Form state
  const [formData, setFormData] = useState({
    ticketType: initialTicketType,
    subject: initialSubject,
    category: initialCategory,
    subcategory: initialSubcategory,
    priority: initialPriority,
    description: initialDescription,
    attachments: [],
  });

  // Validation errors
  const [errors, setErrors] = useState({});

  // Submission status
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submissionFeedback, setSubmissionFeedback] = useState(null);
  const [showPayloadDetails, setShowPayloadDetails] = useState(true);

  // Cancel confirmation modal state
  const [isCancelModalOpen, setIsCancelModalOpen] = useState(false);
  const [isPasswordWizardOpen, setIsPasswordWizardOpen] = useState(
    Boolean(prefill.openPasswordWizard)
  );
  const [dbCategories, setDbCategories] = useState(null);

  useEffect(() => {
    let active = true;
    fetchCategoriesWithSubcategories({ activeOnly: true })
      .then(({ data, error }) => {
        if (!active || error || !Array.isArray(data) || data.length === 0) return;
        setDbCategories(data);
      })
      .catch(() => {
        // Fallback to static CATEGORY_OPTIONS when offline
      });
    return () => {
      active = false;
    };
  }, []);

  const categorySelectOptions = useMemo(() => {
    if (!Array.isArray(dbCategories) || dbCategories.length === 0) {
      return CATEGORY_OPTIONS;
    }
    return dbCategories.map((c) => ({ value: c.name, label: c.name }));
  }, [dbCategories]);

  const activeSubcategoryOptions = useMemo(() => {
    if (!formData.category) return [];
    if (!Array.isArray(dbCategories) || dbCategories.length === 0) {
      return getSubcategoriesForCategory(formData.category);
    }
    const matched = dbCategories.find((c) => c.name === formData.category);
    if (!matched) return [];
    return (matched.ticket_subcategories || [])
      .filter((s) => s.is_active !== false)
      .map((s) => ({ value: s.name, label: s.name }));
  }, [dbCategories, formData.category]);

  // Check if form is dirty
  const isFormDirty =
    Boolean(formData.ticketType) ||
    Boolean(formData.subject.trim()) ||
    Boolean(formData.category) ||
    Boolean(formData.subcategory) ||
    Boolean(formData.description.trim()) ||
    formData.attachments.length > 0;

  // Handle Category change & reset Subcategory
  const handleCategoryChange = (e) => {
    const newCategory = e.target.value;
    setFormData((prev) => ({
      ...prev,
      category: newCategory,
      subcategory: '', // Reset subcategory when category changes
    }));
    if (errors.category) {
      setErrors((prev) => ({ ...prev, category: undefined }));
    }
  };

  // Handle Subcategory change
  const handleSubcategoryChange = (e) => {
    const newSubcategory = e.target.value;
    setFormData((prev) => ({
      ...prev,
      subcategory: newSubcategory,
    }));
    if (errors.subcategory) {
      setErrors((prev) => ({ ...prev, subcategory: undefined }));
    }
  };

  // Handle Priority selection
  const handlePrioritySelect = (priorityValue) => {
    setFormData((prev) => ({
      ...prev,
      priority: priorityValue,
    }));
    if (errors.priority) {
      setErrors((prev) => ({ ...prev, priority: undefined }));
    }
  };

  // Field validation
  const validateForm = () => {
    const newErrors = {};

    if (!formData.ticketType) {
      newErrors.ticketType = 'Please select a ticket type (Request, Incident, or Event).';
    }

    if (!formData.subject.trim()) {
      newErrors.subject = 'Subject is required and cannot be empty or whitespace only.';
    }

    if (!formData.category) {
      newErrors.category = 'Please select an issue category.';
    }

    if (!formData.subcategory) {
      newErrors.subcategory = 'Please select a relevant subcategory.';
    }

    if (!formData.priority) {
      newErrors.priority = 'Priority selection is required.';
    }

    if (!formData.description.trim()) {
      newErrors.description = 'Description is required. Please describe your technical issue.';
    }

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  // Submit Handler
  const handleSubmit = async (e) => {
    e.preventDefault();
    setSubmissionFeedback(null);

    if (!validateForm()) {
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    setIsSubmitting(true);
    try {
      const response = await submitTicket(
        {
          ...formData,
          subject: formData.subject.trim(),
          description: formData.description.trim(),
        },
        activeProfile
      );

      if (response.success) {
        if (response.ticket) addTicket(response.ticket);
        if (profile?.role === 'it_support') {
          navigate('/it-support/tickets');
        } else {
          navigate(`/my-tickets/${response.ticket?.id || response.ticketId}`);
        }
        return;
      } else {
        setSubmissionFeedback({
          success: false,
          message: response.message || 'Failed to submit ticket.',
          preparedPayload: response.preparedPayload,
        });
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    } catch (err) {
      setSubmissionFeedback({
        success: false,
        message: err.message || 'An error occurred while submitting the ticket.',
      });
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } finally {
      setIsSubmitting(false);
    }
  };

  // Cancel Handler
  const handleCancelClick = () => {
    if (isFormDirty) {
      setIsCancelModalOpen(true);
    } else if (profile?.role === 'it_support') {
      navigate('/it-support/profile');
    } else {
      navigate('/my-tickets');
    }
  };

  const handleConfirmCancel = () => {
    setIsCancelModalOpen(false);
    if (profile?.role === 'it_support') {
      navigate('/it-support/profile');
    } else {
      navigate('/my-tickets');
    }
  };

  const currentSubcategories = getSubcategoriesForCategory(formData.category);
  const selectedPriorityMeta =
    TICKET_PRIORITIES.find((p) => p.value === formData.priority) || TICKET_PRIORITIES[1];

  const handlePriorityKeyDown = (e, idx) => {
    if (isSubmitting) return;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      e.preventDefault();
      const next = TICKET_PRIORITIES[(idx + 1) % TICKET_PRIORITIES.length];
      handlePrioritySelect(next.value);
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      e.preventDefault();
      const prev = TICKET_PRIORITIES[(idx - 1 + TICKET_PRIORITIES.length) % TICKET_PRIORITIES.length];
      handlePrioritySelect(prev.value);
    }
  };

  return (
    <div className="max-w-3xl mx-auto py-1 space-y-6">
      {/* Honest Feedback Banner: Displayed when backend persistence is required */}
      {submissionFeedback && submissionFeedback.backendRequired && (
        <div
          role="status"
          className="p-4 rounded-[8px] border border-blue-200 bg-blue-50 text-blue-900 shadow-xs space-y-3"
        >
          <div className="flex items-start gap-2.5">
            <AlertCircle className="w-5 h-5 text-blue-600 shrink-0 mt-0.5" />
            <div className="flex-1">
              <h4 className="text-sm font-bold text-blue-950">Backend Integration Required</h4>
              <p className="text-xs text-blue-900 mt-0.5 leading-relaxed">
                {submissionFeedback.message}
              </p>
              <p className="text-[11px] text-blue-700/80 mt-1">
                No permanent ticket ID was generated in the browser, and no ticket data was permanently stored. Once an approved backend API is connected, this form will dispatch tickets directly to the IT Support database.
              </p>
            </div>
          </div>

          {/* Collapsible Prepared Payload Preview */}
          {submissionFeedback.preparedPayload && (
            <div className="mt-2 border-t border-blue-200/80 pt-3">
              <button
                type="button"
                onClick={() => setShowPayloadDetails(!showPayloadDetails)}
                className="w-full flex items-center justify-between text-xs font-semibold text-blue-900 hover:text-blue-950 cursor-pointer"
                aria-expanded={showPayloadDetails}
              >
                <span className="flex items-center gap-1.5">
                  <Code2 className="w-3.5 h-3.5" />
                  Prepared Ticket Payload (Ready for API Endpoint)
                </span>
                {showPayloadDetails ? (
                  <ChevronUp className="w-3.5 h-3.5 text-blue-700" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5 text-blue-700" />
                )}
              </button>

              {showPayloadDetails && (
                <div className="mt-2 text-left bg-slate-900 text-slate-100 p-3 rounded-lg overflow-x-auto text-[11px] font-mono leading-tight shadow-inner">
                  <pre>{JSON.stringify(submissionFeedback.preparedPayload, null, 2)}</pre>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Error Alert */}
      {submissionFeedback && !submissionFeedback.success && !submissionFeedback.backendRequired && (
        <div
          role="alert"
          className="p-4 rounded-[8px] border border-red-200 bg-red-50 text-red-900 shadow-xs flex items-start gap-3.5"
        >
          <AlertTriangle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <h4 className="text-sm font-semibold text-red-950">Submission Failed</h4>
            <p className="text-xs text-red-800 leading-relaxed">
              {submissionFeedback.message}
            </p>
          </div>
        </div>
      )}

      {/* Flat Single-Surface Ticket Form */}
      <form onSubmit={handleSubmit} noValidate className="space-y-5">
        {/* Section 1: Requester Information (Flat, no nested card) */}
        <RequesterInfoSection />

        {/* Section 1.5: Ticket Type (Compact Segmented Selector) */}
        <FormField
          id="ticket-type"
          label="Ticket Type"
          required
          error={errors.ticketType}
        >
          <div
            role="radiogroup"
            aria-label="Ticket Type"
            className="inline-flex flex-wrap gap-1.5 p-1 bg-gray-100 dark:bg-[#1e2433] rounded-[8px] border border-gray-200 dark:border-gray-700"
          >
            {TICKET_TYPES.map((typeOption) => {
              const isSelected = formData.ticketType === typeOption.value;
              return (
                <button
                  key={typeOption.value}
                  type="button"
                  role="radio"
                  aria-checked={isSelected}
                  disabled={isSubmitting}
                  onClick={() => {
                    setFormData((prev) => ({ ...prev, ticketType: typeOption.value }));
                    if (errors.ticketType) setErrors((prev) => ({ ...prev, ticketType: undefined }));
                  }}
                  className={`px-3.5 py-1.5 rounded-[6px] text-xs font-semibold transition-all cursor-pointer ${
                    isSelected
                      ? 'bg-[#ed1c24] text-white shadow-xs'
                      : 'text-gray-700 dark:text-gray-300 hover:bg-white dark:hover:bg-[#2a3142]'
                  }`}
                >
                  {typeOption.label}
                </button>
              );
            })}
          </div>
          <p className="text-[11px] text-gray-500 dark:text-gray-400 mt-1.5">
            {TICKET_TYPES.find((t) => t.value === formData.ticketType)?.description ||
              'Select Request (service/access), Incident (disruption/issue), or Event (scheduled IT activity).'}
          </p>
        </FormField>

        {/* Section 2: Subject */}
        <FormField
          id="ticket-subject"
          label="Subject"
          required
          error={errors.subject}
        >
          <Input
            id="ticket-subject"
            placeholder="Brief summary of the issue..."
            value={formData.subject}
            onChange={(e) => {
              setFormData((prev) => ({ ...prev, subject: e.target.value }));
              if (errors.subject) setErrors((prev) => ({ ...prev, subject: undefined }));
            }}
            hasError={Boolean(errors.subject)}
            disabled={isSubmitting}
          />
        </FormField>

        {/* Section 3: Category and Subcategory */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <FormField
            id="ticket-category"
            label="Category"
            required
            error={errors.category}
          >
            <Select
              id="ticket-category"
              value={formData.category}
              onChange={handleCategoryChange}
              options={categorySelectOptions}
              placeholder="Choose a category"
              hasError={Boolean(errors.category)}
              disabled={isSubmitting}
            />
          </FormField>

          <FormField
            id="ticket-subcategory"
            label="Subcategory"
            required
            error={errors.subcategory}
          >
            <Select
              id="ticket-subcategory"
              value={formData.subcategory}
              onChange={handleSubcategoryChange}
              options={activeSubcategoryOptions.length > 0 ? activeSubcategoryOptions : currentSubcategories}
              placeholder={formData.category ? 'Choose a subcategory' : 'Select category first'}
              hasError={Boolean(errors.subcategory)}
              disabled={!formData.category || isSubmitting}
            />
          </FormField>
        </div>

        {/* Section 4: Priority Level (Compact Horizontal Segmented Control) */}
        <FormField
          id="ticket-priority"
          label="Priority Level"
          required
          error={errors.priority}
          hint={selectedPriorityMeta?.description}
        >
          <div
            role="radiogroup"
            aria-label="Priority Level"
            className="grid grid-cols-2 sm:grid-cols-4 rounded-[6px] border border-gray-200 bg-white overflow-hidden divide-x divide-gray-200 max-sm:divide-y"
          >
            {TICKET_PRIORITIES.map((p, idx) => {
              const isSelected = formData.priority === p.value;

              return (
                <button
                  key={p.value}
                  type="button"
                  role="radio"
                  aria-checked={isSelected}
                  tabIndex={isSelected ? 0 : -1}
                  disabled={isSubmitting}
                  onClick={() => !isSubmitting && handlePrioritySelect(p.value)}
                  onKeyDown={(e) => handlePriorityKeyDown(e, idx)}
                  className={`h-[38px] px-3 text-xs tracking-wide transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#ed1c24] disabled:cursor-not-allowed disabled:opacity-60 ${
                    isSelected
                      ? 'bg-red-50/50 text-[#c1121f] font-semibold shadow-[inset_0_-2px_0_0_#ed1c24]'
                      : 'text-gray-600 hover:bg-gray-50 hover:text-gray-900 font-medium'
                  }`}
                >
                  {p.label}
                </button>
              );
            })}
          </div>
        </FormField>

        {/* Section 5: Description */}
        <FormField
          id="ticket-description"
          label="Description"
          required
          error={errors.description}
        >
          <Textarea
            id="ticket-description"
            rows={5}
            placeholder="Provide a detailed description of the problem..."
            value={formData.description}
            onChange={(e) => {
              setFormData((prev) => ({ ...prev, description: e.target.value }));
              if (errors.description) setErrors((prev) => ({ ...prev, description: undefined }));
            }}
            hasError={Boolean(errors.description)}
            disabled={isSubmitting}
          />
        </FormField>

        {/* Section 6: File Attachments */}
        <FormField
          id="ticket-attachments"
          label="File Attachments (Optional)"
        >
          <FileAttachmentInput
            files={formData.attachments}
            onChange={(files) => setFormData((prev) => ({ ...prev, attachments: files }))}
            disabled={isSubmitting}
          />
        </FormField>

        {/* Form Actions */}
        <div className="pt-5 border-t border-gray-200 flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2.5">
          <Button
            variant="secondary"
            type="button"
            onClick={handleCancelClick}
            disabled={isSubmitting}
            className="w-full sm:w-auto"
          >
            Cancel
          </Button>
          <Button
            variant="primary"
            type="submit"
            isLoading={isSubmitting}
            icon={Send}
            className="w-full sm:w-auto"
          >
            Submit Ticket
          </Button>
        </div>
      </form>

      {/* Confirmation Modal for Cancel Action */}
      <Modal
        isOpen={isCancelModalOpen}
        onClose={() => setIsCancelModalOpen(false)}
        title="Discard Ticket Draft?"
      >
        <div className="space-y-4">
          <div className="flex items-start gap-3">
            <div className="p-2 rounded-full bg-amber-100 text-amber-600 shrink-0">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <p className="text-sm text-gray-600 leading-relaxed">
              You have entered ticket information that has not been submitted. If you discard now, your input will be lost.
            </p>
          </div>

          <div className="flex items-center justify-end gap-3 pt-3 border-t border-gray-100">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setIsCancelModalOpen(false)}
            >
              Continue Editing
            </Button>
            <Button
              variant="danger"
              size="sm"
              onClick={handleConfirmCancel}
            >
              Discard & Leave
            </Button>
          </div>
        </div>
      </Modal>

      {/* Multi-Step Change Password Request Wizard Modal */}
      <Modal
        isOpen={isPasswordWizardOpen}
        onClose={() => setIsPasswordWizardOpen(false)}
        title="Change Password Request Wizard"
        size="md"
      >
        <ChangePasswordRequestWizard
          initialProfile={activeProfile}
          requestSource="Create Ticket Portal"
          storageKey={`linaheim_create_ticket_pwd_wizard_${activeProfile?.id || 'user'}`}
          onTicketCreated={(result) => {
            if (result?.ticket && addTicket) {
              addTicket(result.ticket);
            }
            if (refreshUserTickets) {
              refreshUserTickets();
            }
          }}
          onCancel={() => setIsPasswordWizardOpen(false)}
        />
      </Modal>
    </div>
  );
}
