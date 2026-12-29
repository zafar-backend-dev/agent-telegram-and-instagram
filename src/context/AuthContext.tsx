import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { onAuthStateChanged, type User as FirebaseUser } from 'firebase/auth';
import type { AuthUser } from '../types';
import { auth, logOut, signInWithGoogle as firebaseSignInWithGoogle } from '../lib/firebase';
import { fetchCurrentUser } from '../services/api';

interface AuthContextValue {
  loading: boolean;
  authenticated: boolean;
  user: AuthUser | null;
  localBackendAllowed: boolean;
  signInWithGoogle: () => Promise<void>;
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
    username: fbUser.email || '',
    email: fbUser.email || '',
    photoUrl: fbUser.photoURL || undefined,
    provider: 'google',
  };
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [loading, setLoading] = useState(true);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [localBackendAllowed, setLocalBackendAllowed] = useState(false);

  useEffect(() => {
    let active = true;
    const unsubscribe = onAuthStateChanged(auth, async (fbUser) => {
      if (!active) return;
      if (!fbUser) {
        setUser(null);
        setLoading(false);
        return;
      }

      const mapped = mapFirebaseUser(fbUser);
      setUser(mapped);

      const synced = await fetchCurrentUser();
      if (!active) return;
      if (synced.ok && synced.user) {
        setUser(synced.user);
      }
      if (typeof synced.localBackendAllowed === 'boolean') {
        setLocalBackendAllowed(synced.localBackendAllowed);
      }
      setLoading(false);
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  const signInWithGoogle = useCallback(async () => {
    await firebaseSignInWithGoogle();
  }, []);

  const signOut = useCallback(async () => {
    await logOut();
    setUser(null);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        loading,
        authenticated: Boolean(user),
        user,
        localBackendAllowed,
        signInWithGoogle,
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
