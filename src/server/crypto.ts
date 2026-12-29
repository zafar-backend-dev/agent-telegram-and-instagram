import crypto from 'crypto';
import { getServerConfig } from '../../const.js';

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 12;
const KEY_SALT = 'agent-telegram-secrets-v1';

// Fallback in-memory key only when no server env secret is present.
const EPHEMERAL_FALLBACK = crypto.randomBytes(32);

let cachedKeySource = '';
let cachedDerivedKey: Buffer | null = null;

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

export function decryptSecret(payload: string): string {
  if (!payload || !payload.startsWith('v1:')) return '';
  const parts = payload.split(':');
  if (parts.length !== 4) return '';
  try {
    const key = getEncryptionKey();
    const iv = Buffer.from(parts[1], 'base64');
    const tag = Buffer.from(parts[2], 'base64');
    const data = Buffer.from(parts[3], 'base64');
    const decipher = crypto.createDecipheriv(ALGORITHM, key, iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(data), decipher.final()]);
    return decrypted.toString('utf8');
  } catch {
    return '';
  }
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
