// Holds the active auth Bearer token strictly in JavaScript memory.
// Never persisted to localStorage or sessionStorage.

let currentAccessToken: string | null = null;
let currentTokenExpiresAt = 0;

export function setSessionAccessToken(token: string | null, expiresAtSec?: number | null): void {
  const clean = typeof token === 'string' ? token.trim() : '';
  currentAccessToken = clean || null;
  if (typeof expiresAtSec === 'number' && Number.isFinite(expiresAtSec) && expiresAtSec > 0) {
    currentTokenExpiresAt = expiresAtSec * 1000;
  } else {
    currentTokenExpiresAt = clean ? Date.now() + 60 * 60 * 1000 : 0;
  }
}

export function getSessionAccessToken(): string | null {
  if (!currentAccessToken) return null;
  if (currentTokenExpiresAt && Date.now() > currentTokenExpiresAt) {
    return null;
  }
  return currentAccessToken;
}

export function clearSessionAccessToken(): void {
  currentAccessToken = null;
  currentTokenExpiresAt = 0;
}
