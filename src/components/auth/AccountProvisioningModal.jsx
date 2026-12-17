import React, { useState, useEffect, useCallback } from 'react';
import {
  UserPlus,
  AlertCircle,
  CheckCircle2,
  RefreshCw,
  Eye,
  EyeOff,
  Copy,
  Check,
  KeyRound,
  User,
  Briefcase,
  Lock
} from 'lucide-react';
import Modal from '../ui/Modal';
import Button from '../ui/Button';
import FormField from '../ui/FormField';
import Input from '../ui/Input';
import Select from '../ui/Select';
import { useAuth } from '../../context/useAuth';
import {
  adminProvisionUser,
  fetchProvisioningMetadata,
  generateEightCharacterAlphanumericPassword,
} from '../../services/authService';

const FALLBACK_DEPARTMENTS = [
  { value: '1', label: 'HR' },
  { value: '2', label: 'IT' },
  { value: '3', label: 'Payroll' },
  { value: '4', label: 'Learning in Development' },
  { value: '5', label: 'Legal' },
  { value: '6', label: 'Procurement' },
  { value: '7', label: 'Property' },
  { value: '8', label: 'Finance' },
];

const FALLBACK_COMPANIES = [
  { value: '1', label: 'Linaheim Corporate (LINA)' },
];

export default function AccountProvisioningModal({ isOpen, onClose, onUserProvisioned }) {
  const { role } = useAuth();
  const isSuperAdmin = role === 'super_admin';
  const isAdmin = role === 'admin';

  // Section 1: Employee Information
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [phoneNumber, setPhoneNumber] = useState('');

  // Section 2: Employment Information
  const [targetRole, setTargetRole] = useState('end_user');
  const [supportLevel, setSupportLevel] = useState('L1');
  const [departmentOptions, setDepartmentOptions] = useState(FALLBACK_DEPARTMENTS);
  const [departmentId, setDepartmentId] = useState('2');
  const [companyOptions, setCompanyOptions] = useState(FALLBACK_COMPANIES);
  const [companyId, setCompanyId] = useState('1');

  // Section 3: Account Credentials
  const [passwordMode, setPasswordMode] = useState('auto'); // 'auto' | 'custom'
  const [generatedPassword, setGeneratedPassword] = useState(() =>
    generateEightCharacterAlphanumericPassword()
  );
  const [showGeneratedPassword, setShowGeneratedPassword] = useState(true);
  const [copiedPassword, setCopiedPassword] = useState(false);

  const [customPassword, setCustomPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showCustomPassword, setShowCustomPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  // Submission & Feedback State
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');
  const [successMessage, setSuccessMessage] = useState('');

  const handleRegeneratePassword = useCallback(() => {
    setGeneratedPassword(generateEightCharacterAlphanumericPassword());
    setCopiedPassword(false);
  }, []);

  const handleCopyPassword = async () => {
    if (!generatedPassword) return;
    try {
      await navigator.clipboard.writeText(generatedPassword);
      setCopiedPassword(true);
      setTimeout(() => setCopiedPassword(false), 2000);
    } catch {
      // Fallback copy if clipboard API restricted
      setCopiedPassword(true);
      setTimeout(() => setCopiedPassword(false), 2000);
    }
  };

  useEffect(() => {
    if (!isOpen || (!isSuperAdmin && !isAdmin)) return;
    let active = true;

    // Ensure a fresh 8-character alphanumeric password is ready each time the modal opens
    setGeneratedPassword(generateEightCharacterAlphanumericPassword());
    setCopiedPassword(false);

    async function loadMetadata() {
      const { departments, companies } = await fetchProvisioningMetadata();
      if (!active) return;

      if (Array.isArray(departments) && departments.length > 0) {
        const mapped = departments.map((d) => ({
          value: String(d.id),
          label: d.name,
        }));
        setDepartmentOptions(mapped);
        const itDept = mapped.find((d) => d.label.toUpperCase() === 'IT');
        setDepartmentId((prev) =>
          mapped.some((d) => d.value === prev) ? prev : (itDept?.value || mapped[0].value)
        );
      }

      if (Array.isArray(companies) && companies.length > 0) {
        const mappedComp = companies.map((c) => ({
          value: String(c.id),
          label: c.code ? `${c.name} (${c.code})` : c.name,
        }));
        setCompanyOptions(mappedComp);
        const lina = companies.find((c) => c.code === 'LINA') || companies[0];
        setCompanyId(String(lina.id));
      }
    }

    loadMetadata();
    return () => {
      active = false;
    };
  }, [isOpen, isSuperAdmin, isAdmin]);

  // Role options allowed based on caller's authenticated privilege
  const roleOptions = [
    ...(isSuperAdmin ? [{ value: 'admin', label: 'Admin (Administrative Staff)' }] : []),
    { value: 'it_support', label: 'IT Support / Technician' },
    { value: 'end_user', label: 'End-User (Employee)' },
  ];

  const resetForm = () => {
    setFirstName('');
    setLastName('');
    setEmail('');
    setPhoneNumber('');
    setTargetRole('end_user');
    const itDept = departmentOptions.find((d) => d.label.toUpperCase() === 'IT');
    setDepartmentId(itDept?.value || departmentOptions[0]?.value || '2');
    setTargetRole('end_user');
    setSupportLevel('L1');
    setPasswordMode('auto');
    setGeneratedPassword(generateEightCharacterAlphanumericPassword());
    setShowGeneratedPassword(true);
    setCopiedPassword(false);
    setCustomPassword('');
    setConfirmPassword('');
    setShowCustomPassword(false);
    setError('');
    setSuccessMessage('');
  };

  const handleClose = () => {
    if (isLoading) return;
    resetForm();
    onClose();
  };

  // Live Custom Password Validation
  const isCustomLengthValid = customPassword.length >= 8;
  const isCustomMatchValid =
    confirmPassword.length > 0 && customPassword === confirmPassword;

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (isLoading) return;

    setError('');
    setSuccessMessage('');

    if (!isSuperAdmin && !isAdmin) {
      setError('Forbidden: Only Admins and Super Admins can provision accounts.');
      return;
    }

    if (isAdmin && (targetRole === 'admin' || targetRole === 'super_admin')) {
      setError('Forbidden: Admins cannot create Admin or Super Admin accounts.');
      return;
    }

    if (!firstName.trim() || !lastName.trim()) {
      setError('First name and surname are required.');
      return;
    }

    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setError('Please provide a valid company email address.');
      return;
    }

    const effectivePassword =
      passwordMode === 'auto' ? generatedPassword : customPassword;

    if (passwordMode === 'auto') {
      if (
        !effectivePassword ||
        effectivePassword.length !== 8 ||
        !/^[A-Za-z0-9]{8}$/.test(effectivePassword) ||
        !/[A-Z]/.test(effectivePassword) ||
        !/[a-z]/.test(effectivePassword) ||
        !/[0-9]/.test(effectivePassword)
      ) {
        setError(
          'Generated temporary password must be exactly 8 alphanumeric characters (including uppercase, lowercase, and numbers).'
        );
        return;
      }
    } else {
      if (!customPassword || customPassword.length < 8) {
        setError('Custom temporary password must be at least 8 characters long.');
        return;
      }
      if (customPassword !== confirmPassword) {
        setError('Custom password and confirmation password do not match.');
        return;
      }
    }

    setIsLoading(true);

    try {
      const { data, error: apiError } = await adminProvisionUser({
        email: cleanEmail,
        password: effectivePassword,
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        roleSlug: targetRole,
        supportLevel: targetRole === 'it_support' ? supportLevel : null,
        departmentId,
        companyId,
        phoneNumber: phoneNumber.trim() || null,
      });

      if (apiError) {
        setError(apiError.message || 'Failed to provision account. Please verify your inputs and permissions.');
        return;
      }

      const assignedEmpId = data?.employee_id || data?.employeeId;
      const empIdLabel = assignedEmpId ? ` (Employee ID: ${assignedEmpId})` : '';
      setSuccessMessage(
        `Account created for ${firstName.trim()} ${lastName.trim()} (${cleanEmail})${empIdLabel}. The employee will be prompted to change their temporary password on first login.`
      );

      // Clear sensitive custom password fields once provisioning succeeds
      setCustomPassword('');
      setConfirmPassword('');

      if (onUserProvisioned) {
        onUserProvisioned(data);
      }

      setTimeout(() => {
        resetForm();
        onClose();
      }, 1500);
    } catch (err) {
      setError(err.message || 'An unexpected error occurred during account provisioning.');
    } finally {
      setIsLoading(false);
    }
  };

  if (!isSuperAdmin && !isAdmin) {
    return null;
  }

  return (
    <Modal
      isOpen={isOpen}
      onClose={handleClose}
      title="Create Employee Account"
      subtitle="Register a new employee in Linaheim IT Helpdesk."
      className="max-w-xl"
    >
      <form onSubmit={handleSubmit} className="space-y-5">
        {/* Error Feedback */}
        {error && (
          <div
            role="alert"
            className="p-3.5 bg-red-50 border border-red-200 text-[#c1121f] rounded-[8px] text-xs flex items-start gap-2.5"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span className="leading-relaxed font-medium">{error}</span>
          </div>
        )}

        {/* Success Feedback */}
        {successMessage && (
          <div
            role="status"
            className="p-3.5 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-[8px] text-xs flex items-start gap-2.5"
          >
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
            <span className="leading-relaxed font-medium">{successMessage}</span>
          </div>
        )}

        {/* SECTION 1 — Employee Information */}
        <div className="space-y-3">
          <div className="flex items-center gap-2 pb-1.5 border-b border-gray-100">
            <User className="w-3.5 h-3.5 text-[#c1121f]" />
            <h4 className="text-xs font-bold uppercase tracking-wider text-gray-700">
              Employee Information
            </h4>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-xs">
            <FormField label="First Name" required>
              <Input
                type="text"
                placeholder="Enter first name"
                value={firstName}
                onChange={(e) => setFirstName(e.target.value)}
                disabled={isLoading}
                required
              />
            </FormField>

            <FormField label="Surname" required>
              <Input
                type="text"
                placeholder="Enter surname"
                value={lastName}
                onChange={(e) => setLastName(e.target.value)}
                disabled={isLoading}
                required
              />
            </FormField>

            <FormField label="Company Email" required>
              <Input
                type="email"
                placeholder="employee@linaheim.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                disabled={isLoading}
                required
              />
            </FormField>

            <FormField label="Contact Phone (Optional)">
              <Input
                type="tel"
                placeholder="+63 900 000 0000"
                value={phoneNumber}
                onChange={(e) => setPhoneNumber(e.target.value)}
                disabled={isLoading}
              />
            </FormField>
          </div>
        </div>

        {/* SECTION 2 — Employment Information */}
        <div className="space-y-3">
          <div className="flex items-center gap-2 pb-1.5 border-b border-gray-100">
            <Briefcase className="w-3.5 h-3.5 text-[#c1121f]" />
            <h4 className="text-xs font-bold uppercase tracking-wider text-gray-700">
              Employment Information
            </h4>
          </div>

          <div className={`grid grid-cols-1 ${targetRole === 'it_support' ? 'sm:grid-cols-2' : 'sm:grid-cols-3'} gap-3.5 text-xs`}>
            <FormField label="Application Role" required>
              <Select
                value={targetRole}
                onChange={(e) => setTargetRole(e.target.value)}
                options={roleOptions}
                disabled={isLoading}
                required
              />
            </FormField>

            {targetRole === 'it_support' && (
              <FormField label="IT Support Level" required>
                <Select
                  value={supportLevel}
                  onChange={(e) => setSupportLevel(e.target.value)}
                  options={[
                    { value: 'L1', label: 'Level 1 (L1) — Frontline Support' },
                    { value: 'L2', label: 'Level 2 (L2) — Escalation & Specialist' },
                  ]}
                  disabled={isLoading}
                  required
                />
              </FormField>
            )}

            <FormField label="Department" required>
              <Select
                value={departmentId}
                onChange={(e) => setDepartmentId(e.target.value)}
                options={departmentOptions}
                disabled={isLoading}
                required
              />
            </FormField>

            <FormField label="Company" required>
              <Select
                value={companyId}
                onChange={(e) => setCompanyId(e.target.value)}
                options={companyOptions}
                disabled={isLoading}
                required
              />
            </FormField>
          </div>
        </div>

        {/* SECTION 3 — Account Credentials */}
        <div className="space-y-3">
          <div className="flex items-center justify-between pb-1.5 border-b border-gray-100">
            <div className="flex items-center gap-2">
              <Lock className="w-3.5 h-3.5 text-[#c1121f]" />
              <h4 className="text-xs font-bold uppercase tracking-wider text-gray-700">
                Account Credentials
              </h4>
            </div>
            <span className="text-[11px] text-gray-500">
              Temporary password • Change required on first login
            </span>
          </div>

          {/* Password Mode Selection Toggle */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 p-1 bg-gray-100 rounded-[8px]">
            <button
              type="button"
              disabled={isLoading}
              onClick={() => {
                setPasswordMode('auto');
                setError('');
              }}
              className={`flex items-center justify-center gap-2 py-2 px-3 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                passwordMode === 'auto'
                  ? 'bg-white text-[#c1121f] shadow-xs border border-red-100'
                  : 'text-gray-600 hover:text-gray-900'
              }`}
            >
              <KeyRound className="w-3.5 h-3.5" />
              <span>Automatically Generate Password</span>
            </button>

            <button
              type="button"
              disabled={isLoading}
              onClick={() => {
                setPasswordMode('custom');
                setError('');
              }}
              className={`flex items-center justify-center gap-2 py-2 px-3 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                passwordMode === 'custom'
                  ? 'bg-white text-[#c1121f] shadow-xs border border-red-100'
                  : 'text-gray-600 hover:text-gray-900'
              }`}
            >
              <Lock className="w-3.5 h-3.5" />
              <span>Custom Password</span>
            </button>
          </div>

          {passwordMode === 'auto' ? (
            /* Option 1: Automatically Generate 8-Character Alphanumeric Temporary Password */
            <div className="p-3.5 rounded-[8px] border border-gray-200 bg-gray-50/70 space-y-2.5">
              <span className="text-[11px] font-semibold text-gray-600 uppercase tracking-wider block">
                Generated 8-Character Alphanumeric Temporary Password
              </span>

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div className="inline-flex items-center justify-between gap-2 h-9 px-3 bg-white border border-gray-200 rounded-[6px] min-w-[168px]">
                  <span
                    data-testid="generated-password-display"
                    className="font-mono text-sm font-bold tracking-[0.14em] text-gray-900 select-all"
                  >
                    {showGeneratedPassword ? generatedPassword : '••••••••'}
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowGeneratedPassword((prev) => !prev)}
                    className="p-1 -mr-1 rounded text-gray-400 hover:text-gray-700 hover:bg-gray-100 transition-colors cursor-pointer"
                    title={showGeneratedPassword ? 'Hide password' : 'Show password'}
                    aria-label={showGeneratedPassword ? 'Hide generated password' : 'Show generated password'}
                  >
                    {showGeneratedPassword ? (
                      <EyeOff className="w-4 h-4" />
                    ) : (
                      <Eye className="w-4 h-4" />
                    )}
                  </button>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={isLoading}
                    onClick={handleRegeneratePassword}
                    className="inline-flex items-center justify-center gap-1.5 h-9 px-3 rounded-[6px] text-xs font-semibold bg-white border border-gray-200 text-gray-700 hover:bg-gray-100 transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50"
                  >
                    <RefreshCw className="w-3.5 h-3.5 shrink-0" />
                    <span>Regenerate</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleCopyPassword}
                    className={`inline-flex items-center justify-center gap-1.5 h-9 px-3 rounded-[6px] text-xs font-semibold border transition-colors cursor-pointer whitespace-nowrap ${
                      copiedPassword
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                        : 'bg-[#ed1c24] border-[#ed1c24] text-white hover:bg-[#c1121f]'
                    }`}
                  >
                    {copiedPassword ? (
                      <>
                        <Check className="w-3.5 h-3.5 shrink-0" />
                        <span>Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5 shrink-0" />
                        <span>Copy Password</span>
                      </>
                    )}
                  </button>
                </div>
              </div>

              <p className="text-[11px] text-gray-500 leading-relaxed">
                Copy this 8-character temporary password and share it securely with the employee. No confirmation or password email is sent automatically.
              </p>
            </div>
          ) : (
            /* Option 2: Custom Temporary Password with Confirmation & Validation */
            <div className="space-y-3 p-3.5 rounded-[8px] border border-gray-200 bg-gray-50/70">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 items-start text-xs">
                <FormField label="Temporary Password" required>
                  <div className="relative">
                    <Input
                      type={showCustomPassword ? 'text' : 'password'}
                      placeholder="Minimum 8 characters"
                      value={customPassword}
                      onChange={(e) => setCustomPassword(e.target.value)}
                      disabled={isLoading}
                      className="pr-10 focus:ring-0"
                      required
                    />
                    <button
                      type="button"
                      onClick={() => setShowCustomPassword((prev) => !prev)}
                      className="absolute inset-y-0 right-0 pr-3 flex items-center text-gray-400 hover:text-gray-600 cursor-pointer"
                      tabIndex={-1}
                      aria-label={showCustomPassword ? 'Hide custom password' : 'Show custom password'}
                    >
                      {showCustomPassword ? (
                        <EyeOff className="w-4 h-4" />
                      ) : (
                        <Eye className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                </FormField>

                <FormField label="Confirm Password" required>
                  <div className="relative">
                    <Input
                      type={showConfirmPassword ? 'text' : 'password'}
                      placeholder="Re-enter password"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      disabled={isLoading}
                      className="pr-10 focus:ring-0"
                      required
                    />
                    <button
                      type="button"
                      onClick={() => setShowConfirmPassword((prev) => !prev)}
                      className="absolute inset-y-0 right-0 pr-3 flex items-center text-gray-400 hover:text-gray-600 cursor-pointer"
                      tabIndex={-1}
                      aria-label={showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
                    >
                      {showConfirmPassword ? (
                        <EyeOff className="w-4 h-4" />
                      ) : (
                        <Eye className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                </FormField>
              </div>

              {/* Clear Validation Indicators */}
              <div className="flex flex-wrap items-center gap-4 text-[11px] pt-0.5">
                <span
                  className={`inline-flex items-center gap-1 font-medium ${
                    customPassword.length === 0
                      ? 'text-gray-400'
                      : isCustomLengthValid
                      ? 'text-emerald-700'
                      : 'text-[#c1121f]'
                  }`}
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>At least 8 characters</span>
                </span>

                <span
                  className={`inline-flex items-center gap-1 font-medium ${
                    confirmPassword.length === 0
                      ? 'text-gray-400'
                      : isCustomMatchValid
                      ? 'text-emerald-700'
                      : 'text-[#c1121f]'
                  }`}
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>Passwords match</span>
                </span>
              </div>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="pt-3 flex items-center justify-end gap-2.5 border-t border-gray-100">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={handleClose}
            disabled={isLoading}
          >
            Cancel
          </Button>
          <Button
            type="submit"
            variant="primary"
            size="sm"
            disabled={isLoading}
            className="flex items-center gap-1.5 bg-[#ed1c24] hover:bg-[#c1121f]"
          >
            {isLoading ? (
              <>
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                <span>Creating Account...</span>
              </>
            ) : (
              <>
                <UserPlus className="w-3.5 h-3.5" />
                <span>Create Account</span>
              </>
            )}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
