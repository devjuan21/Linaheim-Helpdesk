import React, { useState } from 'react';
import { useNavigate, useLocation, Link } from 'react-router-dom';
import {
  Eye,
  EyeOff,
  AlertCircle,
  RefreshCw,
  X
} from 'lucide-react';
import LinaheimLogo from '../../components/ui/LinaheimLogo';
import ThemeToggle from '../../components/ui/ThemeToggle';
import { useAuth } from '../../context/useAuth';
import { useToast } from '../../context/useToast';
import { getRoleHomePath } from '../../context/AuthContext';

export default function Login() {
  const { login, isAuthenticated, role, profile } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const location = useLocation();

  // Determine authorized destination helper
  const resolveTargetDestination = (userRole) => {
    const rawFrom = location.state?.from?.pathname;
    if (rawFrom && rawFrom !== '/' && rawFrom !== '/login') {
      // Validate that referral matches user role realm
      if (userRole === 'super_admin' && rawFrom.startsWith('/super-admin')) return rawFrom;
      if (userRole === 'admin' && rawFrom.startsWith('/admin')) return rawFrom;
      if (userRole === 'it_support' && rawFrom.startsWith('/it-support')) return rawFrom;
      if (userRole === 'end_user' && !rawFrom.startsWith('/admin') && !rawFrom.startsWith('/super-admin') && !rawFrom.startsWith('/it-support')) return rawFrom;
    }
    return getRoleHomePath(userRole);
  };

  // Form states
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(true);
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');

  // If already authenticated, redirect immediately to role-specific dashboard
  React.useEffect(() => {
    if (isAuthenticated) {
      const userRole = role || profile?.role;
      navigate(resolveTargetDestination(userRole), { replace: true });
    }
  }, [isAuthenticated, role, profile, navigate]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErrorMessage('');

    const cleanEmail = email.trim();
    if (!cleanEmail) {
      setErrorMessage('Please enter your company email address.');
      return;
    }

    if (!password) {
      setErrorMessage('Please enter your password.');
      return;
    }

    // Email format validation
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(cleanEmail)) {
      setErrorMessage('Please enter a valid email address.');
      return;
    }

    setIsLoading(true);

    try {
      const result = await login({
        email: cleanEmail,
        password,
      });

      if (!result.success) {
        if (import.meta.env.DEV && (result.errorCode || result.status)) {
          console.warn('[Auth SignIn Failure]', {
            code: result.errorCode,
            status: result.status,
            detail: result.rawMessage || result.error,
          });
        }
        const errMsg = result.error || 'Failed to sign in. Please try again.';
        if (
          result.errorCode === 'invalid_credentials' ||
          errMsg === 'Invalid email or password. Please verify your credentials.'
        ) {
          setErrorMessage('');
          showToast(errMsg, 'error', 5000);
          return;
        }
        setErrorMessage(errMsg);
        return;
      }

      const destination = resolveTargetDestination(result.profile?.role);
      navigate(destination, { replace: true });
    } catch {
      setErrorMessage('An unexpected network or server error occurred. Please try again.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <main className="box relative min-h-screen bg-[#f9fafb] flex items-center justify-center p-4 sm:p-6">
      <div className="fixed top-4 right-4 z-20">
        <ThemeToggle />
      </div>
      {/* Login Card Container matching Linaheim branding */}
      <section
        className="login-container w-full max-w-[440px] bg-white rounded-[8px] shadow-[0_4px_20px_rgba(0,0,0,0.06)] border border-gray-200 p-6 sm:p-10 animate-in fade-in zoom-in-95 duration-150"
        aria-labelledby="login-heading"
      >
        {/* Brand Logo */}
        <div className="flex justify-center mb-4">
          <LinaheimLogo imgSize="w-11 h-11" />
        </div>

        {/* Heading */}
        <h1
          id="login-heading"
          className="text-2xl font-semibold text-[#c1121f] text-center mb-6"
        >
          Welcome back!
        </h1>

        {/* Error Alert */}
        {errorMessage && (
          <div
            className="error-message mb-5 p-3 rounded-lg bg-red-50 border border-red-200 text-[#c1121f] text-xs font-medium flex items-center justify-between gap-2 animate-in fade-in duration-100"
            id="error-message"
            role="alert"
          >
            <div className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMessage}</span>
            </div>
            <button
              type="button"
              onClick={() => setErrorMessage('')}
              className="text-red-400 hover:text-red-700 cursor-pointer p-0.5"
              aria-label="Dismiss error"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Login Form */}
        <form id="login-form" onSubmit={handleSubmit}>
          {/* Email input */}
          <div className="input-box mb-4">
            <label
              htmlFor="email"
              className="block text-xs font-semibold text-gray-800 mb-1.5"
            >
              Email
            </label>
            <input
              type="email"
              id="email"
              name="email"
              autoComplete="username"
              required
              autoFocus
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                if (errorMessage) setErrorMessage('');
              }}
              placeholder="user@example.com"
              className="w-full h-11 px-3.5 text-sm bg-white border border-gray-300 rounded-lg outline-none text-gray-800 placeholder:text-gray-400 focus:border-[#c1121f] focus:ring-1 focus:ring-[#c1121f] transition-all"
            />
          </div>

          {/* Password input */}
          <div className="input-box mb-5">
            <label
              htmlFor="password"
              className="block text-xs font-semibold text-gray-800 mb-1.5"
            >
              Password
            </label>
            <div className="relative">
              <input
                type={showPassword ? 'text' : 'password'}
                id="password"
                name="password"
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  if (errorMessage) setErrorMessage('');
                }}
                placeholder="••••••••"
                className="w-full h-11 px-3.5 pr-10 text-sm bg-white border border-gray-300 rounded-lg outline-none text-gray-800 placeholder:text-gray-400 focus:border-[#c1121f] focus:ring-1 focus:ring-[#c1121f] transition-all"
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="absolute inset-y-0 right-0 pr-3 flex items-center text-gray-500 hover:text-gray-700 transition-colors cursor-pointer rounded-r-lg"
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                aria-pressed={showPassword}
              >
                {showPassword ? (
                  <EyeOff className="w-4 h-4" aria-hidden="true" />
                ) : (
                  <Eye className="w-4 h-4" aria-hidden="true" />
                )}
              </button>
            </div>
          </div>

          {/* Submit button */}
          <button
            type="submit"
            disabled={isLoading}
            aria-busy={isLoading ? 'true' : undefined}
            className="login-btn w-full h-[46px] rounded-lg bg-[#ed1c24] hover:bg-[#c1121f] active:scale-[0.99] text-white font-semibold text-sm tracking-wide transition-all flex items-center justify-center gap-2 cursor-pointer shadow-xs disabled:opacity-75 disabled:cursor-not-allowed"
          >
            {isLoading ? (
              <>
                <RefreshCw className="w-4 h-4 animate-spin" aria-hidden="true" />
                <span>Signing in...</span>
              </>
            ) : (
              'LOGIN'
            )}
          </button>

          {/* Remember me & Forgot Password options */}
          <div className="login-options flex flex-wrap items-center justify-between gap-2 mt-5 text-xs">
            <label className="remember-me inline-flex items-center gap-2 cursor-pointer select-none text-gray-700">
              <input
                type="checkbox"
                name="remember"
                checked={rememberMe}
                onChange={(e) => setRememberMe(e.target.checked)}
                className="w-4 h-4 rounded border-gray-300 text-[#ed1c24] accent-[#ed1c24] cursor-pointer"
              />
              <span>Keep me logged in</span>
            </label>

            <Link
              to="/forgot-password"
              className="forgot-password text-gray-600 hover:text-[#c1121f] hover:underline font-medium cursor-pointer transition-colors"
            >
              Forgot Password?
            </Link>
          </div>
        </form>

        {/* Support footer */}
        <div className="mt-6 pt-4 border-t border-gray-100 flex flex-wrap items-center justify-between gap-2 text-xs text-gray-500">
          <span>Linaheim IT Helpdesk Portal</span>
          <span>Need assistance? Contact IT</span>
        </div>
      </section>
    </main>
  );
}
