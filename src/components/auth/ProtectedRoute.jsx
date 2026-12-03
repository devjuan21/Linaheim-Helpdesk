import React, { useState } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { ShieldAlert, RefreshCw, LogOut } from 'lucide-react';
import { useAuth } from '../../context/useAuth';
import { getRoleHomePath } from '../../context/AuthContext';
import LinaheimLogo from '../ui/LinaheimLogo';
import Button from '../ui/Button';
import FirstLoginPasswordChange from './FirstLoginPasswordChange';

/**
 * Route protection component for authenticated sessions and strict role separation.
 * Guarantees that users never enter unauthorized dashboard realms or receive invalid role fallbacks.
 */
export default function ProtectedRoute({ children, allowedRoles }) {
  const { isAuthenticated, isLoading, role, profile, hasRoleConfigurationError, refreshProfile, logout } = useAuth();
  const location = useLocation();
  const [isRetrying, setIsRetrying] = useState(false);

  // 1. While authentication and profile role are initializing, show branded loading screen
  if (isLoading) {
    return (
      <div className="min-h-screen bg-gray-50 flex flex-col items-center justify-center p-4">
        <div className="flex flex-col items-center gap-4 animate-in fade-in duration-200">
          <LinaheimLogo imgSize="w-14 h-14" />
          <div className="flex items-center gap-2 text-sm font-medium text-gray-500">
            <div className="w-2 h-2 rounded-full bg-[#c1121f] animate-ping" />
            <span>Verifying secure session & role authorization...</span>
          </div>
        </div>
      </div>
    );
  }

  // 2. If unauthenticated, redirect to login page with referral location
  if (!isAuthenticated) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  // 3. If authenticated but role cannot be authoritatively resolved, display configuration error
  if (hasRoleConfigurationError || !role) {
    const handleRetry = async () => {
      setIsRetrying(true);
      try {
        await refreshProfile();
      } finally {
        setIsRetrying(false);
      }
    };

    return (
      <div className="min-h-screen bg-gray-50 flex flex-col items-center justify-center p-4 sm:p-6">
        <div className="max-w-md w-full bg-white border border-gray-200 rounded-[8px] p-6 sm:p-8 shadow-sm text-center space-y-6">
          <div className="flex justify-center">
            <LinaheimLogo />
          </div>

          <div className="w-12 h-12 rounded-full bg-amber-50 text-amber-600 border border-amber-200 flex items-center justify-center mx-auto">
            <ShieldAlert className="w-6 h-6" />
          </div>

          <div className="space-y-2">
            <h2 className="text-lg font-bold text-gray-900 tracking-tight">
              Role Verification Required
            </h2>
            <p className="text-xs text-gray-600 leading-relaxed">
              Your account authenticated successfully, but an authoritative role assignment could not be verified in the Linaheim Helpdesk directory.
            </p>
            <p className="text-[11px] text-gray-400">
              For system integrity, access to dashboard modules is withheld until an administrator confirms your role.
            </p>
          </div>

          <div className="flex flex-col sm:flex-row items-center gap-3 pt-2">
            <Button
              type="button"
              variant="primary"
              className="w-full justify-center flex items-center gap-2"
              disabled={isRetrying}
              onClick={handleRetry}
            >
              <RefreshCw className={`w-4 h-4 ${isRetrying ? 'animate-spin' : ''}`} />
              <span>{isRetrying ? 'Retrying...' : 'Retry Verification'}</span>
            </Button>
            <Button
              type="button"
              variant="outline"
              className="w-full justify-center flex items-center gap-2 text-gray-600"
              onClick={logout}
            >
              <LogOut className="w-4 h-4" />
              <span>Sign Out</span>
            </Button>
          </div>
        </div>
      </div>
    );
  }

  // 4. Enforce mandatory temporary password change (database-backed flag)
  if (profile?.mustChangePassword) {
    if (location.pathname !== '/set-new-password') {
      return <Navigate to="/set-new-password" replace />;
    }
    return children || <FirstLoginPasswordChange />;
  }

  // 4b. Prevent accessing /set-new-password if no password change is required
  if (location.pathname === '/set-new-password') {
    const destination = getRoleHomePath(role);
    return <Navigate to={destination} replace />;
  }

  // 5. If role restrictions are specified, enforce strict role boundaries
  if (allowedRoles && allowedRoles.length > 0) {
    const isAuthorized = allowedRoles.includes(role);

    if (!isAuthorized) {
      // Role is not permitted in this realm: route immediately to authorized dashboard
      const authorizedDestination = getRoleHomePath(role);
      return <Navigate to={authorizedDestination} replace />;
    }
  }

  return children;
}
