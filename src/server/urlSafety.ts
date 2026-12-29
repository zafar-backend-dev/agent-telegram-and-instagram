import type { Request } from 'express';

export function isLoopbackOnlyHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  return host === 'localhost' || host === '127.0.0.1' || host === '::1';
}

function extractHostHeaderName(rawHost: string): string {
  const first = rawHost.split(',')[0].trim().toLowerCase();
  if (!first) return '';
  if (first.startsWith('[')) {
    const end = first.indexOf(']');
    return end > 1 ? first.slice(1, end) : '';
  }
  const colonCount = (first.match(/:/g) || []).length;
  if (colonCount > 1) return first;
  return first.split(':')[0].trim();
}

export function isLocalBackendAllowed(req: Request): boolean {
  if (process.env.ALLOW_LOCAL_BACKEND === 'true') {
    return true;
  }
  if (req.headers['x-forwarded-for'] || req.headers['x-forwarded-host']) {
    return false;
  }
  const remoteAddr = String(req.socket?.remoteAddress || '').toLowerCase();
  const isLocalSocket =
    remoteAddr === '127.0.0.1' ||
    remoteAddr === '::1' ||
    remoteAddr === '::ffff:127.0.0.1';
  if (!isLocalSocket) return false;
  const hostName = extractHostHeaderName(String(req.headers.host || ''));
  return isLoopbackOnlyHost(hostName);
}

export function isPrivateOrLoopbackHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    host === 'localhost' ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host.endsWith('.local') ||
    host.endsWith('.localhost') ||
    host.endsWith('.internal')
  ) {
    return true;
  }
  if (host.startsWith('fc') || host.startsWith('fd') || host.startsWith('fe80:')) {
    return true;
  }
  const ipv4Match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const a = Number(ipv4Match[1]);
    const b = Number(ipv4Match[2]);
    if (a === 127 || a === 10 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
  }
  return false;
}

export function validateExternalUrl(
  raw: string,
  fieldLabel: string,
  allowLocal = false
): { ok: true; url: string } | { ok: false; errorCode: string; message: string } {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) {
    return { ok: false, errorCode: 'EMPTY_URL', message: `${fieldLabel} kiritilmagan.` };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      ok: false,
      errorCode: 'INVALID_URL',
      message: `${fieldLabel} noto‘g‘ri formatda. Misol: https://api.example.com/v1/chat/completions`,
    };
  }
  if (parsed.username || parsed.password) {
    return {
      ok: false,
      errorCode: 'INVALID_URL',
      message: `${fieldLabel} ichida login yoki parol bo‘lmasligi kerak.`,
    };
  }
  const isLoopback = isLoopbackOnlyHost(parsed.hostname);
  if (parsed.protocol === 'http:') {
    if (!allowLocal || !isLoopback) {
      return {
        ok: false,
        errorCode: 'HTTPS_ERROR',
        message: allowLocal
          ? 'HTTP faqat localhost / 127.0.0.1 / [::1] uchun ruxsat etiladi. Tashqi manzillar uchun https:// ishlating.'
          : 'Bulutli serverda localhost HTTP manzili ishlamaydi — HTTPS tunnel (ngrok yoki Cloudflare Tunnel) orqali https:// manzilini kiriting yoki Gemini Pool rejimidan foydalaning.',
      };
    }
  } else if (parsed.protocol !== 'https:') {
    return {
      ok: false,
      errorCode: 'HTTPS_ERROR',
      message: 'Faqat https:// manzil qabul qilinadi (mahalliy server uchun ngrok / Cloudflare Tunnel ishlating).',
    };
  }
  if (isPrivateOrLoopbackHost(parsed.hostname) && !(allowLocal && isLoopback)) {
    return {
      ok: false,
      errorCode: 'PRIVATE_HOST_BLOCKED',
      message: 'Privat tarmoq IP manzillari ruxsat etilmaydi.',
    };
  }
  return { ok: true, url: `${parsed.origin}${parsed.pathname}`.replace(/\/+$/, '') };
}

export function normalizeOmniRouteEndpoint(baseUrl: string): string {
  const clean = baseUrl.trim().replace(/\/+$/, '');
  if (!clean) return '';
  if (clean.endsWith('/chat/completions')) return clean;
  if (clean.endsWith('/v1')) return `${clean}/chat/completions`;
  try {
    const parsed = new URL(clean);
    if (!parsed.pathname || parsed.pathname === '/') {
      return `${clean}/v1/chat/completions`;
    }
  } catch {
    return clean;
  }
  return clean;
}

export function normalizeOmniRouteModel(rawModel?: string): string {
  const trimmed = (rawModel || '').trim();
  if (!trimmed) return 'smart-coder';
  return trimmed.replace(/^omniroute\//i, '').trim() || 'smart-coder';
}

