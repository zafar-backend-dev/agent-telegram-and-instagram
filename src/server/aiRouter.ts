import { GoogleGenAI } from '@google/genai';
import { getServerConfig } from '../../const.js';
import {
  appendAgentLog,
  getDecryptedSecretsForUser,
  listGeminiKeysDecrypted,
  markGeminiKeyFailure,
  markGeminiKeySuccess,
} from '../db/agentSecrets.ts';
import { readGlobalAiSettings } from '../db/globalSettings.ts';
import {
  normalizeOmniRouteEndpoint,
  normalizeOmniRouteModel,
  validateExternalUrl,
} from './urlSafety.ts';
import type { ConversationMessage } from '../types.ts';

export interface AiMediaPart {
  type: 'image' | 'audio' | 'video';
  mimeType: string;
  dataBase64: string;
  label: string;
}

const geminiCursorGlobal = globalThis as typeof globalThis & {
  _geminiKeyCursor?: Map<number, number>;
};
function getGeminiKeyCursorMap(): Map<number, number> {
  if (!geminiCursorGlobal._geminiKeyCursor) {
    geminiCursorGlobal._geminiKeyCursor = new Map<number, number>();
  }
  return geminiCursorGlobal._geminiKeyCursor;
}

export interface AiReplyResult {
  ok: true;
  text: string;
  provider: 'omniroute' | 'gemini_pool';
  model: string;
  keyLabel?: string;
  latencyMs: number;
  skippedAttempts: Array<{ provider: string; label: string; reason: string }>;
}

export interface AiReplyFailure {
  ok: false;
  message: string;
  skippedAttempts: Array<{ provider: string; label: string; reason: string }>;
}

function isQuotaError(status: number, message: string): boolean {
  const m = message.toLowerCase();
  return (
    status === 429 ||
    m.includes('429') ||
    m.includes('resource_exhausted') ||
    m.includes('quota') ||
    m.includes('rate limit') ||
    m.includes('rate_limit') ||
    m.includes('too many requests')
  );
}

function isInvalidKeyError(status: number, message: string): boolean {
  const m = message.toLowerCase();
  return (
    status === 401 ||
    status === 403 ||
    m.includes('api_key_invalid') ||
    m.includes('api key not valid') ||
    m.includes('permission_denied') ||
    m.includes('unauthorized')
  );
}

function extractErrorDetails(err: unknown): { status: number; message: string } {
  const obj = err as { status?: number; code?: number; message?: string; error?: { code?: number; message?: string } };
  const status = Number(obj?.status || obj?.code || obj?.error?.code || 0);
  const message = String(obj?.message || obj?.error?.message || err || 'Noma’lum xatolik');
  return { status, message };
}

export async function callOmniRoute(options: {
  url: string;
  apiKey: string;
  model: string;
  systemPrompt: string;
  history: ConversationMessage[];
  userMessage: string;
  maxTokens?: number;
  allowLocal?: boolean;
}): Promise<{ ok: true; text: string; latencyMs: number } | { ok: false; message: string; status: number }> {
  const normalizedUrl = normalizeOmniRouteEndpoint(options.url);
  const valid = validateExternalUrl(normalizedUrl, 'OmniRoute URL', Boolean(options.allowLocal));
  if (!valid.ok) {
    return { ok: false, message: valid.message, status: 400 };
  }

  const messages: Array<{ role: string; content: string }> = [];
  if (options.systemPrompt.trim()) {
    messages.push({ role: 'system', content: options.systemPrompt.trim() });
  }
  for (const h of options.history) {
    const prefixParts = [h.time, h.senderName, h.mediaTag].filter(Boolean);
    const content =
      prefixParts.length > 0 ? `[${prefixParts.join(' | ')}] ${h.text}` : h.text;
    messages.push({ role: h.role, content });
  }
  messages.push({ role: 'user', content: options.userMessage });

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 25000);
  const start = performance.now();

  try {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (options.apiKey.trim()) {
      headers.Authorization = `Bearer ${options.apiKey.trim()}`;
    }

    const res = await fetch(valid.url, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model: normalizeOmniRouteModel(options.model),
        messages,
        max_tokens: options.maxTokens ?? 1024,
      }),
      redirect: 'error',
      signal: controller.signal,
    });
    clearTimeout(timer);
    const latencyMs = Math.round(performance.now() - start);

    const rawText = await res.text();
    let parsed: Record<string, unknown> = {};
    try {
      parsed = JSON.parse(rawText) as Record<string, unknown>;
    } catch {
      parsed = {};
    }

    if (!res.ok) {
      const errField = parsed.error as { message?: string } | string | undefined;
      const errMsg =
        typeof errField === 'string'
          ? errField
          : errField?.message || (typeof parsed.message === 'string' ? parsed.message : `HTTP ${res.status}`);
      return { ok: false, message: errMsg.slice(0, 220), status: res.status };
    }

    const choices = Array.isArray(parsed.choices) ? parsed.choices : [];
    const first = choices[0] as { message?: { content?: string }; text?: string } | undefined;
    const reply = (first?.message?.content || first?.text || '').trim();
    if (!reply) {
      return { ok: false, message: 'OmniRoute bo‘sh javob qaytardi.', status: 502 };
    }
    return { ok: true, text: reply, latencyMs };
  } catch (err) {
    clearTimeout(timer);
    const isAbort = err instanceof Error && err.name === 'AbortError';
    return {
      ok: false,
      message: isAbort ? 'OmniRoute vaqti tugadi (25s).' : 'OmniRoute bilan ulanib bo‘lmadi.',
      status: 0,
    };
  }
}

type GeminiContentBlock =
  | { type: 'text'; text: string }
  | { type: 'image'; mime_type: string; data: string }
  | { type: 'audio'; mime_type: string; data: string }
  | { type: 'video'; mime_type: string; data: string };

export async function callSingleGeminiKey(options: {
  apiKey: string;
  model: string;
  systemPrompt: string;
  history: ConversationMessage[];
  userMessage: string;
  mediaParts?: AiMediaPart[];
}): Promise<{ ok: true; text: string; latencyMs: number } | { ok: false; status: number; message: string }> {
  const start = performance.now();
  try {
    const ai = new GoogleGenAI({
      apiKey: options.apiKey.trim(),
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });

    const modelName = (options.model || 'gemini-helium').trim();
    const hasMedia = Array.isArray(options.mediaParts) && options.mediaParts.length > 0;

    const currentBlocks: GeminiContentBlock[] = [];
    if (hasMedia) {
      for (const part of options.mediaParts!) {
        currentBlocks.push({
          type: part.type,
          mime_type: part.mimeType,
          data: part.dataBase64,
        });
      }
    }
    currentBlocks.push({ type: 'text', text: options.userMessage });

    const input =
      options.history.length > 0
        ? [
            ...options.history.map((h) => {
              const prefixParts = [h.time, h.senderName, h.mediaTag].filter(Boolean);
              const formatted =
                prefixParts.length > 0 ? `[${prefixParts.join(' | ')}] ${h.text}` : h.text;
              return {
                type: h.role === 'assistant' ? ('model_output' as const) : ('user_input' as const),
                content: [{ type: 'text' as const, text: formatted }],
              };
            }),
            {
              type: 'user_input' as const,
              content: currentBlocks,
            },
          ]
        : hasMedia
        ? currentBlocks
        : options.userMessage;

    const interaction = await ai.interactions.create({
      model: modelName,
      input: input as Parameters<typeof ai.interactions.create>[0]['input'],
      system_instruction: options.systemPrompt.trim() || undefined,
      store: false,
    });

    const latencyMs = Math.round(performance.now() - start);
    const text = (interaction.output_text ?? '').trim();
    if (!text) {
      return { ok: false, status: 502, message: 'Gemini bo‘sh javob qaytardi.' };
    }
    return { ok: true, text, latencyMs };
  } catch (err) {
    const { status, message } = extractErrorDetails(err);
    return { ok: false, status, message: message.slice(0, 240) };
  }
}

export async function generateAiReplyWithFailover(options: {
  userId: number;
  uid: string;
  systemPrompt: string;
  history: ConversationMessage[];
  userMessage: string;
  mediaParts?: AiMediaPart[];
  maxTokens?: number;
  allowLocal?: boolean;
  forceProvider?: 'gemini_pool';
  overrideOmniUrl?: string;
  overrideOmniModel?: string;
  overrideGeminiModel?: string;
}): Promise<AiReplyResult | AiReplyFailure> {
  const secrets = await getDecryptedSecretsForUser(options.userId, options.uid);
  const mode = options.forceProvider === 'gemini_pool' ? 'gemini_pool' : secrets.aiProviderMode;
  const skippedAttempts: Array<{ provider: string; label: string; reason: string }> = [];
  const hasMedia = Array.isArray(options.mediaParts) && options.mediaParts.length > 0;

  const omniUrl = (options.overrideOmniUrl || secrets.omniRouteUrl || '').trim();
  const omniModel = normalizeOmniRouteModel(
    options.overrideOmniModel || secrets.omniRouteModel
  );
  const geminiModel = (options.overrideGeminiModel || secrets.geminiModel || 'gemini-helium').trim();

  const isHttpsOmni = /^https:\/\//i.test(omniUrl);
  const isAllowedLocalOmni =
    Boolean(options.allowLocal) &&
    /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:|\/|$)/i.test(omniUrl);
  const canCallOmniRoute = Boolean(omniUrl) && (isHttpsOmni || isAllowedLocalOmni);

  // 1. Strict 'omniroute' mode tries OmniRoute directly (no Gemini fallback)
  if (options.forceProvider !== 'gemini_pool' && !hasMedia && mode === 'omniroute') {
    if (!omniUrl) {
      return {
        ok: false,
        message: 'AI xizmati hozircha to‘liq sozlanmagan. Administrator bilan bog‘laning.',
        skippedAttempts,
      };
    }
    const omniRes = await callOmniRoute({
      url: omniUrl,
      apiKey: secrets.omniRouteApiKey,
      model: omniModel,
      systemPrompt: options.systemPrompt,
      history: options.history,
      userMessage: options.userMessage,
      maxTokens: options.maxTokens,
      allowLocal: options.allowLocal,
    });
    if (omniRes.ok) {
      return {
        ok: true,
        text: omniRes.text,
        provider: 'omniroute',
        model: omniModel,
        latencyMs: omniRes.latencyMs,
        skippedAttempts,
      };
    }
    skippedAttempts.push({
      provider: 'omniroute',
      label: omniModel,
      reason: omniRes.message,
    });
    await appendAgentLog(
      options.userId,
      'WARNING',
      'ai',
      `OmniRoute javob bermadi (${omniRes.message})`
    ).catch(() => {});
    return {
      ok: false,
      message: `OmniRoute xatoligi: ${omniRes.message}`,
      skippedAttempts,
    };
  }

  if (hasMedia && mode === 'omniroute') {
    await appendAgentLog(
      options.userId,
      'INFO',
      'ai',
      'Media (ovoz/GIF/stiker/rasm) uchun Gemini multimodal ishlatilmoqda.'
    ).catch(() => {});
  }

  // 2. Try global ai_settings Gemini keys first (read-only), then legacy per-user pool as fallback
  const globalAi = await readGlobalAiSettings();
  const globalEnabled = globalAi.geminiApiKeys
    .filter((k) => k.enabled && k.status !== 'invalid')
    .map((k, idx) => ({
      id: 0,
      label: k.label || `Global #${idx + 1}`,
      apiKey: k.apiKey,
      keyMask: k.keyMask,
      enabled: true,
      status: k.status,
      cooldownUntil: null as Date | null,
      lastError: '',
      successCount: 0,
      errorCount: 0,
      sortOrder: k.sortOrder,
    }));

  const keys = globalEnabled.length > 0 ? globalEnabled : await listGeminiKeysDecrypted(options.userId);
  const now = Date.now();
  const enabledKeys = keys.filter((k) => k.enabled && k.status !== 'invalid');

  // Prefer keys not currently in cooldown; if all are in cooldown, try the one expiring soonest last-resort.
  const readyKeys = enabledKeys.filter(
    (k) => k.status !== 'cooldown' || !k.cooldownUntil || k.cooldownUntil.getTime() <= now
  );
  const coolingKeys = enabledKeys
    .filter((k) => k.status === 'cooldown' && k.cooldownUntil && k.cooldownUntil.getTime() > now)
    .sort((a, b) => (a.cooldownUntil?.getTime() ?? 0) - (b.cooldownUntil?.getTime() ?? 0));

  const candidates = [...readyKeys, ...coolingKeys];

  let geminiFailureMsg =
    'AI xizmati vaqtincha sozlanmagan. Administrator bilan bog‘laning.';

  // If no DB keys, fall back to server process.env.GEMINI_API_KEY only if present
  if (candidates.length === 0) {
    const envKey = getServerConfig().keys.geminiApiKey;
    if (envKey) {
      const envRes = await callSingleGeminiKey({
        apiKey: envKey,
        model: geminiModel,
        systemPrompt: options.systemPrompt,
        history: options.history,
        userMessage: options.userMessage,
        mediaParts: options.mediaParts,
      });
      if (envRes.ok) {
        return {
          ok: true,
          text: envRes.text,
          provider: 'gemini_pool',
          model: geminiModel,
          keyLabel: 'Server GEMINI_API_KEY',
          latencyMs: envRes.latencyMs,
          skippedAttempts,
        };
      }
      skippedAttempts.push({
        provider: 'gemini_pool',
        label: 'Server GEMINI_API_KEY',
        reason: envRes.message,
      });
      geminiFailureMsg = `Gemini xatoligi: ${envRes.message}`;
    }
  } else {
    // Deterministic round-robin cursor per user so Gemini keys alternate evenly across calls
    const cursorMap = getGeminiKeyCursorMap();
    let orderedCandidates: typeof candidates;
    if (readyKeys.length > 1) {
      const startOffset = (cursorMap.get(options.userId) ?? 0) % readyKeys.length;
      orderedCandidates = [
        ...readyKeys.slice(startOffset),
        ...readyKeys.slice(0, startOffset),
        ...coolingKeys,
      ];
    } else {
      orderedCandidates = candidates;
    }

    for (const keyItem of orderedCandidates) {
      const res = await callSingleGeminiKey({
        apiKey: keyItem.apiKey,
        model: geminiModel,
        systemPrompt: options.systemPrompt,
        history: options.history,
        userMessage: options.userMessage,
        mediaParts: options.mediaParts,
      });

      if (res.ok) {
        if (readyKeys.length > 1) {
          const succeededIdx = readyKeys.findIndex((k) => k.id === keyItem.id);
          if (succeededIdx >= 0) {
            cursorMap.set(options.userId, (succeededIdx + 1) % readyKeys.length);
          }
        }
        if (keyItem.id > 0) await markGeminiKeySuccess(keyItem.id).catch(() => {});
        return {
          ok: true,
          text: res.text,
          provider: 'gemini_pool',
          model: geminiModel,
          keyLabel: `${keyItem.label}`,
          latencyMs: res.latencyMs,
          skippedAttempts,
        };
      }

      const quotaHit = isQuotaError(res.status, res.message);
      const invalidHit = isInvalidKeyError(res.status, res.message);

      if (quotaHit) {
        const cooldownSec = keyItem.errorCount >= 3 ? 300 : 60;
        if (keyItem.id > 0) {
          await markGeminiKeyFailure(
            keyItem.id,
            'cooldown',
            `Limit tugadi — ${cooldownSec}s kutishda`,
            cooldownSec
          ).catch(() => {});
        }
      } else if (invalidHit) {
        if (keyItem.id > 0) {
          await markGeminiKeyFailure(
            keyItem.id,
            'invalid',
            'API kalit noto‘g‘ri yoki ruxsat yo‘q'
          ).catch(() => {});
        }
      } else if (keyItem.id > 0) {
        await markGeminiKeyFailure(keyItem.id, 'cooldown', res.message, 30).catch(() => {});
      }

      skippedAttempts.push({
        provider: 'gemini_pool',
        label: keyItem.label,
        reason: quotaHit ? 'Limit tugadi (429)' : invalidHit ? 'Noto‘g‘ri kalit' : 'Vaqtincha xatolik',
      });
    }

    geminiFailureMsg =
      'AI xizmati hozircha band yoki limiti tugagan. Birozdan keyin qayta urinib ko‘ring.';
  }

  // 3. In 'auto' mode ONLY, fall back to OmniRoute if an HTTPS tunnel URL (or allowed local URL) is configured
  if (
    options.forceProvider !== 'gemini_pool' &&
    !hasMedia &&
    mode === 'auto' &&
    canCallOmniRoute
  ) {
    const omniRes = await callOmniRoute({
      url: omniUrl,
      apiKey: secrets.omniRouteApiKey,
      model: omniModel,
      systemPrompt: options.systemPrompt,
      history: options.history,
      userMessage: options.userMessage,
      maxTokens: options.maxTokens,
      allowLocal: options.allowLocal,
    });
    if (omniRes.ok) {
      return {
        ok: true,
        text: omniRes.text,
        provider: 'omniroute',
        model: omniModel,
        latencyMs: omniRes.latencyMs,
        skippedAttempts,
      };
    }
    skippedAttempts.push({
      provider: 'omniroute',
      label: omniModel,
      reason: omniRes.message,
    });
    await appendAgentLog(
      options.userId,
      'WARNING',
      'ai',
      `OmniRoute zaxirasi javob bermadi (${omniRes.message})`
    ).catch(() => {});
  }

  return {
    ok: false,
    message: geminiFailureMsg,
    skippedAttempts,
  };
}

function buildInteractionsInput(
  history: ConversationMessage[],
  userMessage: string,
  mediaParts?: AiMediaPart[]
) {
  const hasMedia = Array.isArray(mediaParts) && mediaParts.length > 0;
  const currentBlocks: GeminiContentBlock[] = [];
  if (hasMedia) {
    for (const part of mediaParts!) {
      currentBlocks.push({
        type: part.type,
        mime_type: part.mimeType,
        data: part.dataBase64,
      });
    }
  }
  currentBlocks.push({ type: 'text', text: userMessage });

  if (history.length > 0) {
    return [
      ...history.map((h) => {
        const prefixParts = [h.time, h.senderName, h.mediaTag].filter(Boolean);
        const formatted =
          prefixParts.length > 0 ? `[${prefixParts.join(' | ')}] ${h.text}` : h.text;
        return {
          type: h.role === 'assistant' ? ('model_output' as const) : ('user_input' as const),
          content: [{ type: 'text' as const, text: formatted }],
        };
      }),
      {
        type: 'user_input' as const,
        content: currentBlocks,
      },
    ];
  }
  return hasMedia ? currentBlocks : userMessage;
}

export async function streamSingleGeminiKey(options: {
  apiKey: string;
  model: string;
  systemPrompt: string;
  history: ConversationMessage[];
  userMessage: string;
  mediaParts?: AiMediaPart[];
  signal?: AbortSignal;
  onDelta: (chunk: string) => void;
}): Promise<{ ok: true; text: string; latencyMs: number } | { ok: false; status: number; message: string }> {
  const start = performance.now();
  let fullText = '';
  try {
    const ai = new GoogleGenAI({
      apiKey: options.apiKey.trim(),
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });

    const modelName = (options.model || 'gemini-helium').trim();
    const input = buildInteractionsInput(options.history, options.userMessage, options.mediaParts);
    const supportsMinimalThinking = /helium|flash-lite/i.test(modelName);

    const stream = await ai.interactions.create({
      model: modelName,
      input: input as Parameters<typeof ai.interactions.create>[0]['input'],
      system_instruction: options.systemPrompt.trim() || undefined,
      generation_config: supportsMinimalThinking ? { thinking_level: 'minimal' } : undefined,
      stream: true,
      store: false,
    } as Parameters<typeof ai.interactions.create>[0]);

    for await (const event of stream as AsyncIterable<{
      event_type?: string;
      delta?: { type?: string; text?: string };
    }>) {
      if (options.signal?.aborted) break;
      if (event?.event_type === 'step.delta' && event?.delta?.type === 'text' && event.delta.text) {
        fullText += event.delta.text;
        options.onDelta(event.delta.text);
      }
    }

    const latencyMs = Math.round(performance.now() - start);
    const trimmed = fullText.trim();
    if (!trimmed) {
      return { ok: false, status: 502, message: 'Gemini bo‘sh javob qaytardi.' };
    }
    return { ok: true, text: trimmed, latencyMs };
  } catch (err) {
    const { status, message } = extractErrorDetails(err);
    // If partial tokens already streamed cleanly, keep what arrived
    if (fullText.trim().length > 0 && options.signal?.aborted) {
      return { ok: true, text: fullText.trim(), latencyMs: Math.round(performance.now() - start) };
    }
    return { ok: false, status, message: message.slice(0, 240) };
  }
}

export async function streamAiReplyWithFailover(options: {
  userId: number;
  uid: string;
  systemPrompt: string;
  history: ConversationMessage[];
  userMessage: string;
  mediaParts?: AiMediaPart[];
  overrideGeminiModel?: string;
  signal?: AbortSignal;
  onDelta: (chunk: string) => void;
}): Promise<AiReplyResult | AiReplyFailure> {
  const secrets = await getDecryptedSecretsForUser(options.userId, options.uid);
  const geminiModel = (options.overrideGeminiModel || secrets.geminiModel || 'gemini-helium').trim();
  const skippedAttempts: Array<{ provider: string; label: string; reason: string }> = [];

  const globalAi = await readGlobalAiSettings();
  const globalEnabled = globalAi.geminiApiKeys
    .filter((k) => k.enabled && k.status !== 'invalid')
    .map((k, idx) => ({
      id: 0,
      label: k.label || `Global #${idx + 1}`,
      apiKey: k.apiKey,
      keyMask: k.keyMask,
      enabled: true,
      status: k.status,
      cooldownUntil: null as Date | null,
      lastError: '',
      successCount: 0,
      errorCount: 0,
      sortOrder: k.sortOrder,
    }));

  const keys = globalEnabled.length > 0 ? globalEnabled : await listGeminiKeysDecrypted(options.userId);
  const now = Date.now();
  const enabledKeys = keys.filter((k) => k.enabled && k.status !== 'invalid');
  const readyKeys = enabledKeys.filter(
    (k) => k.status !== 'cooldown' || !k.cooldownUntil || k.cooldownUntil.getTime() <= now
  );
  const coolingKeys = enabledKeys
    .filter((k) => k.status === 'cooldown' && k.cooldownUntil && k.cooldownUntil.getTime() > now)
    .sort((a, b) => (a.cooldownUntil?.getTime() ?? 0) - (b.cooldownUntil?.getTime() ?? 0));

  const candidates = [...readyKeys, ...coolingKeys];

  if (candidates.length === 0) {
    const envKey = getServerConfig().keys.geminiApiKey;
    if (!envKey) {
      return {
        ok: false,
        message: 'Faol Gemini API kaliti topilmadi.',
        skippedAttempts,
      };
    }
    const envRes = await streamSingleGeminiKey({
      apiKey: envKey,
      model: geminiModel,
      systemPrompt: options.systemPrompt,
      history: options.history,
      userMessage: options.userMessage,
      mediaParts: options.mediaParts,
      signal: options.signal,
      onDelta: options.onDelta,
    });
    if (envRes.ok) {
      return {
        ok: true,
        text: envRes.text,
        provider: 'gemini_pool',
        model: geminiModel,
        keyLabel: 'Server GEMINI_API_KEY',
        latencyMs: envRes.latencyMs,
        skippedAttempts,
      };
    }
    skippedAttempts.push({
      provider: 'gemini_pool',
      label: 'Server GEMINI_API_KEY',
      reason: envRes.message,
    });
    return {
      ok: false,
      message: `Gemini xatoligi: ${envRes.message}`,
      skippedAttempts,
    };
  }

  const cursorMap = getGeminiKeyCursorMap();
  const orderedCandidates =
    readyKeys.length > 1
      ? [
          ...readyKeys.slice((cursorMap.get(options.userId) ?? 0) % readyKeys.length),
          ...readyKeys.slice(0, (cursorMap.get(options.userId) ?? 0) % readyKeys.length),
          ...coolingKeys,
        ]
      : candidates;

  for (const keyItem of orderedCandidates) {
    if (options.signal?.aborted) break;
    let emittedAny = false;
    const res = await streamSingleGeminiKey({
      apiKey: keyItem.apiKey,
      model: geminiModel,
      systemPrompt: options.systemPrompt,
      history: options.history,
      userMessage: options.userMessage,
      mediaParts: options.mediaParts,
      signal: options.signal,
      onDelta: (chunk) => {
        emittedAny = true;
        options.onDelta(chunk);
      },
    });

    if (res.ok) {
      if (readyKeys.length > 1) {
        const idx = readyKeys.findIndex((k) => k.id === keyItem.id);
        if (idx >= 0) cursorMap.set(options.userId, (idx + 1) % readyKeys.length);
      }
      if (keyItem.id > 0) await markGeminiKeySuccess(keyItem.id).catch(() => {});
      return {
        ok: true,
        text: res.text,
        provider: 'gemini_pool',
        model: geminiModel,
        keyLabel: keyItem.label,
        latencyMs: res.latencyMs,
        skippedAttempts,
      };
    }

    // Never retry a second key if partial tokens already streamed to the user
    if (emittedAny) {
      return { ok: false, message: res.message, skippedAttempts };
    }

    const quotaHit = isQuotaError(res.status, res.message);
    const invalidHit = isInvalidKeyError(res.status, res.message);
    if (keyItem.id > 0) {
      if (quotaHit) {
        await markGeminiKeyFailure(
          keyItem.id,
          'cooldown',
          `Limit tugadi — 60s kutishda`,
          60
        ).catch(() => {});
      } else if (invalidHit) {
        await markGeminiKeyFailure(
          keyItem.id,
          'invalid',
          'API kalit noto‘g‘ri yoki ruxsat yo‘q'
        ).catch(() => {});
      } else {
        await markGeminiKeyFailure(keyItem.id, 'cooldown', res.message, 30).catch(() => {});
      }
    }
    skippedAttempts.push({
      provider: 'gemini_pool',
      label: keyItem.label,
      reason: quotaHit ? 'Limit tugadi (429)' : invalidHit ? 'Noto‘g‘ri kalit' : 'Vaqtincha xatolik',
    });
  }

  return {
    ok: false,
    message: 'Barcha Gemini API kalitlari xatolik yoki limit holatida.',
    skippedAttempts,
  };
}

