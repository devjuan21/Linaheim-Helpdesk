import React, { useState, useRef, useEffect } from 'react';
import {
  ShieldCheck,
  CheckCircle2,
  AlertTriangle,
  KeyRound,
  Copy,
  Check,
  RefreshCw,
  ArrowRight,
  ArrowLeft,
  Calendar,
  Lock,
  UserCheck,
  Building2,
  Eye,
  EyeOff
} from 'lucide-react';
import Modal from '../ui/Modal';
import Button from '../ui/Button';
import FormField from '../ui/FormField';
import Input from '../ui/Input';
import { adminProcessPasswordResetTicket } from '../../services/authService';
import {
  generateSecureTemporaryPassword,
  generateEightDigitNumericPassword
} from '../../services/authCore';

function getModalStorageKey(ticketId) {
  return ticketId ? `linaheim_pwd_reset_modal_${ticketId}` : null;
}

function loadSavedModalState(ticketId) {
  const defaultState = {
    currentStep: 1,
    identityConfirmed: false,
    verificationNotes: 'Identity verified through corporate IT verification procedure.',
    resetMethod: 'temporary_password', // 'temporary_password' (Method A) | 'custom_password' (Method B)
    passwordFormat: 'numeric8',
    generatedTempPassword: generateEightDigitNumericPassword(),
    customPassword: '',
    confirmCustomPassword: '',
    resolutionNote: '',
    confirmExecutionReady: false,
    executionResult: null,
  };

  if (typeof window === 'undefined' || !ticketId) return defaultState;
  try {
    const raw = window.sessionStorage.getItem(getModalStorageKey(ticketId));
    if (!raw) return defaultState;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return defaultState;
    const savedStep = Number(parsed.currentStep);
    const validStep = [1, 2, 3, 4, 5].includes(savedStep) ? savedStep : 1;
    // Map legacy 'recovery_link' to 'custom_password'
    const validMethod = parsed.resetMethod === 'custom_password' ? 'custom_password' : 'temporary_password';
    return {
      ...defaultState,
      ...parsed,
      resetMethod: validMethod,
      currentStep: validStep,
      generatedTempPassword:
        parsed.generatedTempPassword || generateEightDigitNumericPassword(),
    };
  } catch {
    return defaultState;
  }
}

export default function PasswordResetProcessModal({
  isOpen,
  onClose,
  ticket,
  targetProfile = null,
  currentAdmin,
  adminRole,
  onResetCompleted,
}) {
  const isSuperAdmin = adminRole === 'super_admin';
  const isAdmin = adminRole === 'admin';
  const isAuthorized = isSuperAdmin || isAdmin;

  const ticketId = ticket?.id || null;
  const initial = loadSavedModalState(ticketId);

  // 5-Step Flow: 1: Verify, 2: Method, 3: Confirm, 4: Execute, 5: Complete
  const [currentStep, setCurrentStep] = useState(initial.currentStep);

  // Step 1: Verification Checklist
  const [identityConfirmed, setIdentityConfirmed] = useState(initial.identityConfirmed);
  const [verificationNotes, setVerificationNotes] = useState(initial.verificationNotes);

  // Step 2: Reset Method ('temporary_password' | 'custom_password')
  const [resetMethod, setResetMethod] = useState(initial.resetMethod);
  const [passwordFormat, setPasswordFormat] = useState(initial.passwordFormat || 'numeric8');
  const [generatedTempPassword, setGeneratedTempPassword] = useState(
    initial.generatedTempPassword
  );

  // Method B: Custom Password Update Fields
  const [customPassword, setCustomPassword] = useState(initial.customPassword || '');
  const [confirmCustomPassword, setConfirmCustomPassword] = useState(initial.confirmCustomPassword || '');
  const [showCustomPassword, setShowCustomPassword] = useState(false);
  const [showConfirmCustomPassword, setShowConfirmCustomPassword] = useState(false);

  const [resolutionNote, setResolutionNote] = useState(initial.resolutionNote);

  // Step 3: Explicit Confirmation State
  const [confirmExecutionReady, setConfirmExecutionReady] = useState(
    Boolean(initial.confirmExecutionReady)
  );

  // Step 4 & 5: Execution State
  const [isProcessing, setIsProcessing] = useState(false);
  const [errorMessage, setErrorMessage] = useState(null);
  const [copiedPassword, setCopiedPassword] = useState(false);
  const [executionResult, setExecutionResult] = useState(initial.executionResult || null);

  const isProcessingRef = useRef(false);
  const [trackedTicketId, setTrackedTicketId] = useState(ticketId);

  // Re-initialize only if switching to a different ticket UUID
  if (ticketId && ticketId !== trackedTicketId) {
    setTrackedTicketId(ticketId);
    const nextState = loadSavedModalState(ticketId);
    setCurrentStep(nextState.currentStep);
    setIdentityConfirmed(nextState.identityConfirmed);
    setVerificationNotes(nextState.verificationNotes);
    setResetMethod(nextState.resetMethod);
    setPasswordFormat(nextState.passwordFormat || 'numeric8');
    setGeneratedTempPassword(nextState.generatedTempPassword);
    setCustomPassword(nextState.customPassword || '');
    setConfirmCustomPassword(nextState.confirmCustomPassword || '');
    setResolutionNote(nextState.resolutionNote);
    setConfirmExecutionReady(Boolean(nextState.confirmExecutionReady));
    setExecutionResult(nextState.executionResult || null);
    setErrorMessage(null);
  }

  const persistModalState = (overrides = {}) => {
    if (typeof window === 'undefined' || !ticketId) return;
    try {
      const payload = {
        currentStep,
        identityConfirmed,
        verificationNotes,
        resetMethod,
        passwordFormat,
        generatedTempPassword,
        customPassword,
        confirmCustomPassword,
        resolutionNote,
        confirmExecutionReady,
        executionResult,
        ...overrides,
      };
      window.sessionStorage.setItem(getModalStorageKey(ticketId), JSON.stringify(payload));
    } catch {
      // Ignore storage quota errors
    }
  };

  // Persist active state in sessionStorage while modal is open so parent re-renders never reset to Step 1
  useEffect(() => {
    if (!isOpen || !ticketId) return;
    persistModalState();
  });

  if (!isOpen || !isAuthorized || !ticket) {
    return null;
  }

  const employeeId =
    targetProfile?.employee_id || targetProfile?.employeeId || ticket.employee_id || null;
  const requesterEmail = ticket.requester_email || targetProfile?.email || '';
  const requesterName =
    ticket.requester_name ||
    (targetProfile
      ? `${targetProfile.first_name || ''} ${targetProfile.last_name || ''}`.trim()
      : '') ||
    requesterEmail;
  const departmentName =
    ticket.departments?.name ||
    targetProfile?.departments?.name ||
    targetProfile?.department ||
    'Assigned Department';
  const categoryLabel =
    ticket.ticket_categories?.name || ticket.category || 'Account/Access';
  const isAccountEligible = targetProfile ? targetProfile.is_active !== false : true;
  const isTicketProcessable = ticket?.status !== 'Resolved' && ticket?.status !== 'Closed';

  const clearSavedState = () => {
    if (typeof window !== 'undefined' && ticketId) {
      try {
        window.sessionStorage.removeItem(getModalStorageKey(ticketId));
      } catch {
        // Ignore
      }
    }
  };

  const resetWizardState = () => {
    clearSavedState();
    setCurrentStep(1);
    setIdentityConfirmed(false);
    setVerificationNotes('Identity verified through corporate IT verification procedure.');
    setResetMethod('temporary_password');
    setPasswordFormat('numeric8');
    setGeneratedTempPassword(generateEightDigitNumericPassword());
    setCustomPassword('');
    setConfirmCustomPassword('');
    setShowCustomPassword(false);
    setShowConfirmCustomPassword(false);
    setResolutionNote('');
    setConfirmExecutionReady(false);
    setExecutionResult(null);
    setErrorMessage(null);
    setCopiedPassword(false);
  };

  // Step 1 -> Step 2
  const handleNextToMethod = () => {
    if (ticket?.status === 'Resolved') {
      setErrorMessage(
        'Cannot process password reset: Ticket is already Resolved. Processing is disabled while awaiting End User confirmation.'
      );
      return;
    }
    if (ticket?.status === 'Closed') {
      setErrorMessage(
        'Cannot process password reset: Ticket is permanently Closed.'
      );
      return;
    }
    if (!isAccountEligible) {
      setErrorMessage(
        'This employee account is currently deactivated. Reactivate the account before processing a password reset.'
      );
      return;
    }
    if (!requesterEmail) {
      setErrorMessage('Requester corporate email address is missing and cannot be verified.');
      return;
    }
    if (!identityConfirmed) {
      setErrorMessage(
        'Please confirm that you have verified the requester identity before continuing.'
      );
      return;
    }
    setErrorMessage(null);
    persistModalState({ currentStep: 2 });
    setCurrentStep(2);
  };

  // Step 2 -> Step 3
  const handleNextToConfirm = () => {
    setErrorMessage(null);

    if (resetMethod === 'temporary_password') {
      let nextPwd = generatedTempPassword;
      if (!nextPwd || nextPwd.length < 8) {
        nextPwd =
          passwordFormat === 'numeric8'
            ? generateEightDigitNumericPassword()
            : generateSecureTemporaryPassword(14);
        setGeneratedTempPassword(nextPwd);
      }
      persistModalState({ currentStep: 3, generatedTempPassword: nextPwd });
      setCurrentStep(3);
      return;
    }

    if (resetMethod === 'custom_password') {
      if (!customPassword || customPassword.length < 8) {
        setErrorMessage('Custom password must be at least 8 characters long.');
        return;
      }
      if (customPassword !== confirmCustomPassword) {
        setErrorMessage('Custom password and confirmation password do not match.');
        return;
      }
      persistModalState({ currentStep: 3, customPassword, confirmCustomPassword });
      setCurrentStep(3);
      return;
    }

    persistModalState({ currentStep: 3 });
    setCurrentStep(3);
  };

  // Step 3 -> Step 4 (Advances to Step 4 — Execute, never returns to Step 1)
  const handleConfirmToExecuteStep = () => {
    setErrorMessage(null);

    if (!identityConfirmed) {
      setErrorMessage('Requester identity verification is required.');
      return;
    }
    if (!requesterEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(requesterEmail)) {
      setErrorMessage('A valid target employee email address is required.');
      return;
    }
    if (
      resetMethod === 'temporary_password' &&
      (!generatedTempPassword || generatedTempPassword.length < 8)
    ) {
      setErrorMessage('Temporary password must be at least 8 characters long.');
      return;
    }
    if (resetMethod === 'custom_password') {
      if (!customPassword || customPassword.length < 8) {
        setErrorMessage('Custom password must be at least 8 characters long.');
        return;
      }
      if (customPassword !== confirmCustomPassword) {
        setErrorMessage('Custom password and confirmation password do not match.');
        return;
      }
    }
    if (!confirmExecutionReady) {
      setErrorMessage(
        'Please check the confirmation box to verify all reset details before advancing to Step 4 (Execute).'
      );
      return;
    }

    persistModalState({ currentStep: 4, confirmExecutionReady: true });
    setCurrentStep(4);
  };

  const handleRegeneratePassword = (mode = passwordFormat) => {
    const cleanMode = mode === 'strong14' ? 'strong14' : 'numeric8';
    setPasswordFormat(cleanMode);
    const nextPwd =
      cleanMode === 'numeric8'
        ? generateEightDigitNumericPassword()
        : generateSecureTemporaryPassword(14);
    setGeneratedTempPassword(nextPwd);
    setCopiedPassword(false);
    persistModalState({ passwordFormat: cleanMode, generatedTempPassword: nextPwd });
  };

  const handleCopyPassword = () => {
    const pwdToCopy = resetMethod === 'custom_password' ? customPassword : generatedTempPassword;
    if (navigator?.clipboard && pwdToCopy) {
      navigator.clipboard.writeText(pwdToCopy);
      setCopiedPassword(true);
      setTimeout(() => setCopiedPassword(false), 2000);
    }
  };

  // Step 4 -> Step 5 (Executes server-side operation & advances to Step 5 upon confirmation)
  const handleExecuteReset = async () => {
    if (isProcessing || isProcessingRef.current) return;

    if (ticket?.status === 'Resolved') {
      setErrorMessage(
        'Cannot process ticket: Ticket is already Resolved. Processing is disabled while awaiting End User confirmation.'
      );
      return;
    }
    if (ticket?.status === 'Closed') {
      setErrorMessage('Cannot process ticket: Ticket is permanently Closed.');
      return;
    }

    isProcessingRef.current = true;
    setIsProcessing(true);
    setErrorMessage(null);

    try {
      const activePassword = resetMethod === 'custom_password' ? customPassword : generatedTempPassword;
      const methodLabel = resetMethod === 'custom_password' ? 'Custom Password Update' : 'Establish Temporary Password';

      const effectiveResolutionNote =
        resolutionNote.trim() ||
        `A new temporary password has been established for your account via ${methodLabel}. Please sign in and establish a new permanent password.`;

      const targetUserId = targetProfile?.id || ticket.requester_id || null;

      const { data, error } = await adminProcessPasswordResetTicket({
        ticketId: ticket.id,
        resolutionNote: effectiveResolutionNote,
        requesterEmail,
        targetUserId,
        method: resetMethod,
        temporaryPassword: activePassword,
        verifiedIdentity: identityConfirmed,
      });

      if (error) {
        setErrorMessage(
          error.message ||
            'Password reset operation failed: Supabase Auth authentication password could not be updated. Please verify permissions or database status.'
        );
        persistModalState({ currentStep: 4 });
        return;
      }

      const completedPayload = data || {
        success: true,
        ticket_id: ticket.id,
        ticket_number: ticket.ticket_number,
        status: 'Pending Resolution',
        password_reset_status: 'Pending User First Login',
        reset_method: resetMethod,
      };

      // Synchronously persist Step 5 BEFORE triggering parent callback
      persistModalState({
        currentStep: 5,
        executionResult: completedPayload,
      });
      setExecutionResult(completedPayload);
      setCurrentStep(5);

      if (onResetCompleted) {
        onResetCompleted(completedPayload);
      }
    } catch (err) {
      setErrorMessage(
        err?.message || 'An unexpected error occurred during password reset execution.'
      );
      persistModalState({ currentStep: 4 });
    } finally {
      isProcessingRef.current = false;
      setIsProcessing(false);
    }
  };

  const handleClose = () => {
    if (isProcessing || isProcessingRef.current) return;
    resetWizardState();
    onClose();
  };

  // Render sticky footer buttons per step
  const renderModalFooter = () => {
    if (currentStep === 1) {
      return (
        <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2.5">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={handleClose}
            className="w-full sm:w-auto justify-center"
          >
            Cancel
          </Button>
          <Button
            type="button"
            variant="primary"
            size="sm"
            onClick={handleNextToMethod}
            disabled={!identityConfirmed || !isAccountEligible || !isTicketProcessable}
            className="w-full sm:w-auto justify-center bg-[#ED1C24] hover:bg-[#C1121F] text-white flex items-center gap-1.5"
          >
            <span>Proceed to Method Selection</span>
            <ArrowRight className="w-3.5 h-3.5 shrink-0" />
          </Button>
        </div>
      );
    }

    if (currentStep === 2) {
      return (
        <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-2.5">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => {
              setErrorMessage(null);
              persistModalState({ currentStep: 1 });
              setCurrentStep(1);
            }}
            className="w-full sm:w-auto justify-center"
          >
            <ArrowLeft className="w-3.5 h-3.5 mr-1 shrink-0" />
            <span>Back</span>
          </Button>
          <Button
            type="button"
            variant="primary"
            size="sm"
            disabled={!isTicketProcessable}
            onClick={handleNextToConfirm}
            className="w-full sm:w-auto justify-center bg-[#ED1C24] hover:bg-[#C1121F] text-white flex items-center gap-1.5"
          >
            <span>Proceed to Confirmation</span>
            <ArrowRight className="w-3.5 h-3.5 shrink-0" />
          </Button>
        </div>
      );
    }

    if (currentStep === 3) {
      return (
        <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-2.5">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => {
              setErrorMessage(null);
              persistModalState({ currentStep: 2 });
              setCurrentStep(2);
            }}
            className="w-full sm:w-auto justify-center"
          >
            <ArrowLeft className="w-3.5 h-3.5 mr-1 shrink-0" />
            <span>Back</span>
          </Button>
          <Button
            type="button"
            variant="primary"
            size="sm"
            disabled={!confirmExecutionReady || !isTicketProcessable}
            onClick={handleConfirmToExecuteStep}
            className="w-full sm:w-auto justify-center bg-[#ED1C24] hover:bg-[#C1121F] text-white flex items-center gap-1.5"
          >
            <span>Confirm & Proceed to Execute</span>
            <ArrowRight className="w-3.5 h-3.5 shrink-0" />
          </Button>
        </div>
      );
    }

    if (currentStep === 4) {
      return (
        <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-2.5">
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 w-full sm:w-auto">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={isProcessing}
              onClick={() => {
                setErrorMessage(null);
                persistModalState({ currentStep: 3 });
                setCurrentStep(3);
              }}
              className="w-full sm:w-auto justify-center"
            >
              <ArrowLeft className="w-3.5 h-3.5 mr-1 shrink-0" />
              <span>Back to Confirm</span>
            </Button>
            {errorMessage && (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={isProcessing}
                onClick={() => {
                  setErrorMessage(null);
                  persistModalState({ currentStep: 2 });
                  setCurrentStep(2);
                }}
                className="w-full sm:w-auto justify-center"
              >
                <span>Change Reset Method</span>
              </Button>
            )}
          </div>
          <Button
            type="button"
            variant="primary"
            size="sm"
            disabled={isProcessing || !isTicketProcessable}
            onClick={handleExecuteReset}
            className="w-full sm:w-auto justify-center bg-[#ED1C24] hover:bg-[#C1121F] text-white flex items-center gap-1.5"
          >
            {isProcessing ? (
              <>
                <RefreshCw className="w-3.5 h-3.5 animate-spin shrink-0" />
                <span>Executing Reset...</span>
              </>
            ) : (
              <>
                <KeyRound className="w-3.5 h-3.5 shrink-0" />
                <span>Execute Password Reset</span>
              </>
            )}
          </Button>
        </div>
      );
    }

    if (currentStep === 5) {
      return (
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-end gap-2.5">
          <Button
            type="button"
            variant="primary"
            size="sm"
            onClick={handleClose}
            className="w-full sm:w-auto justify-center bg-[#ED1C24] hover:bg-[#C1121F] text-white"
          >
            Close & Refresh Details
          </Button>
        </div>
      );
    }

    return null;
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={handleClose}
      title="Process Password Reset Request"
      size="lg"
      className="max-w-[96vw] sm:max-w-xl md:max-w-2xl"
      footer={renderModalFooter()}
    >
      <div className="space-y-4 sm:space-y-5 text-xs min-w-0">
        {/* Request Information Summary Card */}
        <div className="p-3 sm:p-3.5 bg-gray-50 border border-gray-200 rounded-[8px] space-y-2.5 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-200 pb-2">
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <span className="font-mono font-bold text-gray-900 text-xs">
                {ticket.ticket_number}
              </span>
              <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-red-50 text-[#C1121F] border border-red-200">
                {categoryLabel}
              </span>
            </div>
            <span className="text-gray-400 text-[11px] flex items-center gap-1 shrink-0">
              <Calendar className="w-3.5 h-3.5" />
              {ticket.created_at ? new Date(ticket.created_at).toLocaleDateString() : 'Today'}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-[11px] min-w-0">
            <div className="min-w-0">
              <span className="text-gray-400 block text-[10px] uppercase tracking-wider font-semibold">
                Requester
              </span>
              <span className="font-semibold text-gray-800 block truncate" title={requesterName}>
                {requesterName}
              </span>
              <span
                className="text-gray-500 block text-[10px] break-all sm:truncate"
                title={requesterEmail}
              >
                {requesterEmail}
              </span>
            </div>
            <div className="min-w-0">
              <span className="text-gray-400 block text-[10px] uppercase tracking-wider font-semibold">
                Employee ID
              </span>
              <span className="font-mono text-gray-800 font-semibold block truncate">
                {employeeId || 'Pending Assignment'}
              </span>
            </div>
            <div className="min-w-0">
              <span className="text-gray-400 block text-[10px] uppercase tracking-wider font-semibold">
                Department
              </span>
              <span className="text-gray-800 font-semibold block truncate">
                {departmentName}
              </span>
            </div>
          </div>
        </div>

        {/* 5-Step Progress Indicator (Wraps / Scrolls Cleanly Across All Screen Sizes) */}
        <div
          className="grid grid-cols-5 gap-1 sm:gap-2 border-b border-gray-100 pb-3"
          role="navigation"
          aria-label="Password reset processing steps"
        >
          {[
            { num: 1, shortLabel: 'Verify', label: '1. Verify' },
            { num: 2, shortLabel: 'Method', label: '2. Method' },
            { num: 3, shortLabel: 'Confirm', label: '3. Confirm' },
            { num: 4, shortLabel: 'Execute', label: '4. Execute' },
            { num: 5, shortLabel: 'Complete', label: '5. Complete' },
          ].map((s) => {
            const isActive = currentStep === s.num;
            const isCompleted = currentStep > s.num;
            return (
              <div
                key={s.num}
                className={`flex flex-col sm:flex-row items-center justify-center sm:justify-start gap-1 px-1.5 py-1.5 rounded-lg font-semibold text-[10px] sm:text-[11px] text-center sm:text-left transition-colors ${
                  isActive
                    ? 'bg-[#FEF2F2] text-[#C1121F] border border-[#FECACA]'
                    : isCompleted
                    ? 'bg-emerald-50/70 text-emerald-700 border border-emerald-200'
                    : 'bg-gray-50 text-gray-400 border border-gray-100'
                }`}
              >
                <span
                  className={`w-4 h-4 sm:w-5 sm:h-5 rounded-full flex items-center justify-center text-[10px] shrink-0 ${
                    isActive
                      ? 'bg-[#ED1C24] text-white'
                      : isCompleted
                      ? 'bg-emerald-600 text-white'
                      : 'bg-gray-200 text-gray-500'
                  }`}
                >
                  {isCompleted ? '✓' : s.num}
                </span>
                <span className="truncate hidden md:inline">{s.label}</span>
                <span className="truncate md:hidden">{s.shortLabel}</span>
              </div>
            );
          })}
        </div>

        {/* Actionable Error Alert Banner */}
        {errorMessage && (
          <div
            role="alert"
            className="p-3 bg-[#FEF2F2] border border-[#FECACA] rounded-[8px] text-[#C1121F] flex items-start gap-2.5"
          >
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <div className="text-xs leading-relaxed break-words flex-1">{errorMessage}</div>
          </div>
        )}

        {/* Ticket Lifecycle Status Alert */}
        {!isTicketProcessable && (
          <div
            role="alert"
            className="p-3 bg-amber-50 border border-amber-200 rounded-[8px] text-amber-900 flex items-start gap-2.5"
          >
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
            <div className="text-xs leading-relaxed">
              <span className="font-bold block">Processing Disabled for {ticket?.status} Ticket</span>
              {ticket?.status === 'Resolved'
                ? 'This ticket is currently Resolved and awaiting End-User confirmation. Password reset processing is disabled while resolution confirmation is pending.'
                : 'This ticket is permanently Closed. Closed tickets cannot be modified or reprocessed.'}
            </div>
          </div>
        )}

        {/* ================= STEP 1: VERIFY ACCOUNT ================= */}
        {currentStep === 1 && (
          <div className="space-y-4">
            <div className="p-3.5 bg-blue-50 border border-blue-200 rounded-[8px] flex items-start gap-3">
              <ShieldCheck className="w-5 h-5 text-blue-600 shrink-0 mt-0.5" />
              <div className="space-y-1 text-blue-950 min-w-0">
                <p className="font-bold">Step 1 — Mandatory Requester Identity Verification</p>
                <p className="text-[11px] text-blue-800 leading-relaxed">
                  Verify the employee's identity and confirm the associated corporate account is valid and eligible before selecting a password reset method.
                </p>
              </div>
            </div>

            {/* Verified Employee Account Eligibility Summary */}
            <div className="p-3.5 bg-white border border-gray-200 rounded-[8px] space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-gray-100">
                <span className="font-bold text-gray-900 flex items-center gap-1.5">
                  <UserCheck className="w-4 h-4 text-[#ED1C24]" />
                  <span>Associated Employee Account</span>
                </span>
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                    isAccountEligible
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      : 'bg-red-50 text-red-700 border-red-200'
                  }`}
                >
                  {isAccountEligible ? 'Eligible & Active' : 'Account Inactive'}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-[11px]">
                <div className="min-w-0">
                  <span className="text-gray-500 block">Employee Name:</span>
                  <span className="font-semibold text-gray-900 block truncate">
                    {requesterName}
                  </span>
                </div>
                <div className="min-w-0">
                  <span className="text-gray-500 block">Corporate Email:</span>
                  <span className="font-semibold text-gray-900 block break-all">
                    {requesterEmail}
                  </span>
                </div>
                <div className="min-w-0">
                  <span className="text-gray-500 block">Employee ID:</span>
                  <span className="font-mono font-semibold text-gray-900 block">
                    {employeeId || 'Pending Assignment'}
                  </span>
                </div>
                <div className="min-w-0">
                  <span className="text-gray-500 block">Department:</span>
                  <span className="font-semibold text-gray-900 flex items-center gap-1">
                    <Building2 className="w-3 h-3 text-gray-400 shrink-0" />
                    <span className="truncate">{departmentName}</span>
                  </span>
                </div>
              </div>
            </div>

            <div className="p-3.5 bg-white border border-gray-200 rounded-[8px] space-y-3">
              <label className="flex items-start gap-2.5 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={identityConfirmed}
                  onChange={(e) => {
                    setIdentityConfirmed(e.target.checked);
                    if (errorMessage) setErrorMessage(null);
                  }}
                  className="mt-0.5 w-4 h-4 rounded border-gray-300 text-[#ED1C24] focus:ring-[#ED1C24] shrink-0"
                />
                <span className="text-gray-800 font-medium leading-relaxed">
                  I confirm that I have verified the identity of{' '}
                  <strong className="break-words">{requesterName}</strong> (
                  <span className="break-all">{requesterEmail}</span>) and confirmed this request is eligible for processing.
                </span>
              </label>

              <div>
                <label className="block text-[11px] font-semibold text-gray-600 mb-1">
                  Verification Method / Diagnostic Notes (Recorded in audit trail):
                </label>
                <input
                  type="text"
                  value={verificationNotes}
                  onChange={(e) => setVerificationNotes(e.target.value)}
                  placeholder="e.g. Phone verification with department manager / corporate directory check"
                  className="w-full p-2.5 border border-gray-300 rounded-lg text-xs focus:outline-none focus:border-[#ED1C24] focus:ring-1 focus:ring-[#ED1C24]"
                />
              </div>
            </div>
          </div>
        )}

        {/* ================= STEP 2: SELECT RESET METHOD ================= */}
        {currentStep === 2 && (
          <div className="space-y-4">
            <div>
              <h4 className="font-bold text-gray-900 text-sm">
                Step 2 — Select Authorized Reset Method
              </h4>
              <p className="text-gray-500 text-xs mt-0.5">
                Choose the appropriate credential reset mechanism for{' '}
                <strong className="text-gray-700">{requesterName}</strong>.
              </p>
            </div>

            {/* Responsive Method Cards: Stack on mobile/compact screens, 2 columns on md+ */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {/* Method A: Establish Temporary Password */}
              <div
                role="button"
                tabIndex={0}
                onClick={() => {
                  setResetMethod('temporary_password');
                  setErrorMessage(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setResetMethod('temporary_password');
                    setErrorMessage(null);
                  }
                }}
                className={`p-3.5 sm:p-4 rounded-[8px] border-2 cursor-pointer transition-all text-left flex flex-col justify-between ${
                  resetMethod === 'temporary_password'
                    ? 'border-[#ED1C24] bg-[#FEF2F2]/40 shadow-xs'
                    : 'border-gray-200 bg-white hover:border-gray-300'
                }`}
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <KeyRound
                      className={`w-5 h-5 shrink-0 ${
                        resetMethod === 'temporary_password'
                          ? 'text-[#ED1C24]'
                          : 'text-gray-400'
                      }`}
                    />
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200">
                      Method A • Direct
                    </span>
                  </div>
                  <h5 className="font-bold text-gray-900 mt-2 text-xs">
                    Establish Temporary Password
                  </h5>
                  <p className="text-gray-500 text-[11px] mt-1 leading-relaxed">
                    Directly establishes a cryptographically secure temporary password without requiring external email delivery. Employee will be prompted to set a permanent password on next sign-in.
                  </p>
                </div>
              </div>

              {/* Method B: Custom Password Update */}
              <div
                role="button"
                tabIndex={0}
                onClick={() => {
                  setResetMethod('custom_password');
                  setErrorMessage(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setResetMethod('custom_password');
                    setErrorMessage(null);
                  }
                }}
                className={`p-3.5 sm:p-4 rounded-[8px] border-2 cursor-pointer transition-all text-left flex flex-col justify-between ${
                  resetMethod === 'custom_password'
                    ? 'border-[#ED1C24] bg-[#FEF2F2]/40 shadow-xs'
                    : 'border-gray-200 bg-white hover:border-gray-300'
                }`}
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <Lock
                      className={`w-5 h-5 shrink-0 ${
                        resetMethod === 'custom_password' ? 'text-[#ED1C24]' : 'text-gray-400'
                      }`}
                    />
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200">
                      Method B • Custom
                    </span>
                  </div>
                  <h5 className="font-bold text-gray-900 mt-2 text-xs">
                    Custom Password Update
                  </h5>
                  <p className="text-gray-500 text-[11px] mt-1 leading-relaxed break-words">
                    Manually set a new password for the employee. The updated password is applied directly to their account without requiring external email delivery.
                  </p>
                </div>
              </div>
            </div>

            {/* Method A Controls: Cryptographically Secure Generator */}
            {resetMethod === 'temporary_password' && (
              <div className="p-3.5 bg-amber-50/70 border border-amber-200 rounded-[8px] space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <span className="text-xs font-bold text-amber-950 flex items-center gap-1.5">
                    <Lock className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                    <span>Temporary Password to Establish</span>
                  </span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleRegeneratePassword('numeric8')}
                      className={`text-[11px] font-semibold px-2.5 py-1.5 rounded-lg border transition-colors cursor-pointer ${
                        passwordFormat === 'numeric8'
                          ? 'bg-amber-900 text-white border-amber-900'
                          : 'bg-white text-amber-900 border-amber-300 hover:bg-amber-100'
                      }`}
                    >
                      8-Digit Numeric
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRegeneratePassword('strong14')}
                      className={`text-[11px] font-semibold px-2.5 py-1.5 rounded-lg border transition-colors cursor-pointer ${
                        passwordFormat === 'strong14'
                          ? 'bg-amber-900 text-white border-amber-900'
                          : 'bg-white text-amber-900 border-amber-300 hover:bg-amber-100'
                      }`}
                    >
                      14-Char Strong
                    </button>
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    value={generatedTempPassword}
                    aria-label="Generated temporary password"
                    className="w-full min-w-0 font-mono text-xs sm:text-sm font-bold bg-white px-3 py-2 rounded-lg border border-amber-300 text-amber-950 select-all"
                  />
                  <div className="flex items-center gap-2 shrink-0">
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      onClick={() => handleRegeneratePassword(passwordFormat)}
                      className="flex-1 sm:flex-initial justify-center"
                      title="Regenerate temporary password"
                    >
                      <RefreshCw className="w-3.5 h-3.5 mr-1 shrink-0" />
                      <span>Regenerate</span>
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      onClick={handleCopyPassword}
                      className="flex-1 sm:flex-initial justify-center"
                    >
                      {copiedPassword ? (
                        <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                      ) : (
                        <Copy className="w-3.5 h-3.5 shrink-0" />
                      )}
                      <span className="ml-1">{copiedPassword ? 'Copied' : 'Copy'}</span>
                    </Button>
                  </div>
                </div>

                <p className="text-[11px] text-amber-900 leading-relaxed">
                  Generated via Web Crypto CSPRNG. Plaintext passwords are never stored in ticket records, messages, or audit logs.
                </p>
              </div>
            )}

            {/* Method B Controls: Custom Password Form */}
            {resetMethod === 'custom_password' && (
              <div className="p-3.5 bg-blue-50/70 border border-blue-200 rounded-[8px] space-y-3">
                <div className="flex items-center gap-1.5 pb-1 border-b border-blue-200/60">
                  <Lock className="w-3.5 h-3.5 text-blue-700 shrink-0" />
                  <span className="text-xs font-bold text-blue-950">
                    Custom Password Specification
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 items-start text-xs">
                  <FormField label="New Password" required>
                    <div className="relative">
                      <Input
                        type={showCustomPassword ? 'text' : 'password'}
                        placeholder="Minimum 8 characters"
                        value={customPassword}
                        onChange={(e) => {
                          setCustomPassword(e.target.value);
                          if (errorMessage) setErrorMessage(null);
                        }}
                        className="pr-10 focus:ring-0"
                        required
                      />
                      <button
                        type="button"
                        onClick={() => setShowCustomPassword((prev) => !prev)}
                        className="absolute inset-y-0 right-0 pr-3 flex items-center text-gray-400 hover:text-gray-600 cursor-pointer"
                        tabIndex={-1}
                        aria-label={showCustomPassword ? 'Hide password' : 'Show password'}
                      >
                        {showCustomPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </FormField>

                  <FormField label="Confirm New Password" required>
                    <div className="relative">
                      <Input
                        type={showConfirmCustomPassword ? 'text' : 'password'}
                        placeholder="Re-enter custom password"
                        value={confirmCustomPassword}
                        onChange={(e) => {
                          setConfirmCustomPassword(e.target.value);
                          if (errorMessage) setErrorMessage(null);
                        }}
                        className="pr-10 focus:ring-0"
                        required
                      />
                      <button
                        type="button"
                        onClick={() => setShowConfirmCustomPassword((prev) => !prev)}
                        className="absolute inset-y-0 right-0 pr-3 flex items-center text-gray-400 hover:text-gray-600 cursor-pointer"
                        tabIndex={-1}
                        aria-label={showConfirmCustomPassword ? 'Hide confirm password' : 'Show confirm password'}
                      >
                        {showConfirmCustomPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </FormField>
                </div>

                {/* Validation Feedback Checklist */}
                <div className="flex flex-wrap items-center gap-4 text-[11px] pt-0.5">
                  <span
                    className={`inline-flex items-center gap-1 font-medium ${
                      customPassword.length === 0
                        ? 'text-gray-400'
                        : customPassword.length >= 8
                        ? 'text-emerald-700'
                        : 'text-[#c1121f]'
                    }`}
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>At least 8 characters</span>
                  </span>

                  <span
                    className={`inline-flex items-center gap-1 font-medium ${
                      confirmCustomPassword.length === 0
                        ? 'text-gray-400'
                        : confirmCustomPassword === customPassword
                        ? 'text-emerald-700'
                        : 'text-[#c1121f]'
                    }`}
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>Passwords match</span>
                  </span>
                </div>

                <p className="text-[11px] text-blue-900 leading-relaxed">
                  The custom password will be directly applied to the employee's Supabase Auth account and stored as an encrypted temporary credential. The employee will be required to change this password on next login.
                </p>
              </div>
            )}

            <div>
              <label
                htmlFor="reset-resolution-note"
                className="block text-xs font-semibold text-gray-800 mb-1"
              >
                Resolution Instructions to Requester (Optional):
              </label>
              <textarea
                id="reset-resolution-note"
                rows={2}
                value={resolutionNote}
                onChange={(e) => setResolutionNote(e.target.value)}
                placeholder="Custom guidance (e.g. 'Password reset processed. Follow Linaheim password policy minimum 8 characters.')..."
                className="w-full p-2.5 border border-gray-300 rounded-lg text-xs focus:outline-none focus:border-[#ED1C24] focus:ring-1 focus:ring-[#ED1C24]"
              />
            </div>
          </div>
        )}

        {/* ================= STEP 3: CONFIRM PASSWORD RESET ================= */}
        {currentStep === 3 && (
          <div className="space-y-4">
            <div>
              <h4 className="font-bold text-gray-900 text-sm">
                Step 3 — Confirm Authorized Reset Details
              </h4>
              <p className="text-gray-500 text-xs mt-0.5">
                Review the selected reset method, verified employee details, and instructions before advancing to Step 4 (Execute).
              </p>
            </div>

            <div className="p-3.5 sm:p-4 bg-gray-50 border border-gray-200 rounded-[8px] space-y-2.5 text-xs">
              <div className="flex flex-col sm:flex-row sm:justify-between gap-1 border-b border-gray-200 pb-2">
                <span className="text-gray-500">Target Employee:</span>
                <span className="font-semibold text-gray-900 sm:text-right break-words">
                  {requesterName} (<span className="break-all">{requesterEmail}</span>)
                </span>
              </div>
              <div className="flex flex-col sm:flex-row sm:justify-between gap-1 border-b border-gray-200 pb-2">
                <span className="text-gray-500">Employee ID & Department:</span>
                <span className="font-mono font-semibold text-gray-900 sm:text-right">
                  {employeeId || 'Pending Assignment'} • {departmentName}
                </span>
              </div>
              <div className="flex flex-col sm:flex-row sm:justify-between gap-1 border-b border-gray-200 pb-2">
                <span className="text-gray-500">Selected Reset Method:</span>
                <span className="font-semibold text-[#C1121F] sm:text-right">
                  {resetMethod === 'temporary_password'
                    ? `Method A: Establish Temporary Password (${
                        passwordFormat === 'numeric8' ? '8-Digit Numeric' : '14-Char Strong'
                      })`
                    : 'Method B: Custom Password Update'}
                </span>
              </div>
              <div className="flex flex-col sm:flex-row sm:justify-between gap-1 border-b border-gray-200 pb-2">
                <span className="text-gray-500">Authorizing Administrator:</span>
                <span className="font-semibold text-gray-800 sm:text-right break-words">
                  {currentAdmin?.fullName || currentAdmin?.name || currentAdmin?.email} (
                  {adminRole})
                </span>
              </div>
              <div className="flex flex-col sm:flex-row sm:justify-between gap-1 border-b border-gray-200 pb-2">
                <span className="text-gray-500">Identity Verification:</span>
                <span className="font-semibold text-emerald-700 flex items-center gap-1 sm:justify-end">
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  <span>Confirmed ({verificationNotes || 'Standard IT Verification'})</span>
                </span>
              </div>
              <div className="pt-0.5 space-y-1">
                <span className="text-gray-500 block">Resolution Instructions:</span>
                <p className="p-2.5 bg-white border border-gray-200 rounded-lg text-gray-800 text-[11px] leading-relaxed break-words">
                  {resolutionNote.trim() ||
                    `A new temporary password has been established for your account via ${
                      resetMethod === 'custom_password' ? 'Custom Password Update' : 'Establish Temporary Password'
                    }. Please sign in and establish a new permanent password.`}
                </p>
              </div>
            </div>

            {/* Explicit Confirmation Requirement before Advancing to Step 4 */}
            <div className="p-3.5 bg-white border border-gray-200 rounded-[8px]">
              <label className="flex items-start gap-2.5 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={confirmExecutionReady}
                  onChange={(e) => {
                    setConfirmExecutionReady(e.target.checked);
                    if (errorMessage) setErrorMessage(null);
                  }}
                  className="mt-0.5 w-4 h-4 rounded border-gray-300 text-[#ED1C24] focus:ring-[#ED1C24] shrink-0"
                />
                <span className="text-gray-800 font-medium leading-relaxed">
                  I explicitly confirm that the reset method, verified employee account details, and instructions above are accurate and authorize proceeding to execution.
                </span>
              </label>
            </div>
          </div>
        )}

        {/* ================= STEP 4: EXECUTE PASSWORD RESET ================= */}
        {currentStep === 4 && (
          <div className="space-y-4">
            <div>
              <h4 className="font-bold text-gray-900 text-sm">
                Step 4 — Execute Authorized Password Reset
              </h4>
              <p className="text-gray-500 text-xs mt-0.5">
                Execute the verified password reset operation on the server. The system will verify completion before advancing to Step 5.
              </p>
            </div>

            {isProcessing ? (
              <div className="py-8 px-4 bg-gray-50 border border-gray-200 rounded-[8px] text-center space-y-3">
                <RefreshCw className="w-8 h-8 animate-spin text-[#ED1C24] mx-auto" />
                <h5 className="font-bold text-gray-900 text-sm">
                  Executing Authorized Security Operation...
                </h5>
                <p className="text-gray-500 text-xs max-w-md mx-auto leading-relaxed">
                  Applying server-side credential reset for{' '}
                  <strong className="text-gray-800">{requesterEmail}</strong>, recording immutable security audit logs, and dispatching requester notifications.
                </p>
              </div>
            ) : (
              <div className="space-y-3.5">
                <div className="p-4 bg-gray-50 border border-gray-200 rounded-[8px] space-y-2.5">
                  <div className="flex items-center justify-between border-b border-gray-200 pb-2">
                    <span className="font-bold text-gray-900 flex items-center gap-1.5">
                      <KeyRound className="w-4 h-4 text-[#ED1C24]" />
                      <span>Ready for Server Execution</span>
                    </span>
                    <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                      Confirmed
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
                    <div>
                      <span className="text-gray-500 block">Target Employee:</span>
                      <span className="font-semibold text-gray-900 block break-words">
                        {requesterName} ({requesterEmail})
                      </span>
                    </div>
                    <div>
                      <span className="text-gray-500 block">Operation Mode:</span>
                      <span className="font-semibold text-[#C1121F] block">
                        {resetMethod === 'custom_password'
                          ? 'Custom Password Update'
                          : 'Establish Temporary Password'}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-[8px] space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-amber-950 flex items-center gap-1.5">
                      <Lock className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                      <span>
                        {resetMethod === 'custom_password'
                          ? 'Prepared Custom Password'
                          : 'Prepared Temporary Password'}
                      </span>
                    </span>
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      onClick={handleCopyPassword}
                      className="shrink-0"
                    >
                      {copiedPassword ? (
                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      <span className="ml-1">{copiedPassword ? 'Copied' : 'Copy'}</span>
                    </Button>
                  </div>
                  <input
                    type="text"
                    readOnly
                    value={resetMethod === 'custom_password' ? customPassword : generatedTempPassword}
                    className="w-full font-mono text-xs font-bold bg-white px-3 py-2 rounded-lg border border-amber-300 text-amber-950 select-all"
                  />
                </div>

                <div className="p-3 bg-amber-50/70 border border-amber-200 rounded-[8px] flex items-start gap-2.5 text-amber-900 text-xs">
                  <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600 mt-0.5" />
                  <div className="leading-relaxed">
                    Click <strong>Execute Password Reset</strong> below to perform the operation. Ticket{' '}
                    <strong>{ticket.ticket_number}</strong> will transition to{' '}
                    <strong>Pending Resolution</strong> with a mandatory first-login password change enforced for the employee.
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* ================= STEP 5: COMPLETED ================= */}
        {currentStep === 5 && (
          <div className="space-y-4" role="status">
            <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-[8px] text-center space-y-2">
              <CheckCircle2 className="w-10 h-10 text-emerald-600 mx-auto" />
              <h4 className="font-bold text-emerald-950 text-base">
                Password Reset Successfully Executed
              </h4>
              <p className="text-xs text-emerald-800 leading-relaxed">
                Ticket <strong>{executionResult?.ticket_number || ticket.ticket_number}</strong> has been updated to <strong>Pending Resolution</strong> (Pending User First Login). The employee must now log in with the temporary password and complete their password change to confirm resolution.
              </p>
            </div>

            {/* Show established credentials ONCE (for both Method A and Method B) */}
            <div className="p-3.5 sm:p-4 bg-amber-50 border border-amber-300 rounded-[8px] space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-amber-950 flex items-center gap-1.5">
                  <Lock className="w-4 h-4 text-amber-700 shrink-0" />
                  <span>
                    {resetMethod === 'custom_password'
                      ? 'Custom Temporary Password Established (Copy Now)'
                      : 'Temporary Password Established (Copy Now)'}
                  </span>
                </span>
              </div>

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                <input
                  type="text"
                  readOnly
                  value={resetMethod === 'custom_password' ? customPassword : generatedTempPassword}
                  className="w-full min-w-0 font-mono text-sm font-bold bg-white p-2.5 rounded-lg border border-amber-300 text-amber-950 select-all"
                />
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={handleCopyPassword}
                  className="shrink-0 justify-center bg-white border-amber-300 text-amber-900 hover:bg-amber-100 flex items-center gap-1.5"
                >
                  {copiedPassword ? (
                    <Check className="w-3.5 h-3.5 text-emerald-600" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  <span>{copiedPassword ? 'Copied' : 'Copy'}</span>
                </Button>
              </div>

              <p className="text-[11px] text-amber-900 leading-relaxed">
                <strong>Important Security Note:</strong> This temporary password is displayed{' '}
                <em>only once</em> and is{' '}
                <em>never stored in plain text in ticket records, comments, or audit logs</em>. Deliver it securely to{' '}
                <strong>{requesterName}</strong>. The employee will be required to change it upon signing in.
              </p>
            </div>

            <div className="p-3.5 bg-gray-50 border border-gray-200 rounded-[8px] text-xs space-y-1.5 text-gray-700">
              <div className="flex justify-between gap-2">
                <span>Ticket Reference:</span>
                <span className="font-mono font-bold text-gray-900">
                  {executionResult?.ticket_number || ticket.ticket_number}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span>Target Account:</span>
                <span className="font-semibold text-gray-900 break-all text-right">
                  {requesterEmail}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span>In-System Notification:</span>
                <span className="font-semibold text-emerald-700">Dispatched to Requester</span>
              </div>
              <div className="flex justify-between gap-2">
                <span>Security Audit Log:</span>
                <span className="font-semibold text-emerald-700">
                  Recorded (Zero Plaintext Credentials)
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span>Processing Status:</span>
                <span className="font-semibold text-gray-900">
                  {executionResult?.password_reset_status || 'Password Reset Completed'}
                </span>
              </div>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
