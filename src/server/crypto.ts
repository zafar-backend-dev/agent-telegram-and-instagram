import crypto from 'crypto';
import { getServerConfig } from '../../const.js';

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 12;
const KEY_SALT = 'agent-telegram-secrets-v1';
const HEX_64_RE = /^[0-9a-fA-F]{64}$/;
const HEX_EVEN_RE = /^[0-9a-fA-F]+$/;

// Fallback in-memory key only when no server env secret is present.
const EPHEMERAL_FALLBACK = crypto.randomBytes(32);

let cachedKeySource = '';
let cachedDerivedKey: Buffer | null = null;
const cachedRawKeys = new Map<string, Buffer[]>();

function getEncryptionKey(): Buffer {
  const cfg = getServerConfig();
  const source =
    cfg.keys.secretsEncryptionKey ||
    cfg.db.adminPassword ||
    cfg.db.password;

  if (!source) {
    return EPHEMERAL_FALLBACK;
  }
  if (cachedDerivedKey && cachedKeySource === source) {
    return cachedDerivedKey;
  }
  cachedKeySource = source;
  cachedDerivedKey = crypto.scryptSync(source, KEY_SALT, 32);
  return cachedDerivedKey;
}

function getCandidateDecryptionKeys(): Array<{ label: string; key: Buffer }> {
  const cfg = getServerConfig();
  const primary = (cfg.keys.secretsEncryptionKey || '').trim();
  const out: Array<{ label: string; key: Buffer }> = [];

  if (primary) {
    const cacheKey = `primary:${primary.length}:${primary.slice(0, 4)}:${primary.slice(-4)}`;
    let keys = cachedRawKeys.get(cacheKey);
    if (!keys) {
      keys = [];
      // 1) Raw 32-byte key from 64-char hex SECRETS_ENCRYPTION_KEY (matches admin panel AES-256-GCM)
      if (HEX_64_RE.test(primary)) {
        keys.push(Buffer.from(primary, 'hex'));
      }
      // 2) Scrypt-derived key (matches this server's encryptSecret)
      keys.push(crypto.scryptSync(primary, KEY_SALT, 32));
      // 3) Raw 32-byte UTF-8 key if supplied directly
      if (!HEX_64_RE.test(primary) && Buffer.byteLength(primary, 'utf8') === 32) {
        keys.push(Buffer.from(primary, 'utf8'));
      }
      cachedRawKeys.set(cacheKey, keys);
    }
    keys.forEach((key, idx) => {
      const label =
        idx === 0 && HEX_64_RE.test(primary) ? 'hex64_raw' : idx <= 1 ? 'scrypt' : 'utf8_raw';
      out.push({ label, key });
    });
  }

  // Legacy fallback only when SECRETS_ENCRYPTION_KEY is absent or encrypted with DB password
  const legacySources = [cfg.db.adminPassword, cfg.db.password].filter(
    (s): s is string => typeof s === 'string' && s.trim().length > 0 && s.trim() !== primary
  );
  for (const s of legacySources) {
    const trimmed = s.trim();
    const cacheKey = `legacy:${trimmed.length}:${trimmed.slice(0, 2)}`;
    let keys = cachedRawKeys.get(cacheKey);
    if (!keys) {
      keys = [crypto.scryptSync(trimmed, KEY_SALT, 32)];
      cachedRawKeys.set(cacheKey, keys);
    }
    out.push({ label: 'legacy_scrypt', key: keys[0] });
  }

  if (out.length === 0) {
    out.push({ label: 'ephemeral', key: EPHEMERAL_FALLBACK });
  }
  return out;
}

export function encryptSecret(plaintext: string): string {
  const trimmed = plaintext.trim();
  if (!trimmed) return '';
  const key = getEncryptionKey();
  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
  const encrypted = Buffer.concat([cipher.update(trimmed, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString('base64')}:${tag.toString('base64')}:${encrypted.toString('base64')}`;
}

export interface DecryptSecretResult {
  ok: boolean;
  value: string;
  encoding?: 'hex' | 'base64';
  keyMode?: string;
  reason?: string;
}

export function decryptSecretDetailed(payload: string): DecryptSecretResult {
  if (!payload || typeof payload !== 'string') {
    return { ok: false, value: '', reason: 'Shifrlangan qiymat bo‘sh' };
  }
  const trimmed = payload.trim();
  if (!trimmed.startsWith('v1:')) {
    return { ok: false, value: '', reason: 'Format noto‘g‘ri (v1: prefiksi yo‘q)' };
  }
  const parts = trimmed.split(':');
  if (parts.length !== 4 || !parts[1] || !parts[2] || !parts[3]) {
    return {
      ok: false,
      value: '',
      reason: `Format noto‘g‘ri (qismlar soni: ${parts.length}, kutilgan: 4)`,
    };
  }

  // Detect hex format: v1:<iv_hex(24)>:<tag_hex(32)>:<cipher_hex(even)>
  const isHexPayload =
    parts[1].length >= 24 &&
    parts[1].length % 2 === 0 &&
    parts[2].length === 32 &&
    parts[3].length % 2 === 0 &&
    HEX_EVEN_RE.test(parts[1]) &&
    HEX_EVEN_RE.test(parts[2]) &&
    HEX_EVEN_RE.test(parts[3]);

  const encodingsToTry: Array<'hex' | 'base64'> = isHexPayload
    ? ['hex']
    : ['base64', 'hex'];

  const cfg = getServerConfig();
  const hasEnvKey = Boolean((cfg.keys.secretsEncryptionKey || '').trim());
  const candidates = getCandidateDecryptionKeys();

  for (const encoding of encodingsToTry) {
    let iv: Buffer;
    let tag: Buffer;
    let data: Buffer;
    try {
      iv = Buffer.from(parts[1], encoding);
      tag = Buffer.from(parts[2], encoding);
      data = Buffer.from(parts[3], encoding);
    } catch {
      continue;
    }
    if (iv.length < 12 || tag.length !== 16 || data.length === 0) {
      continue;
    }
    for (const candidate of candidates) {
      try {
        const decipher = crypto.createDecipheriv(ALGORITHM, candidate.key, iv);
        decipher.setAuthTag(tag);
        const decrypted = Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
        if (decrypted.trim().length > 0) {
          return {
            ok: true,
            value: decrypted,
            encoding,
            keyMode: candidate.label,
          };
        }
      } catch {
        // Try next candidate key mode
      }
    }
  }

  const reason = hasEnvKey
    ? `SECRETS_ENCRYPTION_KEY mos emas yoki ma’lumot buzilgan (format=${isHexPayload ? 'hex' : 'base64'}, keyLen=${(cfg.keys.secretsEncryptionKey || '').trim().length})`
    : `SECRETS_ENCRYPTION_KEY sozlanmagan (format=${isHexPayload ? 'hex' : 'base64'})`;

  return {
    ok: false,
    value: '',
    encoding: isHexPayload ? 'hex' : 'base64',
    reason,
  };
}

export function decryptSecret(payload: string): string {
  const res = decryptSecretDetailed(payload);
  return res.ok ? res.value : '';
}

export function maskSecret(secret: string): string {
  const clean = secret.trim();
  if (!clean) return '';
  if (clean.length <= 6) return '••••••';
  if (clean.length <= 12) return `${clean.slice(0, 2)}••••${clean.slice(-2)}`;
  return `${clean.slice(0, 4)}••••${clean.slice(-4)}`;
}

export function maskPhoneNumber(phone: string): string {
  const digits = phone.replace(/[^\d+]/g, '');
  if (digits.length < 7) return '•••';
  return `${digits.slice(0, 6)} ••• ${digits.slice(-2)}`;
}
