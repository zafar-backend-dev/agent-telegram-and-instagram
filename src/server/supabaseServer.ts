import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { getServerConfig } from '../../const.js';
import {
  ensureEnvVariablesLoaded,
  getGlobalEnvValueSync,
  onEnvVariablesReloaded,
} from '../db/envVariablesStore.ts';

let cachedAdminClient: SupabaseClient | null = null;
let cachedPublicClient: SupabaseClient | null = null;
let cachedAdminSignature = '';
let cachedPublicSignature = '';

export function invalidateSupabaseClients(): void {
  cachedAdminClient = null;
  cachedPublicClient = null;
  cachedAdminSignature = '';
  cachedPublicSignature = '';
}

onEnvVariablesReloaded(() => {
  invalidateSupabaseClients();
});

export function getResolvedSupabaseSettings(): {
  url: string;
  publishableKey: string;
  serviceRoleKey: string;
} {
  const defaults = getServerConfig().supabase;
  const url = (getGlobalEnvValueSync('SUPABASE_URL') || defaults.url || '').trim();
  const publishableKey = (
    getGlobalEnvValueSync('SUPABASE_PUBLISHABLE_KEY') ||
    defaults.publishableKey ||
    ''
  ).trim();
  const serviceRoleKey = getGlobalEnvValueSync('SUPABASE_SERVICE_ROLE_KEY').trim();
  return { url, publishableKey, serviceRoleKey };
}

export function isSupabaseAdminConfigured(): boolean {
  const cfg = getResolvedSupabaseSettings();
  return Boolean(cfg.url && cfg.serviceRoleKey);
}

export function isSupabasePublicConfigured(): boolean {
  const cfg = getResolvedSupabaseSettings();
  return Boolean(cfg.url && cfg.publishableKey);
}

/**
 * Service-role Supabase client for strictly server-side operations
 * (creating/confirming users, bypassing RLS for username lookup, updating passwords).
 */
export function getSupabaseAdminClient(): SupabaseClient | null {
  const cfg = getResolvedSupabaseSettings();
  if (!cfg.url || !cfg.serviceRoleKey) return null;
  const sig = `${cfg.url}::${cfg.serviceRoleKey}`;
  if (!cachedAdminClient || cachedAdminSignature !== sig) {
    cachedAdminSignature = sig;
    cachedAdminClient = createClient(cfg.url, cfg.serviceRoleKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    });
  }
  return cachedAdminClient;
}

export async function ensureSupabaseAdminClient(): Promise<SupabaseClient | null> {
  await ensureEnvVariablesLoaded();
  return getSupabaseAdminClient();
}

/**
 * Anon/publishable Supabase client for server-side Auth API calls
 * (signInWithPassword, getUser JWT verification). All email codes are sent via Brevo API.
 */
export function getSupabasePublicClient(): SupabaseClient | null {
  const cfg = getResolvedSupabaseSettings();
  if (!cfg.url || !cfg.publishableKey) return null;
  const sig = `${cfg.url}::${cfg.publishableKey}`;
  if (!cachedPublicClient || cachedPublicSignature !== sig) {
    cachedPublicSignature = sig;
    cachedPublicClient = createClient(cfg.url, cfg.publishableKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    });
  }
  return cachedPublicClient;
}

export async function ensureSupabasePublicClient(): Promise<SupabaseClient | null> {
  await ensureEnvVariablesLoaded();
  return getSupabasePublicClient();
}
