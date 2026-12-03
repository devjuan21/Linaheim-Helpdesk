import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  User,
  Mail,
  Building2,
  Briefcase,
  Lock,
  CheckCircle2,
  AlertTriangle,
  Save,
  ShieldCheck,
  UserPlus,
  Phone,
  Users,
  UserX,
  UserCheck,
  Trash2,
  RefreshCw,
  KeyRound,
  Eye,
  EyeOff,
  FileText
} from 'lucide-react';
import Card from '../../components/ui/Card';
import Button from '../../components/ui/Button';
import FormField from '../../components/ui/FormField';
import Input from '../../components/ui/Input';
import Modal from '../../components/ui/Modal';
import { useAuth } from '../../context/useAuth';
import { useHelpdesk } from '../../context/useHelpdesk';
import { supabase } from '../../utils/supabase';
import {
  fetchDirectoryUsers,
  adminSetUserActiveStatus,
  adminDeleteUser,
  changeOwnPassword,
} from '../../services/authService';
import AccountProvisioningModal from '../../components/auth/AccountProvisioningModal';
import ChangePasswordRequestWizard from '../../components/tickets/ChangePasswordRequestWizard';

export default function MyProfile() {
  const navigate = useNavigate();
  const { profile, refreshProfile } = useAuth();
  const { userProfile, setUserProfile, addTicket, refreshUserTickets } = useHelpdesk();

  const activeProfile = profile || userProfile;
  const isSuperAdmin = profile?.role === 'super_admin';
  const isAdmin = profile?.role === 'admin';
  const isPrivileged = isSuperAdmin || isAdmin;
  const isReadOnlyProfile = !isPrivileged;

  const [formData, setFormData] = useState(() => ({
    firstName: activeProfile?.firstName || (activeProfile?.name ? activeProfile.name.split(' ')[0] : ''),
    surname: activeProfile?.lastName || activeProfile?.surname || (activeProfile?.name ? activeProfile.name.split(' ').slice(1).join(' ') : ''),
    email: activeProfile?.email || '',
    department: activeProfile?.department || 'General',
    company: activeProfile?.company || 'Linaheim Corporate',
    phoneNumber: activeProfile?.phoneNumber || '',
  }));

  const handleRequestProfileUpdate = () => {
    const isSupportRole = profile?.role === 'it_support';
    const targetPath = isSupportRole ? '/it-support/create-ticket' : '/create-ticket';
    const currentName = `${formData.firstName} ${formData.surname}`.trim() || activeProfile?.name || 'User';

    const prefillState = {
      category: 'Account / Profile Information Update',
      subcategory: 'Profile Information Update',
      subject: `Profile Information Update Request - ${currentName}`,
      priority: 'Medium',
      description: `Please update the following profile information for my account:

Current Account Information:
- Full Name: ${currentName}
- Email: ${formData.email || 'N/A'}
- Department: ${formData.department || 'N/A'}
- Company: ${formData.company || 'N/A'}
- Contact Phone: ${formData.phoneNumber || 'Not configured'}
- Employee ID: ${activeProfile?.employeeId || activeProfile?.employee_id || 'N/A'}

Requested Modifications:
- Field(s) requiring update: [e.g., First Name, Surname, Contact Phone, Department, etc.]
- New / Corrected value: 
- Justification / Supporting details: 
`,
    };

    navigate(targetPath, { state: prefillState });
  };

  const [errors, setErrors] = useState({});
  const [saveFeedback, setSaveFeedback] = useState(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isProvisionModalOpen, setIsProvisionModalOpen] = useState(false);
  const [isPasswordWizardOpen, setIsPasswordWizardOpen] = useState(false);

  // Self-Service Password Change State
  const [showSelfChangePassword, setShowSelfChangePassword] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showCurrentPassword, setShowCurrentPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [isUpdatingPassword, setIsUpdatingPassword] = useState(false);
  const [passwordFeedback, setPasswordFeedback] = useState(null);

  // Directory & Account Lifecycle state (Super Admin / Admin only)
  const [directoryUsers, setDirectoryUsers] = useState([]);
  const [isDirectoryLoading, setIsDirectoryLoading] = useState(isPrivileged);
  const [directoryFeedback, setDirectoryFeedback] = useState(null);
  const [pendingActionUserId, setPendingActionUserId] = useState(null);
  const [deleteCandidate, setDeleteCandidate] = useState(null);
  const [deleteReason, setDeleteReason] = useState('');

  const [prevProfileId, setPrevProfileId] = useState(activeProfile?.id);
  if (activeProfile?.id !== prevProfileId) {
    setPrevProfileId(activeProfile?.id);
    setFormData({
      firstName: activeProfile?.firstName || (activeProfile?.name ? activeProfile.name.split(' ')[0] : ''),
      surname: activeProfile?.lastName || activeProfile?.surname || (activeProfile?.name ? activeProfile.name.split(' ').slice(1).join(' ') : ''),
      email: activeProfile?.email || '',
      department: activeProfile?.department || 'General',
      company: activeProfile?.company || 'Linaheim Corporate',
      phoneNumber: activeProfile?.phoneNumber || '',
    });
  }

  const loadDirectory = useCallback(async () => {
    if (!isPrivileged) return;
    setIsDirectoryLoading(true);
    try {
      const { data, error } = await fetchDirectoryUsers();
      if (error) {
        setDirectoryFeedback({
          type: 'error',
          message: error.message || 'Unable to load directory accounts.',
        });
      } else {
        setDirectoryUsers(data);
      }
    } finally {
      setIsDirectoryLoading(false);
    }
  }, [isPrivileged]);

  useEffect(() => {
    if (!isPrivileged) return undefined;
    let cancelled = false;

    fetchDirectoryUsers()
      .then(({ data, error }) => {
        if (cancelled) return;
        if (error) {
          setDirectoryFeedback({
            type: 'error',
            message: error.message || 'Unable to load directory accounts.',
          });
        } else {
          setDirectoryUsers(data);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setIsDirectoryLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [isPrivileged]);

  const canManageStatusFor = (targetUser) => {
    if (!targetUser || !profile?.id || targetUser.id === profile.id) return false;
    if (targetUser.role === 'super_admin') return false;
    if (isSuperAdmin) return ['admin', 'it_support', 'end_user'].includes(targetUser.role);
    if (isAdmin) return ['it_support', 'end_user'].includes(targetUser.role);
    return false;
  };

  const canPermanentlyDelete = (targetUser) => {
    if (!isSuperAdmin || !targetUser || !profile?.id) return false;
    if (targetUser.id === profile.id) return false;
    if (targetUser.role === 'super_admin') return false;
    return true;
  };

  const handleToggleActiveStatus = async (targetUser) => {
    if (!canManageStatusFor(targetUser)) return;
    setDirectoryFeedback(null);
    setPendingActionUserId(targetUser.id);

    const nextActive = !targetUser.isActive;
    try {
      const { error } = await adminSetUserActiveStatus({
        targetUserId: targetUser.id,
        isActive: nextActive,
        reason: nextActive
          ? 'Account reactivated via Directory Settings'
          : 'Account deactivated via Directory Settings (ticket history preserved)',
      });

      if (error) {
        setDirectoryFeedback({
          type: 'error',
          message: error.message || 'Failed to update account active status.',
        });
        return;
      }

      setDirectoryFeedback({
        type: 'success',
        message: nextActive
          ? `Reactivated ${targetUser.name} (${targetUser.email}).`
          : `Deactivated ${targetUser.name} (${targetUser.email}). Sign-in is blocked and all ticket history remains attributed.`,
      });
      await loadDirectory();
    } finally {
      setPendingActionUserId(null);
    }
  };

  const handleConfirmPermanentDelete = async (e) => {
    e.preventDefault();
    if (!deleteCandidate || !canPermanentlyDelete(deleteCandidate)) return;

    setDirectoryFeedback(null);
    setPendingActionUserId(deleteCandidate.id);

    try {
      const { error } = await adminDeleteUser({
        targetUserId: deleteCandidate.id,
        reason: deleteReason.trim() || 'Authorized permanent deletion by Super Admin',
      });

      if (error) {
        setDirectoryFeedback({
          type: 'error',
          message: error.message || 'Failed to delete account.',
        });
        return;
      }

      const deletedLabel = `${deleteCandidate.name} (${deleteCandidate.email})`;
      setDeleteCandidate(null);
      setDeleteReason('');
      setDirectoryFeedback({
        type: 'success',
        message: `Permanently removed ${deletedLabel}. Existing tickets, replies, and audit logs were preserved.`,
      });
      await loadDirectory();
    } finally {
      setPendingActionUserId(null);
    }
  };

  const handleChange = (field, value) => {
    setFormData((prev) => ({ ...prev, [field]: value }));
    if (errors[field]) {
      setErrors((prev) => ({ ...prev, [field]: null }));
    }
    if (saveFeedback) {
      setSaveFeedback(null);
    }
  };

  const handleSave = async (e) => {
    e.preventDefault();
    if (isReadOnlyProfile) {
      return;
    }

    const newErrors = {};
    if (!formData.firstName.trim()) newErrors.firstName = 'First name is required.';
    if (!formData.surname.trim()) newErrors.surname = 'Surname is required.';
    if (!formData.email.trim()) {
      newErrors.email = 'Email address is required.';
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(formData.email.trim())) {
      newErrors.email = 'Please provide a valid email format.';
    }

    if (Object.keys(newErrors).length > 0) {
      setErrors(newErrors);
      return;
    }

    setIsSaving(true);
    setSaveFeedback(null);

    try {
      if (profile?.id) {
        // Update live database record
        const { error: dbError } = await supabase
          .from('profiles')
          .update({
            first_name: formData.firstName.trim(),
            last_name: formData.surname.trim(),
            phone_number: formData.phoneNumber.trim() || null,
          })
          .eq('id', profile.id);

        if (dbError) {
          throw dbError;
        }

        await refreshProfile();
      }

      const updated = {
        ...(activeProfile || {}),
        firstName: formData.firstName.trim(),
        lastName: formData.surname.trim(),
        surname: formData.surname.trim(),
        name: `${formData.firstName.trim()} ${formData.surname.trim()}`,
        email: formData.email.trim(),
        phoneNumber: formData.phoneNumber.trim(),
      };
      setUserProfile(updated);

      setSaveFeedback({
        type: 'success',
        message: 'Account profile details updated successfully.',
      });
    } catch (err) {
      setSaveFeedback({
        type: 'error',
        message: err.message || 'Failed to update profile details. Please try again.',
      });
    } finally {
      setIsSaving(false);
    }
  };

  const displayName = activeProfile
    ? `${formData.firstName} ${formData.surname}`.trim() || activeProfile.name
    : 'Not Configured';

  const initials = displayName !== 'Not Configured'
    ? displayName
        .split(' ')
        .filter(Boolean)
        .map((p) => p[0])
        .join('')
        .slice(0, 2)
        .toUpperCase()
    : 'U';

  const getRoleBadgeClasses = (roleSlug) => {
    switch (roleSlug) {
      case 'super_admin':
        return 'bg-[#FFF1F2] text-[#C1121F] border-[#FECACA] font-semibold';
      case 'admin':
        return 'bg-red-50 text-[#c1121f] border-red-200';
      case 'it_support':
        return 'bg-blue-50 text-blue-700 border-blue-200';
      case 'end_user':
        return 'bg-emerald-50 text-emerald-700 border-emerald-200';
      default:
        return 'bg-gray-100 text-gray-600 border-gray-300';
    }
  };

  return (
    <div className="space-y-6 max-w-4xl mx-auto">
      <form onSubmit={handleSave}>
        <Card className="p-6 space-y-6 bg-white border border-gray-200 rounded-[8px] shadow-xs">
          {/* Section 1: Identity & Avatar Card */}
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-6 border-b border-gray-100">
            <div className="flex items-center gap-4">
              <div className="w-16 h-16 rounded-full bg-red-100 text-[#ed1c24] border-2 border-red-200 flex items-center justify-center font-bold text-xl shrink-0 shadow-xs">
                {initials}
              </div>
              <div className="space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="text-lg font-bold text-gray-900 leading-snug">
                    {displayName}
                  </h3>
                  <span
                    className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold border ${getRoleBadgeClasses(
                      activeProfile?.role
                    )}`}
                  >
                    {activeProfile?.roleName || 'Unassigned Role'}
                  </span>
                </div>
                <p className="text-xs text-gray-500 font-medium flex items-center gap-2 flex-wrap">
                  <span className="font-semibold text-gray-700">{formData.email}</span>
                  <span>•</span>
                  <span>{formData.department}</span>
                  <span>•</span>
                  <span>{formData.company}</span>
                  {(activeProfile?.employeeId || activeProfile?.employee_id) && (
                    <>
                      <span>•</span>
                      <span className="font-mono font-semibold text-gray-900 bg-gray-100 px-1.5 py-0.5 rounded border border-gray-200">
                        {activeProfile.employeeId || activeProfile.employee_id}
                      </span>
                    </>
                  )}
                </p>
              </div>
            </div>

            {/* Admin / Super Admin Provisioning Button */}
            {isPrivileged && (
              <div className="shrink-0">
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  icon={UserPlus}
                  onClick={() => setIsProvisionModalOpen(true)}
                  className="flex items-center gap-1.5 shadow-xs"
                >
                  Provision Account
                </Button>
              </div>
            )}
          </div>

          {/* Section 2: Personal Information */}
          <div className="space-y-4">
            <div className="border-b border-gray-100 pb-2 flex items-center justify-between">
              <div>
                <h4 className="text-sm font-bold text-gray-900 flex items-center gap-2">
                  <User className="w-4 h-4 text-gray-400" />
                  Personal Information
                </h4>
                <p className="text-xs text-gray-500 mt-0.5">
                  Official employee identity registered in Linaheim Directory.
                </p>
              </div>
              {isReadOnlyProfile && (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-gray-100 text-gray-600 border border-gray-200">
                  <Lock className="w-3 h-3 text-gray-400" />
                  Read-Only
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <FormField
                id="profile-first-name"
                label="First Name"
                required
                error={errors.firstName}
              >
                <Input
                  id="profile-first-name"
                  value={formData.firstName}
                  onChange={(e) => handleChange('firstName', e.target.value)}
                  placeholder="First name"
                  disabled={isReadOnlyProfile}
                  readOnly={isReadOnlyProfile}
                  className={isReadOnlyProfile ? 'bg-gray-50 cursor-not-allowed text-gray-600' : ''}
                  hasError={!!errors.firstName}
                />
              </FormField>

              <FormField
                id="profile-surname"
                label="Surname"
                required
                error={errors.surname}
              >
                <Input
                  id="profile-surname"
                  value={formData.surname}
                  onChange={(e) => handleChange('surname', e.target.value)}
                  placeholder="Surname"
                  disabled={isReadOnlyProfile}
                  readOnly={isReadOnlyProfile}
                  className={isReadOnlyProfile ? 'bg-gray-50 cursor-not-allowed text-gray-600' : ''}
                  hasError={!!errors.surname}
                />
              </FormField>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <FormField
                id="profile-email"
                label="Corporate Email Address"
                required
                hint="Managed by IT Directory Services"
                error={errors.email}
              >
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-gray-400">
                    <Mail className="w-4 h-4" />
                  </div>
                  <Input
                    id="profile-email"
                    type="email"
                    value={formData.email}
                    disabled
                    readOnly
                    placeholder="email@linaheim.com"
                    className="pl-9 bg-gray-50 cursor-not-allowed text-gray-600"
                  />
                </div>
              </FormField>

              <FormField
                id="profile-phone"
                label="Contact Phone"
              >
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-gray-400">
                    <Phone className="w-4 h-4" />
                  </div>
                  <Input
                    id="profile-phone"
                    type="tel"
                    value={formData.phoneNumber}
                    onChange={(e) => handleChange('phoneNumber', e.target.value)}
                    placeholder="+63 900 000 0000"
                    disabled={isReadOnlyProfile}
                    readOnly={isReadOnlyProfile}
                    className={`pl-9 ${isReadOnlyProfile ? 'bg-gray-50 cursor-not-allowed text-gray-600' : ''}`}
                  />
                </div>
              </FormField>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <FormField
                id="profile-department"
                label="Assigned Department"
                hint="Assigned by administrator"
              >
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-gray-400">
                    <Briefcase className="w-4 h-4" />
                  </div>
                  <Input
                    id="profile-department"
                    value={formData.department}
                    disabled
                    readOnly
                    className="pl-9 bg-gray-50 cursor-not-allowed text-gray-600"
                  />
                </div>
              </FormField>

              <FormField
                id="profile-company"
                label="Company / Business Unit"
              >
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-gray-400">
                    <Building2 className="w-4 h-4" />
                  </div>
                  <Input
                    id="profile-company"
                    value={formData.company}
                    disabled
                    readOnly
                    className="pl-9 bg-gray-50 cursor-not-allowed text-gray-600"
                  />
                </div>
              </FormField>
            </div>
          </div>

          {/* Section 3: Security & Access Role */}
          <div className="space-y-4 pt-2">
            <div className="border-b border-gray-100 pb-2">
              <h4 className="text-sm font-bold text-gray-900 flex items-center gap-2">
                <Lock className="w-4 h-4 text-gray-400" />
                Access & Security Control
              </h4>
              <p className="text-xs text-gray-500 mt-0.5">
                Authentication protocols and system authorization level.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="p-3 bg-gray-50 border border-gray-200 rounded-lg">
                <span className="text-[11px] font-medium text-gray-400 uppercase tracking-wider block">
                  Identity Provider
                </span>
                <span className="text-xs font-semibold text-gray-700 mt-1 block">
                  Supabase Auth (PostgreSQL)
                </span>
              </div>

              <div className="p-3 bg-gray-50 border border-gray-200 rounded-lg">
                <span className="text-[11px] font-medium text-gray-400 uppercase tracking-wider block">
                  Access Role
                </span>
                <span className="text-xs font-semibold text-gray-800 mt-1 block">
                  {activeProfile?.roleName || 'End User'}
                </span>
              </div>

              <div className="p-3 bg-gray-50 border border-gray-200 rounded-lg">
                <span className="text-[11px] font-medium text-gray-400 uppercase tracking-wider block">
                  Security Status
                </span>
                <span className="text-xs font-semibold text-emerald-700 mt-1 flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  Active & Authenticated
                </span>
              </div>
            </div>

            <div className="p-4 bg-gray-50/80 border border-gray-200 rounded-[8px] space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div className="space-y-0.5">
                  <span className="text-xs font-bold text-gray-900 flex items-center gap-1.5">
                    <KeyRound className="w-3.5 h-3.5 text-[#ED1C24]" />
                    <span>Security • Password Management</span>
                  </span>
                  <p className="text-[11px] text-gray-500 leading-relaxed">
                    Update your current password directly or submit an assisted password change request ticket.
                  </p>
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  <Button
                    type="button"
                    variant={showSelfChangePassword ? 'secondary' : 'primary'}
                    size="sm"
                    icon={KeyRound}
                    onClick={() => {
                      setShowSelfChangePassword((prev) => !prev);
                      setPasswordFeedback(null);
                    }}
                    className={showSelfChangePassword ? '' : 'bg-[#ED1C24] hover:bg-[#C1121F] text-white'}
                  >
                    {showSelfChangePassword ? 'Hide Change Password' : 'Change Password'}
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    icon={KeyRound}
                    onClick={() => setIsPasswordWizardOpen(true)}
                    className="shrink-0 text-gray-700"
                  >
                    Request Password Reset Ticket
                  </Button>
                </div>
              </div>

              {/* Inline Self-Service Password Change Card */}
              {showSelfChangePassword && (
                <div className="p-4 bg-white border border-gray-200 rounded-[8px] space-y-3 pt-3 mt-2">
                  <h5 className="font-bold text-xs text-gray-900 border-b border-gray-100 pb-1.5">
                    Update Account Password
                  </h5>

                  {passwordFeedback && (
                    <div
                      className={`p-3 rounded-lg text-xs flex items-start gap-2 ${
                        passwordFeedback.type === 'success'
                          ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                          : 'bg-red-50 text-red-800 border border-red-200'
                      }`}
                    >
                      {passwordFeedback.type === 'success' ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                      ) : (
                        <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                      )}
                      <span>{passwordFeedback.message}</span>
                    </div>
                  )}

                  <div className="space-y-3">
                    <FormField label="Current Password" required>
                      <div className="relative">
                        <Input
                          type={showCurrentPassword ? 'text' : 'password'}
                          value={currentPassword}
                          onChange={(e) => setCurrentPassword(e.target.value)}
                          placeholder="Enter your current password"
                          disabled={isUpdatingPassword}
                          required
                        />
                        <button
                          type="button"
                          onClick={() => setShowCurrentPassword((prev) => !prev)}
                          className="absolute inset-y-0 right-0 pr-3 flex items-center text-gray-400 hover:text-gray-600 cursor-pointer"
                          tabIndex={-1}
                          aria-label={showCurrentPassword ? 'Hide current password' : 'Show current password'}
                        >
                          {showCurrentPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                    </FormField>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <FormField label="New Password" required>
                        <div className="relative">
                          <Input
                            type={showNewPassword ? 'text' : 'password'}
                            value={newPassword}
                            onChange={(e) => setNewPassword(e.target.value)}
                            placeholder="Minimum 8 characters"
                            disabled={isUpdatingPassword}
                            required
                          />
                          <button
                            type="button"
                            onClick={() => setShowNewPassword((prev) => !prev)}
                            className="absolute inset-y-0 right-0 pr-3 flex items-center text-gray-400 hover:text-gray-600 cursor-pointer"
                            tabIndex={-1}
                            aria-label={showNewPassword ? 'Hide new password' : 'Show new password'}
                          >
                            {showNewPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                          </button>
                        </div>
                      </FormField>

                      <FormField label="Confirm New Password" required>
                        <div className="relative">
                          <Input
                            type={showConfirmPassword ? 'text' : 'password'}
                            value={confirmPassword}
                            onChange={(e) => setConfirmPassword(e.target.value)}
                            placeholder="Re-enter new password"
                            disabled={isUpdatingPassword}
                            required
                          />
                          <button
                            type="button"
                            onClick={() => setShowConfirmPassword((prev) => !prev)}
                            className="absolute inset-y-0 right-0 pr-3 flex items-center text-gray-400 hover:text-gray-600 cursor-pointer"
                            tabIndex={-1}
                            aria-label={showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
                          >
                            {showConfirmPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                          </button>
                        </div>
                      </FormField>
                    </div>

                    <div className="flex flex-wrap items-center gap-4 text-[11px] pt-1">
                      <span
                        className={`inline-flex items-center gap-1 font-medium ${
                          newPassword.length === 0
                            ? 'text-gray-400'
                            : newPassword.length >= 8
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
                            : confirmPassword === newPassword
                            ? 'text-emerald-700'
                            : 'text-[#c1121f]'
                        }`}
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Passwords match</span>
                      </span>

                      <span
                        className={`inline-flex items-center gap-1 font-medium ${
                          newPassword.length === 0 || currentPassword.length === 0
                            ? 'text-gray-400'
                            : newPassword !== currentPassword
                            ? 'text-emerald-700'
                            : 'text-[#c1121f]'
                        }`}
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Different from current password</span>
                      </span>
                    </div>

                    <div className="flex items-center justify-end gap-2 pt-2 border-t border-gray-100">
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        disabled={isUpdatingPassword}
                        onClick={() => {
                          setShowSelfChangePassword(false);
                          setCurrentPassword('');
                          setNewPassword('');
                          setConfirmPassword('');
                          setPasswordFeedback(null);
                        }}
                      >
                        Cancel
                      </Button>
                      <Button
                        type="button"
                        variant="primary"
                        size="sm"
                        disabled={
                          isUpdatingPassword ||
                          !currentPassword ||
                          newPassword.length < 8 ||
                          newPassword !== confirmPassword ||
                          newPassword === currentPassword
                        }
                        onClick={async () => {
                          setIsUpdatingPassword(true);
                          setPasswordFeedback(null);
                          try {
                            const { error } = await changeOwnPassword({
                              currentPassword,
                              newPassword,
                              confirmPassword,
                            });
                            if (error) {
                              setPasswordFeedback({
                                type: 'error',
                                message: error.message || 'Failed to update password. Please verify current credentials.',
                              });
                            } else {
                              setPasswordFeedback({
                                type: 'success',
                                message: 'Password updated successfully! Temporary credentials have been cleared.',
                              });
                              setCurrentPassword('');
                              setNewPassword('');
                              setConfirmPassword('');
                              await refreshProfile();
                            }
                          } catch (err) {
                            setPasswordFeedback({
                              type: 'error',
                              message: err.message || 'An unexpected error occurred while updating your password.',
                            });
                          } finally {
                            setIsUpdatingPassword(false);
                          }
                        }}
                        className="bg-[#ED1C24] hover:bg-[#C1121F] text-white"
                      >
                        {isUpdatingPassword ? 'Saving Changes...' : 'Save Changes'}
                      </Button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Feedback message */}
          {saveFeedback && (
            <div
              className={`p-3.5 rounded-lg flex items-start gap-2.5 text-xs ${
                saveFeedback.type === 'success'
                  ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                  : 'bg-red-50 text-red-800 border border-red-200'
              }`}
            >
              {saveFeedback.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              ) : (
                <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
              )}
              <p className="font-medium">{saveFeedback.message}</p>
            </div>
          )}

          {/* Bottom Action Area */}
          {!isReadOnlyProfile ? (
            <div className="pt-4 border-t border-gray-100 flex items-center justify-end gap-3">
              <Button
                type="submit"
                variant="primary"
                icon={Save}
                disabled={isSaving}
                className="w-full sm:w-auto"
              >
                {isSaving ? 'Saving...' : 'Save Changes'}
              </Button>
            </div>
          ) : (
            <div
              data-testid="profile-readonly-footer"
              className="pt-4 border-t border-gray-100 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 text-xs"
            >
              <div className="flex items-center gap-2 text-gray-500">
                <Lock className="w-4 h-4 text-gray-400 shrink-0" />
                <span>Need to update your profile? Direct edits are restricted. Please submit a request.</span>
              </div>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                icon={FileText}
                onClick={handleRequestProfileUpdate}
                className="w-full sm:w-auto text-[#ed1c24] hover:text-[#c1121f] border-red-200 hover:bg-red-50 font-semibold"
              >
                Request Profile Update
              </Button>
            </div>
          )}
        </Card>
      </form>

      {/* Section 4: Directory & Account Lifecycle Management (Admin & Super Admin Only) */}
      {isPrivileged && (
        <Card className="p-6 space-y-4 bg-white border border-gray-200 rounded-[8px] shadow-xs">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 border-b border-gray-100 pb-3">
            <div>
              <h4 className="text-sm font-bold text-gray-900 flex items-center gap-2">
                <Users className="w-4 h-4 text-gray-500" />
                Directory & Account Lifecycle Management
              </h4>
              <p className="text-xs text-gray-500 mt-0.5">
                Deactivating an account blocks sign-in immediately while keeping all tickets, replies, work notes, and audit logs attributed.
              </p>
            </div>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={loadDirectory}
              disabled={isDirectoryLoading}
              className="flex items-center gap-1.5 shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isDirectoryLoading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </Button>
          </div>

          {directoryFeedback && (
            <div
              className={`p-3 rounded-lg flex items-start gap-2.5 text-xs ${
                directoryFeedback.type === 'success'
                  ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                  : 'bg-red-50 text-red-800 border border-red-200'
              }`}
            >
              {directoryFeedback.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              ) : (
                <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
              )}
              <span>{directoryFeedback.message}</span>
            </div>
          )}

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-gray-100 text-gray-500 uppercase tracking-wider text-[11px]">
                  <th className="py-2 pr-3 font-semibold">Employee</th>
                  <th className="py-2 px-3 font-semibold">Role</th>
                  <th className="py-2 px-3 font-semibold">Department</th>
                  <th className="py-2 px-3 font-semibold">Status</th>
                  <th className="py-2 pl-3 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {directoryUsers.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-6 text-center text-gray-400">
                      {isDirectoryLoading ? 'Loading directory accounts...' : 'No directory accounts loaded.'}
                    </td>
                  </tr>
                ) : (
                  directoryUsers.map((dirUser) => {
                    const isSelf = dirUser.id === profile?.id;
                    const allowStatusToggle = canManageStatusFor(dirUser);
                    const allowHardDelete = canPermanentlyDelete(dirUser);
                    const isBusy = pendingActionUserId === dirUser.id;

                    return (
                      <tr key={dirUser.id} className="hover:bg-gray-50/70">
                        <td className="py-2.5 pr-3">
                          <div className="font-semibold text-gray-900 flex items-center gap-1.5">
                            <span>{dirUser.name}</span>
                            {isSelf && (
                              <span className="px-1.5 py-0.5 text-[10px] rounded bg-gray-100 text-gray-600 font-medium">
                                You
                              </span>
                            )}
                          </div>
                          <div className="text-gray-500">{dirUser.email}</div>
                        </td>
                        <td className="py-2.5 px-3">
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold border ${getRoleBadgeClasses(
                              dirUser.role
                            )}`}
                          >
                            {dirUser.roleName}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-gray-600">{dirUser.department}</td>
                        <td className="py-2.5 px-3">
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                              dirUser.isActive
                                ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                : 'bg-gray-100 text-gray-600 border border-gray-200'
                            }`}
                          >
                            {dirUser.isActive ? 'Active' : 'Deactivated'}
                          </span>
                        </td>
                        <td className="py-2.5 pl-3 text-right">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            {allowStatusToggle ? (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleToggleActiveStatus(dirUser)}
                                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold border transition-colors cursor-pointer disabled:opacity-50 ${
                                  dirUser.isActive
                                    ? 'border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100'
                                    : 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                                }`}
                              >
                                {dirUser.isActive ? (
                                  <>
                                    <UserX className="w-3.5 h-3.5" />
                                    <span>Deactivate</span>
                                  </>
                                ) : (
                                  <>
                                    <UserCheck className="w-3.5 h-3.5" />
                                    <span>Reactivate</span>
                                  </>
                                )}
                              </button>
                            ) : (
                              <span className="text-[11px] text-gray-400 italic">Protected</span>
                            )}

                            {allowHardDelete && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => {
                                  setDeleteCandidate(dirUser);
                                  setDeleteReason('');
                                }}
                                title="Permanently delete unused account (Super Admin only)"
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-semibold border border-red-200 bg-red-50 text-[#c1121f] hover:bg-red-100 transition-colors cursor-pointer disabled:opacity-50"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                <span>Delete</span>
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* Permanent Account Deletion Confirmation Modal (Super Admin Only) */}
      {isSuperAdmin && deleteCandidate && (
        <Modal
          isOpen={Boolean(deleteCandidate)}
          onClose={() => {
            if (!pendingActionUserId) {
              setDeleteCandidate(null);
              setDeleteReason('');
            }
          }}
          title="Confirm Permanent Account Deletion"
          className="max-w-md"
        >
          <form onSubmit={handleConfirmPermanentDelete} className="space-y-4 text-xs">
            <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 space-y-1">
              <div className="font-bold flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                <span>Deactivation Recommended for Historical Accounts</span>
              </div>
              <p className="leading-relaxed">
                Permanently deleting <strong>{deleteCandidate.name}</strong> ({deleteCandidate.email}) removes their Supabase Auth login and profile record. Existing tickets, comments, work notes, and audit logs will be preserved with their denormalized author names (`SET NULL` foreign key).
              </p>
            </div>

            <FormField label="Audit Reason (Recorded in Security Audit Log)" required>
              <Input
                type="text"
                placeholder="e.g. Duplicate test account provisioned in error"
                value={deleteReason}
                onChange={(e) => setDeleteReason(e.target.value)}
                required
              />
            </FormField>

            <div className="pt-2 flex items-center justify-end gap-2 border-t border-gray-100">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => {
                  setDeleteCandidate(null);
                  setDeleteReason('');
                }}
                disabled={Boolean(pendingActionUserId)}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                variant="primary"
                size="sm"
                disabled={Boolean(pendingActionUserId) || !deleteReason.trim()}
                className="flex items-center gap-1.5 bg-[#c1121f] hover:bg-[#a60f1b]"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{pendingActionUserId ? 'Deleting...' : 'Permanently Delete'}</span>
              </Button>
            </div>
          </form>
        </Modal>
      )}

      {/* Account Provisioning Modal */}
      {isPrivileged && (
        <AccountProvisioningModal
          isOpen={isProvisionModalOpen}
          onClose={() => setIsProvisionModalOpen(false)}
          onUserProvisioned={() => {
            setSaveFeedback({
              type: 'success',
              message: 'Account successfully provisioned in Linaheim Directory.',
            });
            loadDirectory();
          }}
        />
      )}

      {/* Multi-Step Change Password Request Wizard Modal */}
      <Modal
        isOpen={isPasswordWizardOpen}
        onClose={() => setIsPasswordWizardOpen(false)}
        title="Change Password Request Wizard"
        className="max-w-lg"
      >
        <ChangePasswordRequestWizard
          initialProfile={activeProfile}
          requestSource="Account Settings"
          storageKey={`linaheim_profile_pwd_wizard_${activeProfile?.id || 'user'}`}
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
