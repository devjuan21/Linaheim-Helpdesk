import React, { useState, useRef, useEffect } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import {
  User,
  ChevronDown,
  LogOut,
  LogIn,
  RefreshCw
} from 'lucide-react';
import { useAuth } from '../../context/useAuth';

export default function AccountDropdown() {
  const { profile, logout, isAuthenticated } = useAuth();
  const navigate = useNavigate();
  const [menuOpen, setMenuOpen] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);

  const dropdownRef = useRef(null);

  // Close dropdown when clicking outside or pressing Escape
  useEffect(() => {
    function handleClickOutside(event) {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target)) {
        setMenuOpen(false);
      }
    }
    function handleKeyDown(event) {
      if (event.key === 'Escape') {
        setMenuOpen(false);
      }
    }
    if (menuOpen) {
      document.addEventListener('mousedown', handleClickOutside);
      window.addEventListener('keydown', handleKeyDown);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [menuOpen]);

  // Compute initials for avatar badge if a real profile is present
  const initials = profile?.name
    ? profile.name
        .split(' ')
        .filter(Boolean)
        .map((part) => part[0])
        .join('')
        .slice(0, 2)
        .toUpperCase()
    : null;

  const handleLogout = async () => {
    setIsLoggingOut(true);
    setMenuOpen(false);
    try {
      await logout();
      navigate('/login', { replace: true });
    } finally {
      setIsLoggingOut(false);
    }
  };

  const getRoleBadgeColor = (role) => {
    switch (role) {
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

  const getProfilePath = (role) => {
    switch (role) {
      case 'super_admin':
        return '/super-admin/profile';
      case 'admin':
        return '/admin/profile';
      case 'it_support':
        return '/it-support/profile';
      default:
        return '/profile';
    }
  };

  const profilePath = getProfilePath(profile?.role);

  return (
    <div className="relative" ref={dropdownRef}>
      {/* Profile Trigger Button */}
      <button
        type="button"
        onClick={() => setMenuOpen(!menuOpen)}
        className="flex items-center gap-2 p-1.5 sm:px-3 sm:py-1.5 rounded-lg text-gray-700 hover:bg-gray-100 active:scale-95 transition-all cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#ed1c24] border border-transparent hover:border-gray-200"
        aria-label="Account options menu"
        aria-haspopup="menu"
        aria-expanded={menuOpen}
      >
        <div
          className={`w-8 h-8 rounded-full flex items-center justify-center font-bold text-xs shrink-0 border ${
            profile
              ? 'bg-red-50 text-[#ed1c24] border-red-200'
              : 'bg-gray-100 text-gray-500 border-gray-200'
          }`}
        >
          {initials ? initials : <User className="w-4 h-4 text-gray-500" />}
        </div>
        <div className="hidden sm:flex flex-col text-left">
          <span className="text-xs font-semibold text-gray-900 leading-tight truncate max-w-[120px]">
            {profile?.name || 'User'}
          </span>
          <span className="text-[10px] text-gray-500 leading-tight">
            {profile?.roleName || 'Unassigned Role'}
          </span>
        </div>
        <ChevronDown
          className={`w-3.5 h-3.5 text-gray-400 transition-transform duration-200 ${
            menuOpen ? 'rotate-180 text-gray-600' : ''
          }`}
        />
      </button>

      {/* Dropdown Menu */}
      {menuOpen && (
        <div className="absolute right-0 mt-2 w-72 sm:w-80 bg-white rounded-[8px] shadow-xl border border-gray-200 py-2 z-50 animate-in fade-in slide-in-from-top-2 duration-150">
          {/* Current Account Information */}
          <div className="px-4 py-3 border-b border-gray-100 bg-gray-50/60">
            <div className="flex items-start gap-3">
              <div
                className={`w-10 h-10 rounded-full flex items-center justify-center font-bold text-sm shrink-0 border ${
                  profile
                    ? 'bg-red-100 text-[#ed1c24] border-red-200'
                    : 'bg-gray-200 text-gray-500 border-gray-300'
                }`}
              >
                {initials ? initials : <User className="w-5 h-5" />}
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between gap-1">
                  <p className="text-sm font-bold text-gray-900 truncate">
                    {profile?.name || 'Authenticated User'}
                  </p>
                  <span
                    className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-semibold border ${getRoleBadgeColor(
                      profile?.role
                    )}`}
                  >
                    {profile?.roleName || 'Unassigned Role'}
                  </span>
                </div>
                <p className="text-xs text-gray-500 truncate mt-0.5">
                  {profile?.email || ''}
                </p>
                {profile?.department && (
                  <p className="text-[11px] text-gray-400 truncate mt-0.5">
                    {profile.department} • {profile.company || 'Linaheim Corporate'}
                  </p>
                )}
              </div>
            </div>
          </div>

          {/* Actions: My Account Profile & Sign Out */}
          <div className="p-1.5 space-y-1">
            <Link
              to={profilePath}
              onClick={() => setMenuOpen(false)}
              className="w-full flex items-center gap-3 px-3 py-2 rounded-lg text-xs font-medium text-gray-700 hover:text-gray-900 hover:bg-gray-100/90 transition-all cursor-pointer text-left"
            >
              <div className="w-7 h-7 rounded-lg bg-gray-100 text-gray-600 flex items-center justify-center shrink-0">
                <User className="w-4 h-4" />
              </div>
              <div className="flex-1 min-w-0">
                <div className="font-semibold text-gray-800">My Account Profile</div>
                <div className="text-[10px] text-gray-400">View role and department</div>
              </div>
            </Link>

            {isAuthenticated ? (
              <button
                type="button"
                onClick={handleLogout}
                disabled={isLoggingOut}
                className="w-full flex items-center gap-3 px-3 py-2 rounded-lg text-xs font-medium transition-all text-left text-red-600 hover:bg-red-50 hover:text-red-700 cursor-pointer disabled:opacity-50"
              >
                <div className="w-7 h-7 rounded-lg bg-red-50 text-red-600 flex items-center justify-center shrink-0">
                  {isLoggingOut ? (
                    <RefreshCw className="w-4 h-4 animate-spin" />
                  ) : (
                    <LogOut className="w-4 h-4" />
                  )}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="font-semibold">{isLoggingOut ? 'Signing out...' : 'Sign Out'}</div>
                  <div className="text-[10px] text-gray-400">End your session securely</div>
                </div>
              </button>
            ) : (
              <Link
                to="/login"
                onClick={() => setMenuOpen(false)}
                className="w-full flex items-center gap-3 px-3 py-2 rounded-lg text-xs font-medium transition-all text-left text-emerald-700 hover:bg-emerald-50 cursor-pointer"
              >
                <div className="w-7 h-7 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
                  <LogIn className="w-4 h-4" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="font-semibold text-emerald-800">Sign In</div>
                  <div className="text-[10px] text-gray-500">Access your IT account</div>
                </div>
              </Link>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
