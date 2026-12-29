import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { onAuthStateChanged, type User as FirebaseUser } from 'firebase/auth';
import type { AuthUser } from '../types';
import { auth, logOut, signInWithGoogle as firebaseSignInWithGoogle } from '../lib/firebase';
import { getSupabaseClient, isSupabaseClientConfigured } from '../lib/supabase';
import {
  clearSessionAccessToken,
  getSessionAccessToken,
  setSessionAccessToken,
} from '../lib/sessionToken';
import { fetchCurrentUser } from '../services/api';
import { logAuthClientEvent } from '../services/authApi';

interface AuthContextValue {
  loading: boolean;
  authenticated: boolean;
  user: AuthUser | null;
  profileCompleted: boolean;
  localBackendAllowed: boolean;
  signInWithGoogle: () => Promise<void>;
  setAuthenticatedSession: (payload: {
    accessToken: string;
    expiresAt?: number | null;
    user: AuthUser;
    profileCompleted?: boolean;
  }) => void;
  refreshProfile: () => Promise<AuthUser | null>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function mapFirebaseUser(fbUser: FirebaseUser): AuthUser {
  const fullName = fbUser.displayName?.trim() || fbUser.email?.split('@')[0] || 'Foydalanuvchi';
  const parts = fullName.split(/\s+/);
  return {
    id: fbUser.uid,
    firstName: parts[0] || 'Foydalanuvchi',
    lastName: parts.slice(1).join(' '),
    username: '',
    email: fbUser.email || '',
    photoUrl: fbUser.photoURL || undefined,
    emailVerified: Boolean(fbUser.emailVerified),
    profileCompleted: false,
    provider: 'google',
  };
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [loading, setLoading] = useState(true);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [profileCompleted, setProfileCompleted] = useState(false);
  const [localBackendAllowed, setLocalBackendAllowed] = useState(false);

  const syncMe = useCallback(async (fallbackUser?: AuthUser): Promise<AuthUser | null> => {
    const synced = await fetchCurrentUser();
    if (synced.ok && synced.user) {
      const completed = Boolean(synced.user.profileCompleted);
      setUser(synced.user);
      setProfileCompleted(completed);
      if (typeof synced.localBackendAllowed === 'boolean') {
        setLocalBackendAllowed(synced.localBackendAllowed);
      }
      return synced.user;
    }
    if (fallbackUser) {
      setUser(fallbackUser);
      setProfileCompleted(Boolean(fallbackUser.profileCompleted));
      return fallbackUser;
    }
    return null;
  }, []);

  useEffect(() => {
    let active = true;
    let supabaseHandled = false;

    const bootstrapSupabaseUrlSession = async () => {
      const supabase = getSupabaseClient();
      if (!supabase) return false;
      try {
        // Check if returning from a Supabase OAuth redirect (#access_token or ?code=)
        const hasOAuthParams =
          typeof window !== 'undefined' &&
          (window.location.hash.includes('access_token=') ||
            window.location.search.includes('code='));
        if (!hasOAuthParams) return false;

        const { data, error } = await supabase.auth.getSession();
        if (error || !data?.session?.access_token) return false;

        setSessionAccessToken(data.session.access_token, data.session.expires_at ?? null);
        // Clean sensitive OAuth hash/query tokens from URL immediately
        if (typeof window !== 'undefined') {
          window.history.replaceState({}, document.title, window.location.pathname);
        }
        const syncedUser = await syncMe();
        if (!active) return true;
        if (syncedUser) {
          void logAuthClientEvent({
            eventType: 'google_oauth_start',
            email: syncedUser.email,
            provider: 'google',
          });
          setLoading(false);
          return true;
        }
        clearSessionAccessToken();
      } catch {
        clearSessionAccessToken();
      }
      return false;
    };

    void bootstrapSupabaseUrlSession().then((handled) => {
      supabaseHandled = handled;
    });

    const unsubscribe = onAuthStateChanged(auth, async (fbUser) => {
      if (!active) return;
      if (supabaseHandled || getSessionAccessToken()) {
        setLoading(false);
        return;
      }
      if (!fbUser) {
        setUser(null);
        setProfileCompleted(false);
        setLoading(false);
        return;
      }

      const mapped = mapFirebaseUser(fbUser);
      setUser(mapped);
      await syncMe(mapped);
      if (!active) return;
      setLoading(false);
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, [syncMe]);

  const signInWithGoogle = useCallback(async () => {
    void logAuthClientEvent({ eventType: 'google_oauth_start', provider: 'google' });
    const inIframe = typeof window !== 'undefined' && window.top !== window.self;
    const supabase = getSupabaseClient();

    // Outside iframe, prefer Supabase Google OAuth redirect; inside iframe, use popup fallback
    if (isSupabaseClientConfigured && supabase && !inIframe) {
      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: `${window.location.origin}/login?oauth=google`,
          queryParams: { access_type: 'offline', prompt: 'select_account' },
        },
      });
      if (!error) return;
    }

    try {
      await firebaseSignInWithGoogle();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Google OAuth xatoligi';
      void logAuthClientEvent({
        eventType: 'google_oauth_failed',
        errorMessage: msg,
        provider: 'google',
      });
      throw err;
    }
  }, []);

  const setAuthenticatedSession = useCallback(
    (payload: {
      accessToken: string;
      expiresAt?: number | null;
      user: AuthUser;
      profileCompleted?: boolean;
    }) => {
      setSessionAccessToken(payload.accessToken, payload.expiresAt ?? null);
      setUser(payload.user);
      setProfileCompleted(
        typeof payload.profileCompleted === 'boolean'
          ? payload.profileCompleted
          : Boolean(payload.user.profileCompleted)
      );
      setLoading(false);
    },
    []
  );

  const refreshProfile = useCallback(async () => {
    return syncMe(user ?? undefined);
  }, [syncMe, user]);

  const signOut = useCallback(async () => {
    const email = user?.email;
    clearSessionAccessToken();
    const supabase = getSupabaseClient();
    if (supabase) {
      await supabase.auth.signOut().catch(() => {});
    }
    await logOut().catch(() => {});
    setUser(null);
    setProfileCompleted(false);
    void logAuthClientEvent({ eventType: 'logout', email, provider: user?.provider });
  }, [user]);

  return (
    <AuthContext.Provider
      value={{
        loading,
        authenticated: Boolean(user),
        user,
        profileCompleted,
        localBackendAllowed,
        signInWithGoogle,
        setAuthenticatedSession,
        refreshProfile,
        signOut,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth AuthProvider ichida ishlatilishi kerak.');
  }
  return ctx;
}
