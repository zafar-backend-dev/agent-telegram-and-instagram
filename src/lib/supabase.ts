import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL } from '../../const.js';

const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env ?? {};

const resolvedUrl = (env.VITE_SUPABASE_URL || SUPABASE_URL || '').trim();
const resolvedAnonKey = (
  env.VITE_SUPABASE_ANON_KEY ||
  SUPABASE_PUBLISHABLE_KEY ||
  ''
).trim();

// Strict in-memory storage adapter so Supabase tokens never land in localStorage/sessionStorage.
const memoryStore = new Map<string, string>();
const inMemoryStorage = {
  getItem: (key: string) => memoryStore.get(key) ?? null,
  setItem: (key: string, value: string) => {
    memoryStore.set(key, value);
  },
  removeItem: (key: string) => {
    memoryStore.delete(key);
  },
};

export const isSupabaseClientConfigured = Boolean(resolvedUrl && resolvedAnonKey);

let cachedClient: SupabaseClient | null = null;

export function getSupabaseClient(): SupabaseClient | null {
  if (!isSupabaseClientConfigured) return null;
  if (!cachedClient) {
    cachedClient = createClient(resolvedUrl, resolvedAnonKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: true,
        storage: inMemoryStorage,
      },
    });
  }
  return cachedClient;
}
