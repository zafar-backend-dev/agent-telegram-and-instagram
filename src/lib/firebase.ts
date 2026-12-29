import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
} from 'firebase/auth';
import { resolveApiUrl } from '../../const.js';
import firebaseConfig from '../../firebase-applet-config.json' with { type: 'json' };
import { getSessionAccessToken } from './sessionToken';

const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const googleAuthProvider = new GoogleAuthProvider();

export const signInWithGoogle = () => signInWithPopup(auth, googleAuthProvider);
export const logOut = () => signOut(auth);

const RAW_API_BASE =
  ((import.meta as unknown as { env?: Record<string, string | undefined> }).env?.VITE_API_URL) || '';

export async function authFetch(
  input: string,
  init: RequestInit = {}
): Promise<Response> {
  const sessionToken = getSessionAccessToken();
  let token = sessionToken || '';
  if (!token) {
    await auth.authStateReady();
    const user = auth.currentUser;
    if (!user) {
      throw new Error('Avval tizimga kiring.');
    }
    token = await user.getIdToken();
  }
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${token}`);
  if (typeof init.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const targetUrl =
    input.startsWith('/api') || /^https?:\/\//i.test(input)
      ? resolveApiUrl(input, RAW_API_BASE)
      : input;
  return fetch(targetUrl, { ...init, headers });
}
