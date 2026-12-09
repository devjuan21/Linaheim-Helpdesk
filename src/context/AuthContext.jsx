import React, { createContext, useState, useEffect, useCallback } from 'react';
import { supabase } from '../utils/supabase';
import { fetchUserProfile, signIn as apiSignIn, signOut as apiSignOut, getRoleHomePath } from '../services/authService';
import { reconnectRealtimeHub, resetRealtimeHub } from '../services/realtimeService';

export { getRoleHomePath };

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [session, setSession] = useState(null);
  const [user, setUser] = useState(null);
  const [profile, setProfile] = useState(null);
  const [isLoading, setIsLoading] = useState(true);

  // Load and refresh user profile from database
  const refreshProfile = useCallback(async (userId) => {
    if (!userId) {
      setProfile(null);
      return null;
    }
    const userProfile = await fetchUserProfile(userId);
    if (userProfile && !userProfile.isActive) {
      await apiSignOut();
      setSession(null);
      setUser(null);
      setProfile(null);
      return null;
    }
    setProfile(userProfile);
    return userProfile;
  }, []);

  // Initialize session on mount and subscribe to auth state changes
  useEffect(() => {
    let isMounted = true;

    async function initAuth() {
      try {
        const { data: { session: initialSession }, error } = await supabase.auth.getSession();
        if (error) {
          console.error('Session initialization error:', error.message);
        }

        if (isMounted) {
          setSession(initialSession);
          setUser(initialSession?.user || null);

          if (initialSession?.user?.id) {
            await refreshProfile(initialSession.user.id);
          } else {
            setProfile(null);
          }
        }
      } catch (err) {
        console.error('Failed to restore authentication session:', err);
      } finally {
        if (isMounted) {
          setIsLoading(false);
        }
      }
    }

    initAuth();

    // Setup reactive auth state listener
    const { data: { subscription } } = supabase.auth.onAuthStateChange(async (event, newSession) => {
      if (!isMounted) return;

      setSession(newSession);
      setUser(newSession?.user || null);

      if (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED' || event === 'USER_UPDATED') {
        // Keeps the Realtime JWT current and retries only channels that are NOT connected.
        // (supabase-js emits SIGNED_IN on every tab refocus; healthy channels must be left alone.)
        reconnectRealtimeHub(newSession?.access_token || null);
        if (newSession?.user?.id) {
          await refreshProfile(newSession.user.id);
        }
      } else if (event === 'SIGNED_OUT') {
        resetRealtimeHub();
        setProfile(null);
      }

      setIsLoading(false);
    });

    return () => {
      isMounted = false;
      subscription?.unsubscribe();
    };
  }, [refreshProfile]);

  // Sign in wrapper
  const login = async ({ email, password }) => {
    setIsLoading(true);
    try {
      const { data, error } = await apiSignIn({ email, password });
      if (error) {
        return {
          success: false,
          error: error.message,
          errorCode: error.code || null,
          status: error.status || null,
          rawMessage: error.rawMessage || error.message,
        };
      }

      setSession(data.session);
      setUser(data.user);
      setProfile(data.profile);
      return { success: true, profile: data.profile };
    } catch (err) {
      return {
        success: false,
        error: err.message || 'An unexpected error occurred during sign in.',
        errorCode: err.code || 'unexpected_error',
      };
    } finally {
      setIsLoading(false);
    }
  };

  // Sign out wrapper
  const logout = async () => {
    setIsLoading(true);
    try {
      await apiSignOut();
      setSession(null);
      setUser(null);
      setProfile(null);
    } catch (err) {
      console.error('Error during logout:', err);
    } finally {
      setIsLoading(false);
    }
  };

  // STRICT INVARIANT: Never silently default to 'end_user' if unverified or missing
  const role = profile?.hasValidRole ? profile.role : null;
  const roleName = profile?.roleName || null;
  const hasValidRole = Boolean(profile?.hasValidRole);
  const hasRoleConfigurationError = Boolean(session && profile && !profile.hasValidRole);
  const isAuthenticated = Boolean(session && profile && profile.isActive);

  const value = {
    session,
    user,
    profile,
    role,
    roleName,
    hasValidRole,
    hasRoleConfigurationError,
    isAuthenticated,
    isLoading,
    login,
    logout,
    refreshProfile: () => refreshProfile(user?.id),
    getHomePath: () => getRoleHomePath(role),
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export { AuthContext };
export default AuthProvider;
