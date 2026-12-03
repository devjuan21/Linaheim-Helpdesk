import React, { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import { Link } from 'react-router-dom';
import {
  ShieldCheck,
  ArrowLeft,
  ArrowRight,
  Send,
  AlertCircle,
  CheckCircle2,
  RefreshCw,
  Building2,
  Mail,
  User,
  FileText,
  KeyRound,
  Ticket,
  Lock
} from 'lucide-react';
import FormField from '../ui/FormField';
import Input from '../ui/Input';
import Select from '../ui/Select';
import Textarea from '../ui/Textarea';
import Button from '../ui/Button';
import ErrorBoundary from '../ui/ErrorBoundary';
import { DEPARTMENTS } from '../../data/departments';
import { useAuth } from '../../context/useAuth';
import { useHelpdesk } from '../../context/useHelpdesk';
import {
  PASSWORD_REQUEST_TYPES,
  submitPasswordChangeTicket,
  validatePasswordChangeInput,
  fetchActiveDepartments,
} from '../../services/passwordTicketService';

const DEFAULT_STORAGE_KEY = 'linaheim_change_password_wizard_state';

function resolveAuthenticatedProfile(initialProfile, authProfile, helpdeskProfile, authUser) {
  const merged = initialProfile || authProfile || helpdeskProfile || null;
  if (!merged && !authUser) return null;

  const firstName = merged?.firstName || merged?.first_name || '';
  const lastName = merged?.lastName || merged?.last_name || merged?.surname || '';
  const combinedName = `${firstName} ${lastName}`.trim();

  return {
    id: merged?.id || authUser?.id || null,
    name: merged?.fullName || merged?.name || combinedName || '',
    email: merged?.email || authUser?.email || '',
    employeeId: merged?.employeeId || merged?.employee_id || null,
    department:
      merged?.department && merged.department !== 'General'
        ? merged.department
        : merged?.departments?.name || '',
    departmentId: merged?.departmentId || merged?.department_id || null,
  };
}

function loadPersistedWizardState(storageKey, resolvedProfile, requestSource) {
  const isAuth = Boolean(resolvedProfile?.id && resolvedProfile?.email);

  const defaultFormData = {
    fullName: resolvedProfile?.name || '',
    companyEmail: resolvedProfile?.email || '',
    employeeId: resolvedProfile?.employeeId || '',
    department: resolvedProfile?.department || '',
    requestType: 'Password Change Request',
    reason: 'I need assistance changing or resetting my corporate account password.',
    requesterId: resolvedProfile?.id || null,
    departmentId: resolvedProfile?.departmentId || null,
    requestSource: requestSource || 'Helpdesk Portal',
  };

  if (typeof window === 'undefined' || !storageKey) {
    return { currentStep: 1, formData: defaultFormData, submissionResult: null };
  }

  try {
    const raw = window.sessionStorage.getItem(storageKey);
    if (!raw) {
      return { currentStep: 1, formData: defaultFormData, submissionResult: null };
    }
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') {
      return { currentStep: 1, formData: defaultFormData, submissionResult: null };
    }

    const savedStep = Number(parsed.currentStep);
    const validStep = [1, 2, 3, 4].includes(savedStep) ? savedStep : 1;

    // When authenticated, strictly enforce the authenticated employee's identity
    const mergedFormData = {
      ...defaultFormData,
      ...(parsed.formData || {}),
      fullName: isAuth
        ? resolvedProfile.name || parsed.formData?.fullName || ''
        : parsed.formData?.fullName || defaultFormData.fullName,
      companyEmail: isAuth
        ? resolvedProfile.email
        : parsed.formData?.companyEmail || defaultFormData.companyEmail,
      employeeId:
        resolvedProfile?.employeeId ||
        parsed.formData?.employeeId ||
        defaultFormData.employeeId,
      department:
        parsed.formData?.department ||
        resolvedProfile?.department ||
        defaultFormData.department,
      requesterId: resolvedProfile?.id || parsed.formData?.requesterId || null,
      departmentId:
        resolvedProfile?.departmentId || parsed.formData?.departmentId || null,
    };

    return {
      currentStep: validStep,
      formData: mergedFormData,
      submissionResult:
        validStep === 4
          ? parsed.submissionResult || {
              success: true,
              ticketNumber: 'TKT-SUBMITTED',
              message: `Password change request submitted successfully for ${mergedFormData.companyEmail}.`,
            }
          : null,
    };
  } catch {
    return { currentStep: 1, formData: defaultFormData, submissionResult: null };
  }
}

function ChangePasswordRequestWizardInner({
  initialProfile = null,
  requestSource = 'Helpdesk Portal',
  storageKey = DEFAULT_STORAGE_KEY,
  onTicketCreated = null,
  onCancel = null,
  cancelHref = null,
  cancelLabel = 'Cancel',
}) {
  const { user: authUser, profile: authProfile } = useAuth();
  const { userProfile: helpdeskProfile } = useHelpdesk();

  const resolvedProfile = resolveAuthenticatedProfile(
    initialProfile,
    authProfile,
    helpdeskProfile,
    authUser
  );
  const isAuthenticatedAccount = Boolean(resolvedProfile?.id && resolvedProfile?.email);

  // Keep storageKey stable for the lifetime of the mounted wizard so async profile refreshes never shift keys mid-step
  const stableStorageKeyRef = useRef(storageKey || DEFAULT_STORAGE_KEY);
  const activeStorageKey = stableStorageKeyRef.current;

  const initialState = loadPersistedWizardState(
    activeStorageKey,
    resolvedProfile,
    requestSource
  );

  const [currentStep, setCurrentStep] = useState(initialState.currentStep);
  const [formData, setFormData] = useState(initialState.formData);
  const [errors, setErrors] = useState({});
  const [stepErrorBanner, setStepErrorBanner] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submissionResult, setSubmissionResult] = useState(initialState.submissionResult);

  // Live database department loading & safe state management
  const [departmentsList, setDepartmentsList] = useState([]);
  const [isDepartmentsLoading, setIsDepartmentsLoading] = useState(true);
  const [departmentsError, setDepartmentsError] = useState(null);

  const loadDepartments = useCallback(async () => {
    setIsDepartmentsLoading(true);
    setDepartmentsError(null);
    try {
      const { departments, error } = await fetchActiveDepartments();
      if (error) {
        setDepartmentsError('Unable to load corporate departments from server. Standard fallback list is available.');
      }
      setDepartmentsList(departments || []);
    } catch {
      setDepartmentsError('Unable to communicate with departments catalog. Standard fallback list is available.');
      setDepartmentsList([]);
    } finally {
      setIsDepartmentsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadDepartments();
  }, [loadDepartments]);

  const isSubmittingRef = useRef(false);

  const persistWizardStateNow = (nextStep, nextFormData, nextResult) => {
    if (typeof window === 'undefined' || !activeStorageKey) return;
    try {
      window.sessionStorage.setItem(
        activeStorageKey,
        JSON.stringify({
          currentStep: nextStep,
          formData: nextFormData,
          submissionResult: nextStep === 4 ? nextResult : null,
        })
      );
    } catch {
      // Ignore storage quota errors
    }
  };

  // Synchronize authenticated employee profile fields without ever resetting currentStep or user-entered reason
  useEffect(() => {
    if (!resolvedProfile) return;
    setFormData((prev) => {
      const updated = {
        ...prev,
        fullName: isAuthenticatedAccount
          ? resolvedProfile.name || prev.fullName || ''
          : prev.fullName || resolvedProfile.name || '',
        companyEmail: isAuthenticatedAccount
          ? resolvedProfile.email || prev.companyEmail || ''
          : prev.companyEmail || resolvedProfile.email || '',
        employeeId: resolvedProfile.employeeId || prev.employeeId || '',
        department: prev.department || resolvedProfile.department || '',
        requesterId: resolvedProfile.id || prev.requesterId || null,
        departmentId: prev.departmentId || resolvedProfile.departmentId || null,
      };
      return updated;
    });
  }, [
    isAuthenticatedAccount,
    resolvedProfile?.id,
    resolvedProfile?.name,
    resolvedProfile?.email,
    resolvedProfile?.employeeId,
    resolvedProfile?.department,
    resolvedProfile?.departmentId,
  ]);

  // Persist wizard progress to sessionStorage so re-renders or refreshes never reset to Step 1
  useEffect(() => {
    persistWizardStateNow(currentStep, formData, submissionResult);
  }, [currentStep, formData, submissionResult]);

  // Build department options list safely from database with fallback & custom preservation
  const departmentOptions = useMemo(() => {
    let source = [];
    if (Array.isArray(departmentsList) && departmentsList.length > 0) {
      source = departmentsList.map((d) => ({
        value: String(d.id),
        label: d.name,
        id: Number(d.id),
        name: d.name,
      }));
    } else {
      source = DEPARTMENTS.map((name, idx) => ({
        value: String(idx + 1),
        label: name,
        id: idx + 1,
        name: name,
      }));
    }

    const currentName = (formData.department || '').trim();
    const currentId = formData.departmentId ? String(formData.departmentId) : null;

    if (currentName) {
      const exists = source.some(
        (opt) =>
          (opt.name && opt.name.toLowerCase() === currentName.toLowerCase()) ||
          (currentId && String(opt.value) === currentId)
      );
      if (!exists) {
        source.unshift({
          value: currentId || `custom_${currentName}`,
          label: currentName,
          id: currentId ? Number(currentId) : null,
          name: currentName,
        });
      }
    }

    return source;
  }, [departmentsList, formData.department, formData.departmentId]);

  // Safe selected value matching
  const selectedDepartmentValue = useMemo(() => {
    if (formData.departmentId) {
      const matchById = departmentOptions.find(
        (opt) => String(opt.value) === String(formData.departmentId)
      );
      if (matchById) return matchById.value;
    }
    if (formData.department) {
      const cleanTarget = formData.department.trim().toLowerCase();
      const matchByName = departmentOptions.find(
        (opt) => opt.name && opt.name.toLowerCase() === cleanTarget
      );
      if (matchByName) return matchByName.value;
    }
    return '';
  }, [formData.departmentId, formData.department, departmentOptions]);

  // If department name is set from profile but departmentId is missing, resolve it
  useEffect(() => {
    if (!departmentsList.length || !formData.department || formData.departmentId) return;
    const cleanTarget = formData.department.trim().toLowerCase();
    const match = departmentsList.find((d) => d.name && d.name.toLowerCase() === cleanTarget);
    if (match?.id) {
      setFormData((prev) => (prev.departmentId ? prev : { ...prev, departmentId: Number(match.id) }));
    }
  }, [departmentsList, formData.department, formData.departmentId]);

  // Safe department selection handler that updates ID, name, and clears error without page reload
  const handleDepartmentSelect = (selectedVal) => {
    if (!selectedVal) {
      setFormData((prev) => ({
        ...prev,
        department: '',
        departmentId: null,
      }));
      return;
    }

    const matched = departmentOptions.find(
      (opt) =>
        opt &&
        (String(opt.value) === String(selectedVal) ||
          (opt.name && opt.name.toLowerCase() === String(selectedVal).toLowerCase()))
    );

    const resolvedId = matched?.id ? Number(matched.id) : (Number(selectedVal) || null);
    const resolvedName = matched?.name || matched?.label || String(selectedVal);

    setFormData((prev) => ({
      ...prev,
      department: resolvedName,
      departmentId: resolvedId,
    }));

    if (errors.department) {
      setErrors((prev) => ({ ...prev, department: null }));
    }
  };

  const clearPersistedState = () => {
    if (typeof window === 'undefined') return;
    try {
      if (activeStorageKey) window.sessionStorage.removeItem(activeStorageKey);
      if (storageKey && storageKey !== activeStorageKey) {
        window.sessionStorage.removeItem(storageKey);
      }
    } catch {
      // Ignore
    }
  };

  const handleResetWizard = () => {
    clearPersistedState();
    const nextFormData = {
      fullName: resolvedProfile?.name || '',
      companyEmail: resolvedProfile?.email || '',
      employeeId: resolvedProfile?.employeeId || '',
      department: resolvedProfile?.department || '',
      requestType: 'Password Change Request',
      reason: 'I need assistance changing or resetting my corporate account password.',
      requesterId: resolvedProfile?.id || null,
      departmentId: resolvedProfile?.departmentId || null,
      requestSource: requestSource || 'Helpdesk Portal',
    };
    setCurrentStep(1);
    setErrors({});
    setStepErrorBanner(null);
    setSubmissionResult(null);
    setFormData(nextFormData);
  };

  const handleCancelClick = () => {
    clearPersistedState();
    if (onCancel) {
      onCancel();
    }
  };

  const handleChange = (field, value) => {
    // Prevent authenticated End-Users from altering their bound corporate email
    if (isAuthenticatedAccount && field === 'companyEmail') {
      return;
    }
    if (isAuthenticatedAccount && field === 'fullName' && resolvedProfile?.name) {
      return;
    }
    setFormData((prev) => ({ ...prev, [field]: value }));
    if (errors[field]) {
      setErrors((prev) => ({ ...prev, [field]: null }));
    }
    if (stepErrorBanner) {
      setStepErrorBanner(null);
    }
  };

  const handleNextFromStep1 = (e) => {
    if (e) e.preventDefault();
    setStepErrorBanner(null);

    const validation = validatePasswordChangeInput(formData, 1);
    if (!validation.isValid) {
      setErrors(validation.errors);
      return;
    }

    setErrors({});
    persistWizardStateNow(2, formData, null);
    setCurrentStep(2);
  };

  const handleNextFromStep2 = (e) => {
    if (e) e.preventDefault();
    setStepErrorBanner(null);

    const validation = validatePasswordChangeInput(formData, 2);
    if (!validation.isValid) {
      setErrors(validation.errors);
      return;
    }

    setErrors({});
    persistWizardStateNow(3, formData, null);
    setCurrentStep(3);
  };

  const handlePreviousStep = () => {
    if (isSubmitting) return;
    setStepErrorBanner(null);
    setErrors({});
    setCurrentStep((prev) => {
      const next = Math.max(1, prev - 1);
      persistWizardStateNow(next, formData, null);
      return next;
    });
  };

  const handleStep3Submit = async (e) => {
    if (e) e.preventDefault();
    if (isSubmitting || isSubmittingRef.current) return;

    setStepErrorBanner(null);

    // Enforce authenticated account binding if user is logged in
    const submissionPayload = {
      ...formData,
      fullName:
        isAuthenticatedAccount && resolvedProfile?.name
          ? resolvedProfile.name
          : formData.fullName,
      companyEmail:
        isAuthenticatedAccount && resolvedProfile?.email
          ? resolvedProfile.email
          : formData.companyEmail,
      employeeId: resolvedProfile?.employeeId || formData.employeeId || null,
      requesterId: resolvedProfile?.id || formData.requesterId || null,
      departmentId: resolvedProfile?.departmentId || formData.departmentId || null,
      requestSource,
    };

    // Validate all required fields before submission without resetting to Step 1
    const step1Check = validatePasswordChangeInput(submissionPayload, 1);
    const step2Check = validatePasswordChangeInput(submissionPayload, 2);
    const combinedErrors = { ...step1Check.errors, ...step2Check.errors };

    if (Object.keys(combinedErrors).length > 0) {
      setErrors(combinedErrors);
      setStepErrorBanner(
        Object.values(combinedErrors)[0] ||
          'Please verify all required fields before submitting your password change request.'
      );
      return;
    }

    isSubmittingRef.current = true;
    setIsSubmitting(true);

    try {
      const result = await submitPasswordChangeTicket(submissionPayload);

      if (!result || !result.success) {
        // Stay on Step 3, preserve entered values, and show actionable error
        setStepErrorBanner(
          result?.message ||
            'Unable to submit your password change request. Your entries are saved—please try again.'
        );
        if (result?.validationErrors) {
          setErrors(result.validationErrors);
        }
        return;
      }

      // Synchronously persist Step 4 BEFORE state updates & parent callbacks so any parent re-render keeps Step 4
      persistWizardStateNow(4, submissionPayload, result);
      setSubmissionResult(result);
      setCurrentStep(4);

      if (onTicketCreated) {
        onTicketCreated(result);
      }
    } catch (err) {
      setStepErrorBanner(
        err?.message ||
          'An unexpected error occurred while submitting your request. Your entries have been preserved.'
      );
    } finally {
      isSubmittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  const steps = [
    { step: 1, label: '1. Account Details' },
    { step: 2, label: '2. Request Reason' },
    { step: 3, label: '3. Review & Confirm' },
    { step: 4, label: '4. Ticket Created' },
  ];

  return (
    <div className="space-y-5 min-w-0" data-testid="change-password-wizard">
      {/* 4-Step Progress Indicator Bar */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pb-3 border-b border-gray-100">
        {steps.map((item) => {
          const isActive = currentStep === item.step;
          const isDone = currentStep > item.step;
          return (
            <div
              key={item.step}
              className={`px-2.5 py-2 rounded-lg text-center text-[11px] font-bold transition-colors border ${
                isActive
                  ? 'bg-[#ED1C24] text-white border-[#ED1C24] shadow-xs'
                  : isDone
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                  : 'bg-gray-50 text-gray-400 border-gray-200'
              }`}
            >
              {item.label}
            </div>
          );
        })}
      </div>

      {/* Error Banner (Preserves current step and form values) */}
      {stepErrorBanner && (
        <div
          className="p-3.5 rounded-[8px] bg-red-50 border border-red-200 text-red-900 text-xs flex items-start gap-2.5 animate-in fade-in duration-150"
          role="alert"
        >
          <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
          <div className="flex-1 min-w-0">
            <p className="font-bold text-red-950">Unable to Complete Step</p>
            <p className="mt-0.5 leading-relaxed break-words">{stepErrorBanner}</p>
          </div>
        </div>
      )}

      {/* ================= STEP 1: ACCOUNT IDENTIFICATION ================= */}
      {currentStep === 1 && (
        <form onSubmit={handleNextFromStep1} className="space-y-4" noValidate>
          <div className="space-y-1">
            <h3 className="text-sm font-bold text-gray-900 flex items-center gap-1.5">
              <User className="w-4 h-4 text-[#ED1C24]" />
              <span>Step 1: Verify Your Corporate Account Details</span>
            </h3>
            <p className="text-xs text-gray-500">
              {isAuthenticatedAccount
                ? 'Your authenticated employee account details have been retrieved automatically.'
                : 'Confirm your full name, corporate email address, and department so your request is linked to your employee profile.'}
            </p>
          </div>

          {isAuthenticatedAccount && (
            <div className="p-3 bg-emerald-50/70 border border-emerald-200 rounded-[8px] flex items-center justify-between gap-2 text-xs text-emerald-900">
              <div className="flex items-center gap-2 min-w-0">
                <Lock className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                <span className="font-semibold truncate">
                  Authenticated Employee Identity Verified
                </span>
              </div>
              {formData.employeeId && (
                <span className="font-mono font-bold text-[11px] bg-white px-2 py-0.5 rounded border border-emerald-200 text-emerald-800 shrink-0">
                  {formData.employeeId}
                </span>
              )}
            </div>
          )}

          <FormField
            id="wizard-fullName"
            label="Full Name"
            required
            error={errors.fullName}
          >
            <div className="relative">
              <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-gray-400">
                <User className="w-4 h-4" />
              </div>
              <Input
                id="wizard-fullName"
                name="fullName"
                type="text"
                autoComplete="name"
                required
                readOnly={Boolean(isAuthenticatedAccount && resolvedProfile?.name)}
                value={formData.fullName}
                onChange={(e) => handleChange('fullName', e.target.value)}
                placeholder="Enter your full name"
                hasError={Boolean(errors.fullName)}
                className={`pl-9 ${
                  isAuthenticatedAccount && resolvedProfile?.name
                    ? 'bg-gray-50 text-gray-700 cursor-not-allowed'
                    : ''
                }`}
              />
            </div>
          </FormField>

          <FormField
            id="wizard-companyEmail"
            label="Company Email Address"
            required
            error={errors.companyEmail}
          >
            <div className="relative">
              <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-gray-400">
                <Mail className="w-4 h-4" />
              </div>
              <Input
                id="wizard-companyEmail"
                name="companyEmail"
                type="email"
                autoComplete="email"
                required
                readOnly={isAuthenticatedAccount}
                value={formData.companyEmail}
                onChange={(e) => handleChange('companyEmail', e.target.value)}
                placeholder="name@company.com"
                hasError={Boolean(errors.companyEmail)}
                className={`pl-9 ${
                  isAuthenticatedAccount ? 'bg-gray-50 text-gray-700 cursor-not-allowed' : ''
                }`}
              />
            </div>
          </FormField>

          <FormField
            id="wizard-department"
            label="Department"
            required
            error={errors.department}
          >
            <div className="relative">
              <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-gray-400 z-10">
                <Building2 className="w-4 h-4" />
              </div>
              <Select
                id="wizard-department"
                name="department"
                required
                value={selectedDepartmentValue}
                onChange={(e) => handleDepartmentSelect(e.target.value)}
                placeholder={isDepartmentsLoading ? 'Loading corporate departments...' : 'Select Department'}
                options={departmentOptions}
                disabled={isDepartmentsLoading}
                hasError={Boolean(errors.department)}
                className="!pl-9"
              />
            </div>
            {departmentsError && (
              <div className="mt-1.5 flex items-center justify-between text-[11px] text-amber-800 bg-amber-50 px-2.5 py-1.5 rounded-lg border border-amber-200">
                <span className="flex items-center gap-1.5 min-w-0 pr-2">
                  <AlertCircle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                  <span className="truncate">{departmentsError}</span>
                </span>
                <button
                  type="button"
                  onClick={loadDepartments}
                  className="font-semibold underline text-amber-900 hover:text-amber-950 shrink-0 cursor-pointer"
                >
                  Retry
                </button>
              </div>
            )}
          </FormField>

          <div className="pt-3 border-t border-gray-100 flex flex-col-reverse sm:flex-row items-center justify-between gap-3">
            {cancelHref ? (
              <Link
                to={cancelHref}
                onClick={clearPersistedState}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-gray-600 hover:text-gray-900 hover:bg-gray-100 rounded-lg transition-colors"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>{cancelLabel}</span>
              </Link>
            ) : onCancel ? (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={handleCancelClick}
                className="w-full sm:w-auto justify-center"
              >
                {cancelLabel}
              </Button>
            ) : (
              <div />
            )}

            <Button
              type="submit"
              variant="primary"
              size="sm"
              className="w-full sm:w-auto justify-center bg-[#ED1C24] hover:bg-[#C1121F] text-white font-semibold"
            >
              <span>Next: Request Details</span>
              <ArrowRight className="w-3.5 h-3.5 ml-1.5" />
            </Button>
          </div>
        </form>
      )}

      {/* ================= STEP 2: REQUEST DETAILS & REASON ================= */}
      {currentStep === 2 && (
        <form onSubmit={handleNextFromStep2} className="space-y-4" noValidate>
          <div className="space-y-1">
            <h3 className="text-sm font-bold text-gray-900 flex items-center gap-1.5">
              <KeyRound className="w-4 h-4 text-[#ED1C24]" />
              <span>Step 2: Specify Password Request Details</span>
            </h3>
            <p className="text-xs text-gray-500">
              Select the type of password assistance needed and provide brief context for the administrator.
            </p>
          </div>

          <div className="space-y-2">
            <label className="block text-xs font-semibold text-gray-800">
              Request Type <span className="text-[#ED1C24]">*</span>
            </label>
            <div className="space-y-2">
              {PASSWORD_REQUEST_TYPES.map((typeOption) => {
                const isSelected = formData.requestType === typeOption.value;
                return (
                  <label
                    key={typeOption.value}
                    className={`flex items-start gap-3 p-3 rounded-[8px] border cursor-pointer transition-all text-xs ${
                      isSelected
                        ? 'border-[#ED1C24] bg-[#FFF1F2]/60 ring-1 ring-[#ED1C24]'
                        : 'border-gray-200 bg-white hover:bg-gray-50'
                    }`}
                  >
                    <input
                      type="radio"
                      name="requestType"
                      value={typeOption.value}
                      checked={isSelected}
                      onChange={() => handleChange('requestType', typeOption.value)}
                      className="mt-0.5 text-[#ED1C24] focus:ring-[#ED1C24]"
                    />
                    <div>
                      <span className="font-bold text-gray-900 block">{typeOption.label}</span>
                      <span className="text-gray-500 text-[11px]">{typeOption.description}</span>
                    </div>
                  </label>
                );
              })}
            </div>
          </div>

          <FormField
            id="wizard-reason"
            label="Reason for Password Change Request"
            required
            error={errors.reason}
          >
            <div className="relative">
              <div className="absolute top-2.5 left-3 pointer-events-none text-gray-400">
                <FileText className="w-4 h-4" />
              </div>
              <Textarea
                id="wizard-reason"
                name="reason"
                rows={3}
                required
                value={formData.reason}
                onChange={(e) => handleChange('reason', e.target.value)}
                placeholder="Describe why you need a password change or reset..."
                hasError={Boolean(errors.reason)}
                className="pl-9 text-xs"
              />
            </div>
          </FormField>

          <div className="p-3 rounded-lg bg-gray-50 border border-gray-200 text-[11px] text-gray-600">
            <strong>Security Policy:</strong> Never type your current or desired password into this field. Administrators never store plaintext passwords in ticket records.
          </div>

          <div className="pt-3 border-t border-gray-100 flex flex-col-reverse sm:flex-row items-center justify-between gap-3">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={handlePreviousStep}
              className="w-full sm:w-auto justify-center"
            >
              <ArrowLeft className="w-3.5 h-3.5 mr-1.5" />
              <span>Previous</span>
            </Button>

            <Button
              type="submit"
              variant="primary"
              size="sm"
              className="w-full sm:w-auto justify-center bg-[#ED1C24] hover:bg-[#C1121F] text-white font-semibold"
            >
              <span>Next: Review & Confirm</span>
              <ArrowRight className="w-3.5 h-3.5 ml-1.5" />
            </Button>
          </div>
        </form>
      )}

      {/* ================= STEP 3: REVIEW & SUBMIT ================= */}
      {currentStep === 3 && (
        <form onSubmit={handleStep3Submit} className="space-y-4" noValidate>
          <div className="space-y-1">
            <h3 className="text-sm font-bold text-gray-900 flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-[#ED1C24]" />
              <span>Step 3: Review & Submit Password Change Request</span>
            </h3>
            <p className="text-xs text-gray-500">
              Please review your information below and click <strong>Submit Request</strong> to create your official helpdesk ticket.
            </p>
          </div>

          <div className="p-4 bg-gray-50 border border-gray-200 rounded-[8px] space-y-2.5 text-xs">
            <div className="flex flex-col sm:flex-row sm:justify-between gap-1 pb-2 border-b border-gray-200">
              <span className="text-gray-500">Requester Full Name:</span>
              <span className="font-bold text-gray-900 sm:text-right break-words">
                {formData.fullName}
              </span>
            </div>
            <div className="flex flex-col sm:flex-row sm:justify-between gap-1 pb-2 border-b border-gray-200">
              <span className="text-gray-500">Company Email Address:</span>
              <span className="font-semibold text-gray-900 sm:text-right break-all">
                {formData.companyEmail}
              </span>
            </div>
            {formData.employeeId && (
              <div className="flex flex-col sm:flex-row sm:justify-between gap-1 pb-2 border-b border-gray-200">
                <span className="text-gray-500">Employee ID:</span>
                <span className="font-mono font-semibold text-gray-900 sm:text-right">
                  {formData.employeeId}
                </span>
              </div>
            )}
            <div className="flex flex-col sm:flex-row sm:justify-between gap-1 pb-2 border-b border-gray-200">
              <span className="text-gray-500">Department:</span>
              <span className="font-semibold text-gray-900 sm:text-right">
                {formData.department}
              </span>
            </div>
            <div className="flex flex-col sm:flex-row sm:justify-between gap-1 pb-2 border-b border-gray-200">
              <span className="text-gray-500">Ticket Category:</span>
              <span className="font-semibold text-gray-900 sm:text-right">
                Account/Access • Password or Login Issue
              </span>
            </div>
            <div className="flex flex-col sm:flex-row sm:justify-between gap-1 pb-2 border-b border-gray-200">
              <span className="text-gray-500">Request Classification:</span>
              <span className="font-semibold text-[#C1121F] sm:text-right">
                {formData.requestType}
              </span>
            </div>
            <div className="pt-1 space-y-1">
              <span className="text-gray-500 block">Reason / Context:</span>
              <p className="p-2.5 bg-white border border-gray-200 rounded-lg text-gray-800 whitespace-pre-wrap break-words">
                {formData.reason}
              </p>
            </div>
          </div>

          <div className="pt-3 border-t border-gray-100 flex flex-col-reverse sm:flex-row items-center justify-between gap-3">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={isSubmitting}
              onClick={handlePreviousStep}
              className="w-full sm:w-auto justify-center"
            >
              <ArrowLeft className="w-3.5 h-3.5 mr-1.5" />
              <span>Previous</span>
            </Button>

            <Button
              type="submit"
              variant="primary"
              size="sm"
              disabled={isSubmitting}
              className="w-full sm:w-auto justify-center bg-[#ED1C24] hover:bg-[#C1121F] text-white font-semibold"
            >
              {isSubmitting ? (
                <>
                  <RefreshCw className="w-3.5 h-3.5 animate-spin mr-1.5" />
                  <span>Submitting Request...</span>
                </>
              ) : (
                <>
                  <Send className="w-3.5 h-3.5 mr-1.5" />
                  <span>Submit Request</span>
                </>
              )}
            </Button>
          </div>
        </form>
      )}

      {/* ================= STEP 4: REQUEST COMPLETED ================= */}
      {currentStep === 4 && (
        <div className="space-y-4 animate-in fade-in duration-200" role="status">
          <div className="p-5 bg-emerald-50 border border-emerald-200 rounded-[8px] text-center space-y-2">
            <CheckCircle2 className="w-10 h-10 text-emerald-600 mx-auto" />
            <h3 className="text-base font-bold text-emerald-950">
              Ticket #{submissionResult?.ticketNumber || 'TKT-SUBMITTED'} Created Successfully
            </h3>
            <p className="text-xs text-emerald-800 max-w-md mx-auto leading-relaxed">
              {submissionResult?.message ||
                `Password change request submitted successfully for ${formData.companyEmail}.`}
            </p>
          </div>

          <div className="p-4 bg-gray-50 border border-gray-200 rounded-[8px] space-y-2 text-xs">
            <div className="flex justify-between gap-2">
              <span className="text-gray-500">Ticket Reference:</span>
              <span className="font-mono font-bold text-gray-900">
                {submissionResult?.ticketNumber || 'TKT-SUBMITTED'}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-gray-500">Subject:</span>
              <span className="font-semibold text-gray-900">Password Change Request</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-gray-500">Requester:</span>
              <span className="font-semibold text-gray-900 text-right break-all">
                {formData.fullName} ({formData.companyEmail})
              </span>
            </div>
            {formData.employeeId && (
              <div className="flex justify-between gap-2">
                <span className="text-gray-500">Employee ID:</span>
                <span className="font-mono font-semibold text-gray-900">
                  {formData.employeeId}
                </span>
              </div>
            )}
            <div className="flex justify-between gap-2">
              <span className="text-gray-500">Department:</span>
              <span className="font-semibold text-gray-900">{formData.department}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-gray-500">Current Status:</span>
              <span className="px-2 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200 font-bold text-[10px]">
                New • Pending Admin Review
              </span>
            </div>
          </div>

          <div className="pt-3 border-t border-gray-100 flex flex-wrap items-center justify-between gap-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={handleResetWizard}
            >
              Submit Another Request
            </Button>

            <div className="flex items-center gap-2">
              {isAuthenticatedAccount && (
                <Link
                  to="/my-tickets"
                  onClick={clearPersistedState}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-[#ED1C24] hover:bg-[#C1121F] text-white transition-colors"
                >
                  <Ticket className="w-3.5 h-3.5" />
                  <span>View in My Tickets</span>
                </Link>
              )}

              {cancelHref && (
                <Link
                  to={cancelHref}
                  onClick={clearPersistedState}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold border border-gray-300 text-gray-700 hover:bg-gray-100 transition-colors"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>{cancelLabel}</span>
                </Link>
              )}

              {onCancel && (
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  onClick={handleCancelClick}
                  className="bg-gray-900 hover:bg-gray-800 text-white"
                >
                  Done & Close
                </Button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function ChangePasswordRequestWizard(props) {
  return (
    <ErrorBoundary
      title="Password Change Wizard Error"
      message="The password reset request form encountered an unexpected display issue. Your entries have been preserved."
    >
      <ChangePasswordRequestWizardInner {...props} />
    </ErrorBoundary>
  );
}
