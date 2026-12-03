import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  KeyRound,
  Eye,
  EyeOff,
  CheckCircle2,
  AlertCircle,
  RefreshCw,
  LogOut,
  ShieldCheck,
} from 'lucide-react';
import LinaheimLogo from '../../components/ui/LinaheimLogo';
import Button from '../../components/ui/Button';
import FormField from '../../components/ui/FormField';
import Input from '../../components/ui/Input';
import { useAuth } from '../../context/useAuth';
import { useToast } from '../../context/useToast';
import { changeOwnPassword } from '../../services/authService';
import { getRoleHomePath } from '../../context/AuthContext';

/**
 * SetNewPassword Page Component.
 * Mandatory password change screen for users required to reset/change their temporary password.
 * Contains:
 *  1. Current Password
 *  2. New Password
 *  3. Confirm New Password
 * Cryptographically verifies current password via Supabase Auth / PostgreSQL RPC before updating.
 */
export default function SetNewPassword() {
  const { profile, role, refreshProfile, logout } = useAuth();
  const { toast } = useToast();
  const navigate = useNavigate();

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const [showCurrentPassword, setShowCurrentPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState(false);

  const isLengthValid = newPassword.length >= 8;
  const isDifferentFromCurrent =
    Boolean(newPassword && currentPassword && newPassword !== currentPassword);
  const isMatchValid = Boolean(confirmPassword && newPassword === confirmPassword);

  const triggerError = (msg) => {
    setError(msg);
    if (toast?.error) {
      toast.error(msg);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (isSubmitting) return;

    setError('');

    if (!currentPassword) {
      triggerError('Current password is required.');
      return;
    }

    if (!newPassword || newPassword.length < 8) {
      triggerError('New password must be at least 8 characters long.');
      return;
    }

    if (newPassword === currentPassword) {
      triggerError('New password must be different from your current password.');
      return;
    }

    if (newPassword !== confirmPassword) {
      triggerError('New password and confirmation password do not match.');
      return;
    }

    setIsSubmitting(true);
    try {
      const { error: updateErr } = await changeOwnPassword({
        currentPassword,
        newPassword,
        confirmPassword,
      });

      if (updateErr) {
        let msg = updateErr.message || 'Unable to update password. Please try again.';
        if (
          updateErr.code === '28P01' ||
          updateErr.message?.toLowerCase().includes('invalid current password')
        ) {
          msg = 'Invalid current password. Please verify the temporary password provided to you.';
        }
        triggerError(msg);
        return;
      }

      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setSuccess(true);
      if (toast?.success) {
        toast.success('Password updated successfully! Redirecting to your dashboard...');
      }

      if (typeof refreshProfile === 'function') {
        await refreshProfile();
      }

      // Allow brief moment for profile propagation, then redirect to authorized dashboard
      setTimeout(() => {
        const destination = role === 'end_user' ? '/dashboard' : getRoleHomePath(role);
        navigate(destination, { replace: true });
      }, 800);
    } catch (err) {
      const errMsg = err.message || 'An unexpected error occurred while updating your password.';
      triggerError(errMsg);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#f9fafb] flex flex-col items-center justify-center p-4 sm:p-6">
      <div className="max-w-md w-full bg-white border border-gray-200 rounded-[8px] p-6 sm:p-8 shadow-sm space-y-6">
        <div className="flex flex-col items-center text-center space-y-2">
          <LinaheimLogo />
          <div className="w-11 h-11 rounded-full bg-red-50 text-[#ed1c24] border border-red-100 flex items-center justify-center mt-2">
            <KeyRound className="w-5 h-5" />
          </div>
          <h1 className="text-lg font-bold text-gray-900 tracking-tight">
            Set New Password
          </h1>
          <p className="text-xs text-gray-500 leading-relaxed">
            Welcome, <strong className="text-gray-800">{profile?.name || profile?.email || 'User'}</strong>. For your account security, please verify your temporary credentials and set a permanent password.
          </p>
        </div>

        {error && (
          <div
            role="alert"
            className="p-3 bg-red-50 border border-red-200 text-[#c1121f] rounded-[8px] text-xs flex items-start gap-2"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {success && (
          <div
            role="status"
            className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-[8px] text-xs flex items-start gap-2"
          >
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
            <span>Password updated successfully! Redirecting to your dashboard...</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4 text-xs">
          {/* Current / Temporary Password */}
          <FormField label="Current Password" required>
            <div className="relative">
              <Input
                type={showCurrentPassword ? 'text' : 'password'}
                placeholder="Enter current or temporary password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                disabled={isSubmitting || success}
                required
                autoComplete="current-password"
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

          {/* New Password */}
          <FormField label="New Password" required>
            <div className="relative">
              <Input
                type={showNewPassword ? 'text' : 'password'}
                placeholder="Minimum 8 characters"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                disabled={isSubmitting || success}
                required
                autoComplete="new-password"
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

          {/* Confirm New Password */}
          <FormField label="Confirm New Password" required>
            <div className="relative">
              <Input
                type={showConfirmPassword ? 'text' : 'password'}
                placeholder="Re-enter new password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                disabled={isSubmitting || success}
                required
                autoComplete="new-password"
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

          {/* Live Validation Indicators */}
          <div className="space-y-1.5 pt-1 text-[11px]">
            <div
              className={`flex items-center gap-1.5 font-medium ${
                newPassword.length === 0
                  ? 'text-gray-400'
                  : isLengthValid
                  ? 'text-emerald-700'
                  : 'text-[#c1121f]'
              }`}
            >
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              <span>At least 8 characters</span>
            </div>

            <div
              className={`flex items-center gap-1.5 font-medium ${
                !currentPassword || !newPassword
                  ? 'text-gray-400'
                  : isDifferentFromCurrent
                  ? 'text-emerald-700'
                  : 'text-[#c1121f]'
              }`}
            >
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              <span>Different from current password</span>
            </div>

            <div
              className={`flex items-center gap-1.5 font-medium ${
                confirmPassword.length === 0
                  ? 'text-gray-400'
                  : isMatchValid
                  ? 'text-emerald-700'
                  : 'text-[#c1121f]'
              }`}
            >
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              <span>Passwords match</span>
            </div>
          </div>

          {/* Submit & Sign Out Actions */}
          <div className="pt-2 flex flex-col gap-2">
            <Button
              type="submit"
              variant="primary"
              disabled={isSubmitting || success}
              className="w-full justify-center flex items-center gap-2 bg-[#ed1c24] hover:bg-[#c1121f]"
            >
              {isSubmitting ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin" />
                  <span>Updating Password...</span>
                </>
              ) : (
                <>
                  <ShieldCheck className="w-4 h-4" />
                  <span>Update Password & Continue</span>
                </>
              )}
            </Button>

            <Button
              type="button"
              variant="secondary"
              disabled={isSubmitting}
              onClick={logout}
              className="w-full justify-center flex items-center gap-1.5 text-gray-600"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sign Out</span>
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
