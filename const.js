// Central public configuration and safe URL helpers shared by frontend and backend.
// SECURITY: Never place database passwords, encryption keys, or private API keys here.

export const SUPABASE_PROJECT_REF = 'tjxtuibzxcuykdjssaxo';
export const SUPABASE_URL = 'https://tjxtuibzxcuykdjssaxo.supabase.co';
export const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_RqMwLV0KZ-5D_znoP2AysA_C7mdFuhp';

export const DB_DEFAULTS = {
  host: 'aws-0-eu-west-1.pooler.supabase.com',
  port: 5432,
  database: 'postgres',
  user: `postgres.${SUPABASE_PROJECT_REF}`,
  ssl: 'require',
};

export const PRODUCTION_DOMAIN = 'https://agent-telegram-and-instagram.vercel.app';

export const APP_DOMAINS = [
  'https://agent-telegram-and-instagram.vercel.app',
  'https://agent-one-ivory.vercel.app',
];

export const API_BASE_PATH = '/api';

export const OMNIROUTE_DEFAULTS = {
  url: '',
  model: 'smart-coder',
};

const PLACEHOLDER_DB_USERS = new Set([
  'postgres.YOUR_PROJECT_REF',
  'postgres.<PROJECT_REF>',
  'YOUR_DB_USER',
]);

/**
 * Safely read a server environment variable without throwing in browser bundles.
 */
function readServerEnv(key) {
  if (typeof process === 'undefined' || !process || !process.env) {
    return '';
  }
  const raw = process.env[key];
  return typeof raw === 'string' ? raw.trim() : '';
}

// Normalizes any configured API base URL or path so wildcards,
// trailing slashes, and duplicate /api suffixes can never produce duplicate segments.
export function normalizeApiBaseOrigin(rawBase = '') {
  let clean = String(rawBase || '').trim();
  if (!clean) return '';

  // Remove wildcard suffixes and trailing slashes
  clean = clean.replace(/\/\*+\/?$/g, '').replace(/\/+$/, '');

  // If it's a relative API prefix like "/api", "/api/api", or "api", use same-origin root ""
  if (/^\/?(?:api(?:\/\*)?)+\/?$/i.test(clean) || clean === '*') {
    return '';
  }

  // Collapse absolute origin URLs that mistakenly include /api or wildcard suffix
  if (/^https?:\/\//i.test(clean)) {
    try {
      const parsed = new URL(clean);
      let pathname = parsed.pathname
        .replace(/\/\*+.*$/g, '')
        .replace(/(?:\/api)+\/?$/i, '')
        .replace(/\/+$/, '');
      return `${parsed.origin}${pathname}`;
    } catch {
      return clean
        .replace(/\/\*+.*$/g, '')
        .replace(/(?:\/api)+\/?$/i, '')
        .replace(/\/+$/, '');
    }
  }

  return clean
    .replace(/\/\*+.*$/g, '')
    .replace(/(?:\/api)+\/?$/i, '')
    .replace(/\/+$/, '');
}

// Collapses accidental duplicate /api or wildcard segments in a request path.
// Always guarantees a single leading /api prefix for API routes.
export function sanitizeApiRequestPath(rawPath = '') {
  let value = String(rawPath || '').trim();
  if (!value) return API_BASE_PATH;

  // Separate query string and hash fragment safely
  const match = value.match(/^([^?#]*)(.*)$/);
  let pathname = match ? match[1] : value;
  const suffix = match ? match[2] : '';

  if (!pathname.startsWith('/')) {
    pathname = `/${pathname}`;
  }

  // Collapse duplicate /api and wildcard prefixes into a single /api prefix
  pathname = pathname.replace(/^(?:\/api(?:\s*\/\s*\*+)*)+(?=\/api(?:\/|$))/i, '');
  pathname = pathname.replace(/^\/api\/\*+(?=\/|$)/i, API_BASE_PATH);
  pathname = pathname.replace(/\/{2,}/g, '/');

  if (!/^\/api(?:\/|$)/i.test(pathname)) {
    pathname = `${API_BASE_PATH}${pathname}`;
  }

  return `${pathname}${suffix}`;
}

/**
 * Resolves a final fetch URL using a single normalized API base origin and `/api` prefix.
 */
export function resolveApiUrl(endpoint, rawBase = '') {
  const input = String(endpoint || '').trim();
  if (/^https?:\/\//i.test(input)) {
    try {
      const parsed = new URL(input);
      const cleanPath = sanitizeApiRequestPath(`${parsed.pathname}${parsed.search}${parsed.hash}`);
      return `${parsed.origin}${cleanPath}`;
    } catch {
      return input;
    }
  }

  const normalizedOrigin = normalizeApiBaseOrigin(rawBase);
  const cleanPath = sanitizeApiRequestPath(input);
  return `${normalizedOrigin}${cleanPath}`;
}

/**
 * Returns server-side configuration combining `process.env` overrides with safe defaults.
 * Sensitive credentials (DB password, API keys, Telegram session, encryption key) are
 * read exclusively from `process.env`.
 */
export function getServerConfig() {
  const envUser = readServerEnv('SQL_USER') || readServerEnv('DB_USER');
  const resolvedUser =
    envUser && !PLACEHOLDER_DB_USERS.has(envUser) ? envUser : DB_DEFAULTS.user;

  const rawDbUrlInput = (
    readServerEnv('DB_URL') || readServerEnv('DATABASE_URL')
  ).replace(/^jdbc:/i, '');

  let parsedUrlHost = '';
  let parsedUrlPort = 0;
  let parsedUrlDb = '';
  let parsedUrlSsl = '';
  if (rawDbUrlInput) {
    try {
      const parsed = new URL(rawDbUrlInput);
      parsedUrlHost = parsed.hostname || '';
      parsedUrlPort = parsed.port ? Number(parsed.port) : 0;
      parsedUrlDb = (parsed.pathname || '').replace(/^\/+/, '');
      parsedUrlSsl = parsed.searchParams.get('sslmode') || '';
    } catch {
      // Leave discrete defaults if URL is malformed
    }
  }

  const envPortRaw = Number(
    readServerEnv('SQL_PORT') || parsedUrlPort || DB_DEFAULTS.port
  );
  const resolvedPort =
    Number.isFinite(envPortRaw) && envPortRaw > 0 && envPortRaw <= 65535
      ? envPortRaw
      : DB_DEFAULTS.port;

  const envCors = readServerEnv('CORS_ORIGIN')
    .split(',')
    .map((s) => s.trim().replace(/\/+$/, ''))
    .filter(Boolean);

  const corsOrigins = Array.from(new Set([...APP_DOMAINS, ...envCors]));

  const sqlPassword =
    typeof process !== 'undefined' && process?.env
      ? process.env.SQL_PASSWORD || process.env.DB_PASSWORD || ''
      : '';
  const sqlAdminPassword =
    typeof process !== 'undefined' && process?.env
      ? process.env.SQL_ADMIN_PASSWORD || ''
      : '';

  return {
    supabase: {
      projectRef: readServerEnv('SUPABASE_PROJECT_REF') || SUPABASE_PROJECT_REF,
      url: readServerEnv('SUPABASE_URL') || SUPABASE_URL,
      publishableKey: readServerEnv('SUPABASE_PUBLISHABLE_KEY') || SUPABASE_PUBLISHABLE_KEY,
      serviceRoleKey: readServerEnv('SUPABASE_SERVICE_ROLE_KEY'),
    },
    brevo: {
      apiKey: readServerEnv('BREVO_API_KEY'),
      senderEmail: readServerEnv('BREVO_SENDER_EMAIL') || 'codebyzplatform@gmail.com',
      senderName: readServerEnv('BREVO_SENDER_NAME') || 'Agent',
    },
    db: {
      host: readServerEnv('SQL_HOST') || parsedUrlHost || DB_DEFAULTS.host,
      port: resolvedPort,
      database: readServerEnv('SQL_DB_NAME') || parsedUrlDb || DB_DEFAULTS.database,
      user: resolvedUser,
      adminUser: readServerEnv('SQL_ADMIN_USER'),
      password: sqlPassword || sqlAdminPassword,
      adminPassword: sqlAdminPassword,
      ssl: readServerEnv('SQL_SSL') || parsedUrlSsl || DB_DEFAULTS.ssl,
      databaseUrl: rawDbUrlInput,
    },
    app: {
      productionDomain: PRODUCTION_DOMAIN,
      domains: APP_DOMAINS,
      corsOrigins,
      apiBasePath: API_BASE_PATH,
    },
    omniRoute: {
      url: readServerEnv('OMNIROUTE_URL') || OMNIROUTE_DEFAULTS.url,
      model: readServerEnv('OMNIROUTE_MODEL') || OMNIROUTE_DEFAULTS.model,
      apiKey: readServerEnv('OMNIROUTE_API_KEY'),
    },
    keys: {
      geminiApiKey: readServerEnv('GEMINI_API_KEY'),
      omniRouteApiKey: readServerEnv('OMNIROUTE_API_KEY'),
      telegramApiId: readServerEnv('TELEGRAM_API_ID'),
      telegramApiHash: readServerEnv('TELEGRAM_API_HASH'),
      telegramSession: readServerEnv('TELEGRAM_SESSION'),
      pexelsApiKey: readServerEnv('PEXELS_API_KEY'),
      secretsEncryptionKey: readServerEnv('SECRETS_ENCRYPTION_KEY'),
    },
    admin: {
      apiToken: readServerEnv('ADMIN_API_TOKEN'),
      emails: readServerEnv('ADMIN_EMAILS')
        .split(',')
        .map((e) => e.trim().toLowerCase())
        .filter(Boolean),
    },
  };
}
