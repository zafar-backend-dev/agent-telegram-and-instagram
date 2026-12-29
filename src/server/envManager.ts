import fs from 'fs';
import path from 'path';

const ENV_FILE_PATH = path.resolve(process.cwd(), '.env');

function assertSafeEnvKey(key: string): string {
  const clean = key.trim();
  if (!/^[A-Z0-9_]+$/.test(clean)) {
    throw new Error(`Noto‘g‘ri env kalit nomi: ${clean}`);
  }
  return clean;
}

function assertSafeEnvValue(value: string): string {
  if (/[\r\n\0]/.test(value)) {
    throw new Error('Qiymatda ruxsat etilmagan yangi qator belgisi bor.');
  }
  return value;
}

function formatEnvLine(key: string, value: string): string {
  const safeVal = assertSafeEnvValue(value);
  if (safeVal === '') return `${key}=`;
  // Always single-quote values containing whitespace or shell/dotenv metacharacters
  if (/[^a-zA-Z0-9._:/@=-]/.test(safeVal)) {
    const escaped = safeVal.replace(/'/g, "'\\''");
    return `${key}='${escaped}'`;
  }
  return `${key}=${safeVal}`;
}

export function isReadOnlyRuntime(): boolean {
  return Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME);
}

export function upsertEnvFile(updates: Record<string, string>): void {
  if (isReadOnlyRuntime()) {
    throw new Error(
      'Serverless muhitida .env fayliga yozib bo‘lmaydi. O‘zgaruvchilarni Vercel Dashboard → Settings → Environment Variables bo‘limida sozlang.'
    );
  }
  const cleanUpdates = new Map<string, string>();
  for (const [rawKey, rawValue] of Object.entries(updates)) {
    const key = assertSafeEnvKey(rawKey);
    const val = assertSafeEnvValue(String(rawValue));
    cleanUpdates.set(key, val);
  }

  const existing = fs.existsSync(ENV_FILE_PATH)
    ? fs.readFileSync(ENV_FILE_PATH, 'utf8')
    : '';
  const lines = existing ? existing.split(/\r?\n/) : [];
  const writtenKeys = new Set<string>();
  const nextLines: string[] = [];

  for (const line of lines) {
    const match = line.match(/^\s*([A-Z0-9_]+)\s*=/);
    if (match && cleanUpdates.has(match[1])) {
      const k = match[1];
      if (!writtenKeys.has(k)) {
        nextLines.push(formatEnvLine(k, cleanUpdates.get(k)!));
        writtenKeys.add(k);
      }
      continue;
    }
    nextLines.push(line);
  }

  for (const [k, v] of cleanUpdates.entries()) {
    if (!writtenKeys.has(k)) {
      nextLines.push(formatEnvLine(k, v));
    }
  }

  while (nextLines.length > 0 && nextLines[nextLines.length - 1] === '') {
    nextLines.pop();
  }

  const content = `${nextLines.join('\n')}\n`;
  try {
    fs.writeFileSync(ENV_FILE_PATH, content, { mode: 0o600 });
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code;
    if (code === 'EROFS' || code === 'EACCES' || code === 'EPERM') {
      throw new Error(
        'Fayl tizimi faqat o‘qish rejimida (read-only). O‘zgaruvchilarni server Environment Variables bo‘limida kiriting.',
        { cause: err }
      );
    }
    throw err;
  }

  for (const [k, v] of cleanUpdates.entries()) {
    process.env[k] = v;
  }
}
