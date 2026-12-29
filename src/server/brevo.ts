import crypto from 'node:crypto';
import { getServerConfig } from '../../const.js';
import {
  ensureEnvVariablesLoaded,
  getGlobalEnvValueSync,
} from '../db/envVariablesStore.ts';

export const DEFAULT_BREVO_SENDER_EMAIL = 'codebyzplatform@gmail.com';
export const DEFAULT_BREVO_SENDER_NAME = 'Agent';
export const VERIFICATION_CODE_TTL_MINUTES = 2;
export const VERIFICATION_RESEND_COOLDOWN_SEC = 60;

export function generateSixDigitCode(): string {
  return crypto.randomInt(100000, 1000000).toString();
}

export function safeCompareCodes(expected: string, actual: string): boolean {
  const a = Buffer.from(String(expected || '').trim(), 'utf8');
  const b = Buffer.from(String(actual || '').trim(), 'utf8');
  if (a.length !== b.length || a.length === 0) return false;
  return crypto.timingSafeEqual(a, b);
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function buildVerificationEmailHtml(code: string, firstName?: string): string {
  const greeting = firstName?.trim()
    ? `Salom, ${escapeHtml(firstName.trim())}!`
    : 'Salom!';
  const safeCode = escapeHtml(code);

  return `<!doctype html>
<html lang="uz">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Tasdiqlash kodingiz</title>
  </head>
  <body style="margin:0;padding:24px;background:#060913;font-family:Inter,Arial,sans-serif;color:#e2e8f0;">
    <div style="max-width:520px;margin:0 auto;background:#0f172a;border:1px solid rgba(34,211,238,0.28);border-radius:20px;padding:32px;">
      <div style="text-align:center;margin-bottom:24px;">
        <div style="display:inline-block;padding:10px 18px;border-radius:14px;background:linear-gradient(135deg,#06b6d4,#7c3aed);color:#ffffff;font-weight:700;font-size:18px;letter-spacing:0.5px;">
          Agent
        </div>
      </div>
      <h1 style="margin:0 0 12px;font-size:22px;color:#f8fafc;text-align:center;">
        Tasdiqlash kodingiz
      </h1>
      <p style="margin:0 0 24px;font-size:14px;line-height:1.6;color:#94a3b8;text-align:center;">
        ${greeting} Ro‘yxatdan o‘tishni yakunlash uchun quyidagi 6 xonali kodni kiriting:
      </p>
      <div style="margin:0 auto 24px;max-width:280px;padding:18px 24px;border-radius:16px;background:#020617;border:1px solid rgba(34,211,238,0.45);text-align:center;font-family:'JetBrains Mono',Courier,monospace;font-size:32px;font-weight:700;letter-spacing:10px;color:#22d3ee;">
        ${safeCode}
      </div>
      <p style="margin:0;font-size:12px;line-height:1.6;color:#64748b;text-align:center;">
        Kod ${VERIFICATION_CODE_TTL_MINUTES} daqiqa amal qiladi va faqat bir marta ishlatiladi.<br />
        Agar siz bu so‘rovni yubormagan bo‘lsangiz, ushbu xabarni e’tiborsiz qoldiring.
      </p>
    </div>
  </body>
</html>`;
}

export interface BrevoSendResult {
  ok: boolean;
  messageId?: string;
  error?: string;
  missingKey?: string;
  statusCode?: number;
}

async function resolveBrevoConfig(): Promise<{
  apiKey: string;
  senderEmail: string;
  senderName: string;
}> {
  await ensureEnvVariablesLoaded();
  const cfg = getServerConfig();
  const apiKey = (getGlobalEnvValueSync('BREVO_API_KEY') || cfg.brevo?.apiKey || '').trim();
  const senderEmail = (
    getGlobalEnvValueSync('BREVO_SENDER_EMAIL') ||
    cfg.brevo?.senderEmail ||
    DEFAULT_BREVO_SENDER_EMAIL
  ).trim();
  const senderName = (
    getGlobalEnvValueSync('BREVO_SENDER_NAME') ||
    cfg.brevo?.senderName ||
    DEFAULT_BREVO_SENDER_NAME
  ).trim();
  return { apiKey, senderEmail, senderName };
}

export async function sendVerificationCodeViaBrevo(params: {
  toEmail: string;
  code: string;
  firstName?: string;
}): Promise<BrevoSendResult> {
  const { apiKey, senderEmail, senderName } = await resolveBrevoConfig();

  if (!apiKey) {
    return {
      ok: false,
      missingKey: 'BREVO_API_KEY',
      error: 'BREVO_API_KEY topilmadi',
      statusCode: 503,
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);

  try {
    const res = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: {
        'api-key': apiKey,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        sender: { name: senderName, email: senderEmail },
        to: [{ email: params.toEmail.trim().toLowerCase() }],
        subject: 'Tasdiqlash kodingiz',
        htmlContent: buildVerificationEmailHtml(params.code, params.firstName),
      }),
      signal: controller.signal,
    });
    clearTimeout(timer);

    const rawText = await res.text();
    let parsed: { messageId?: string; message?: string; code?: string } = {};
    try {
      parsed = JSON.parse(rawText) as { messageId?: string; message?: string; code?: string };
    } catch {
      parsed = {};
    }

    if (!res.ok) {
      return {
        ok: false,
        statusCode: res.status,
        error: parsed.message || `Brevo HTTP ${res.status}`,
      };
    }

    return {
      ok: true,
      messageId: parsed.messageId,
      statusCode: res.status,
    };
  } catch (err) {
    clearTimeout(timer);
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Brevo tarmoq xatoligi',
    };
  }
}

function buildPasswordResetEmailHtml(code: string, firstName?: string): string {
  const greeting = firstName?.trim()
    ? `Salom, ${escapeHtml(firstName.trim())}!`
    : 'Salom!';
  const safeCode = escapeHtml(code);

  return `<!doctype html>
<html lang="uz">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Parolni tiklash kodingiz</title>
  </head>
  <body style="margin:0;padding:24px;background:#060913;font-family:Inter,Arial,sans-serif;color:#e2e8f0;">
    <div style="max-width:520px;margin:0 auto;background:#0f172a;border:1px solid rgba(168,85,247,0.32);border-radius:20px;padding:32px;">
      <div style="text-align:center;margin-bottom:24px;">
        <div style="display:inline-block;padding:10px 18px;border-radius:14px;background:linear-gradient(135deg,#06b6d4,#7c3aed);color:#ffffff;font-weight:700;font-size:18px;letter-spacing:0.5px;">
          Agent
        </div>
      </div>
      <h1 style="margin:0 0 12px;font-size:22px;color:#f8fafc;text-align:center;">
        Parolni tiklash kodingiz
      </h1>
      <p style="margin:0 0 24px;font-size:14px;line-height:1.6;color:#94a3b8;text-align:center;">
        ${greeting} Parolni yangilash uchun quyidagi 6 xonali tasdiqlash kodini kiriting:
      </p>
      <div style="margin:0 auto 24px;max-width:280px;padding:18px 24px;border-radius:16px;background:#020617;border:1px solid rgba(168,85,247,0.48);text-align:center;font-family:'JetBrains Mono',Courier,monospace;font-size:32px;font-weight:700;letter-spacing:10px;color:#c084fc;">
        ${safeCode}
      </div>
      <p style="margin:0;font-size:12px;line-height:1.6;color:#64748b;text-align:center;">
        Kod ${VERIFICATION_CODE_TTL_MINUTES} daqiqa amal qiladi va faqat bir marta ishlatiladi.<br />
        Agar siz parolni tiklashni so‘ramagan bo‘lsangiz, ushbu xabarni e’tiborsiz qoldiring.
      </p>
    </div>
  </body>
</html>`;
}

export async function sendPasswordResetCodeViaBrevo(params: {
  toEmail: string;
  code: string;
  firstName?: string;
}): Promise<BrevoSendResult> {
  const { apiKey, senderEmail, senderName } = await resolveBrevoConfig();

  if (!apiKey) {
    return {
      ok: false,
      missingKey: 'BREVO_API_KEY',
      error: 'BREVO_API_KEY topilmadi',
      statusCode: 503,
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);

  try {
    const res = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: {
        'api-key': apiKey,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        sender: { name: senderName, email: senderEmail },
        to: [{ email: params.toEmail.trim().toLowerCase() }],
        subject: 'Parolni tiklash kodingiz',
        htmlContent: buildPasswordResetEmailHtml(params.code, params.firstName),
      }),
      signal: controller.signal,
    });
    clearTimeout(timer);

    const rawText = await res.text();
    let parsed: { messageId?: string; message?: string } = {};
    try {
      parsed = JSON.parse(rawText) as { messageId?: string; message?: string };
    } catch {
      parsed = {};
    }

    if (!res.ok) {
      return {
        ok: false,
        statusCode: res.status,
        error: parsed.message || `Brevo HTTP ${res.status}`,
      };
    }

    return {
      ok: true,
      messageId: parsed.messageId,
      statusCode: res.status,
    };
  } catch (err) {
    clearTimeout(timer);
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Brevo tarmoq xatoligi',
    };
  }
}
