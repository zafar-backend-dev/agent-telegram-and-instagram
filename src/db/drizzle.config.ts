import { defineConfig } from 'drizzle-kit';
import * as dotenv from 'dotenv';

dotenv.config();

const databaseUrl = (process.env['DATABASE_URL'] || '').trim();
const sqlHost = (process.env['SQL_HOST'] || '').trim();
const sqlDbName = (process.env['SQL_DB_NAME'] || '').trim();
const sqlPort = Number(process.env['SQL_PORT'] || 5432);
const user = (process.env['SQL_ADMIN_USER'] || process.env['SQL_USER'] || '').trim();
const password = process.env['SQL_ADMIN_PASSWORD'] || process.env['SQL_PASSWORD'] || '';
const rawSsl = (process.env['SQL_SSL'] || '').trim().toLowerCase();
const sslTarget = `${databaseUrl} ${sqlHost}`.toLowerCase();
const useSsl =
  rawSsl === 'false' || rawSsl === '0' || rawSsl === 'disable'
    ? false
    : rawSsl === 'true' ||
      rawSsl === '1' ||
      rawSsl === 'require' ||
      sslTarget.includes('.supabase.co') ||
      sslTarget.includes('.pooler.supabase.com') ||
      sslTarget.includes('sslmode=require') ||
      sslTarget.includes('sslmode=verify-ca') ||
      sslTarget.includes('sslmode=verify-full') ||
      sslTarget.includes('.neon.tech');

function stripSslMode(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.searchParams.has('sslmode')) {
      parsed.searchParams.delete('sslmode');
      return parsed.toString();
    }
    return rawUrl;
  } catch {
    return rawUrl
      .replace(/([?&])sslmode=[^&]*&?/i, (_m, sep: string) => (sep === '?' ? '?' : ''))
      .replace(/[?&]$/, '');
  }
}

const hasStructured = Boolean(sqlHost && sqlDbName && user && password);

if (!databaseUrl && !hasStructured) {
  throw new Error(
    'Either DATABASE_URL or SQL_HOST, SQL_DB_NAME, SQL_USER/SQL_ADMIN_USER, and SQL_PASSWORD/SQL_ADMIN_PASSWORD must be set.'
  );
}

export default defineConfig({
  schema: './src/db/schema.ts',
  out: './drizzle',
  dialect: 'postgresql',
  schemaFilter: ['public'],
  dbCredentials:
    databaseUrl && !hasStructured
      ? {
          url: useSsl ? stripSslMode(databaseUrl) : databaseUrl,
          ssl: useSsl ? { rejectUnauthorized: false } : false,
        }
      : {
          host: sqlHost,
          port: Number.isFinite(sqlPort) && sqlPort > 0 ? sqlPort : 5432,
          user,
          password,
          database: sqlDbName,
          ssl: useSsl ? { rejectUnauthorized: false } : false,
        },
  verbose: true,
});
