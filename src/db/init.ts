import 'dotenv/config';
import {
  createPool,
  ensureDatabaseSchemaOnPool,
  isDatabaseConfigured,
  probeDatabasePool,
} from './index.ts';

async function main() {
  const shouldInit = process.argv.includes('--init');

  if (!isDatabaseConfigured) {
    console.error(
      'Database is not configured. Set SQL_HOST, SQL_PORT, SQL_DB_NAME, SQL_USER, SQL_PASSWORD, SQL_SSL (or DATABASE_URL) in .env.'
    );
    process.exitCode = 1;
    return;
  }

  const pool = createPool();
  if (!pool) {
    console.error('Failed to create PostgreSQL pool.');
    process.exitCode = 1;
    return;
  }

  try {
    const before = await probeDatabasePool(pool);
    if (!before.ok) {
      console.error(`Connection failed (${before.latencyMs} ms): ${before.message || 'Unknown error'}`);
      process.exitCode = 1;
      return;
    }

    console.log(
      `Connected to ${before.database} as ${before.user} (${before.version}) in ${before.latencyMs} ms.`
    );

    if (shouldInit) {
      console.log('Ensuring schema (10 tables, indexes, and RLS)...');
      await ensureDatabaseSchemaOnPool(pool);
    }

    const after = shouldInit ? await probeDatabasePool(pool) : before;
    console.log(`Tables detected: ${after.tableCount ?? 0} / 10`);
    for (const t of after.tables ?? []) {
      console.log(`  - ${t.name}: ${t.rowCount} rows (RLS: ${t.rlsEnabled ? 'ON' : 'OFF'})`);
    }
  } finally {
    await pool.end().catch(() => {});
  }
}

main().catch((err) => {
  console.error('Database script failed:', err instanceof Error ? err.message : err);
  process.exit(1);
});
