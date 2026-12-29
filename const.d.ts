export declare const SUPABASE_PROJECT_REF: string;
export declare const SUPABASE_URL: string;
export declare const SUPABASE_PUBLISHABLE_KEY: string;

export declare const DB_DEFAULTS: {
  host: string;
  port: number;
  database: string;
  user: string;
  ssl: string;
};

export declare const PRODUCTION_DOMAIN: string;
export declare const APP_DOMAINS: string[];
export declare const API_BASE_PATH: string;

export declare const OMNIROUTE_DEFAULTS: {
  url: string;
  model: string;
};

export declare function normalizeApiBaseOrigin(rawBase?: string): string;
export declare function sanitizeApiRequestPath(rawPath?: string): string;
export declare function resolveApiUrl(endpoint: string, rawBase?: string): string;

export interface ServerConfig {
  supabase: {
    projectRef: string;
    url: string;
    publishableKey: string;
    serviceRoleKey: string;
  };
  brevo: {
    apiKey: string;
    senderEmail: string;
    senderName: string;
  };
  db: {
    host: string;
    port: number;
    database: string;
    user: string;
    adminUser: string;
    password: string;
    adminPassword: string;
    ssl: string;
    databaseUrl: string;
  };
  app: {
    productionDomain: string;
    domains: string[];
    corsOrigins: string[];
    apiBasePath: string;
  };
  omniRoute: {
    url: string;
    model: string;
    apiKey: string;
  };
  keys: {
    geminiApiKey: string;
    omniRouteApiKey: string;
    telegramApiId: string;
    telegramApiHash: string;
    telegramSession: string;
    pexelsApiKey: string;
    secretsEncryptionKey: string;
  };
  admin: {
    apiToken: string;
    emails: string[];
  };
}

export declare function getServerConfig(): ServerConfig;
