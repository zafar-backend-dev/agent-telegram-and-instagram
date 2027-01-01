import { GoogleGenAI } from '@google/genai';
import {
  appendAgentLog,
  getDecryptedSecretsForUser,
} from '../db/agentSecrets.ts';
import {
  SERVER_BUSY_MESSAGE_UZ,
  getRotatedGeminiPool,
  isBusyOr503Error,
  isInvalidOrAuthError,
  isQuotaOr429Error,
  recordGeminiKeyFailure,
  recordGeminiKeySuccess,
} from './geminiKeyPool.ts';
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
  httpStatus?: number;
  allBusy?: boolean;
  skippedAttempts: Array<{ provider: string; label: string; reason: string }>;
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

  // 2. Shared round-robin Gemini API key pool (ai_settings + gemini_api_keys + ENV)
  const pool = await getRotatedGeminiPool({
    userId: options.userId,
    advanceCursor: true,
    includeCoolingFallback: false,
  });

  let geminiFailureMsg = SERVER_BUSY_MESSAGE_UZ;
  let geminiFailureStatus = 503;

  if (pool.orderedKeys.length === 0) {
    if (pool.allBusyOrExhausted) {
      geminiFailureMsg = SERVER_BUSY_MESSAGE_UZ;
      geminiFailureStatus = 503;
    } else {
      geminiFailureMsg =
        'AI xizmati vaqtincha sozlanmagan. Administrator bilan bog‘laning.';
      geminiFailureStatus = 503;
    }
  } else {
    for (const keyItem of pool.orderedKeys) {
      const res = await callSingleGeminiKey({
        apiKey: keyItem.apiKey,
        model: geminiModel,
        systemPrompt: options.systemPrompt,
        history: options.history,
        userMessage: options.userMessage,
        mediaParts: options.mediaParts,
      });

      if (res.ok) {
        await recordGeminiKeySuccess(keyItem).catch(() => {});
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

      const fail = await recordGeminiKeyFailure(keyItem, res.status, res.message);
      const reason =
        fail.classified === 'quota'
          ? 'Limit tugadi (429)'
          : fail.classified === 'busy'
          ? 'Server band (503)'
          : fail.classified === 'invalid'
          ? 'Noto‘g‘ri kalit'
          : 'Vaqtincha xatolik';

      skippedAttempts.push({
        provider: 'gemini_pool',
        label: keyItem.label,
        reason,
      });
    }

    geminiFailureMsg = SERVER_BUSY_MESSAGE_UZ;
    geminiFailureStatus = 503;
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
    httpStatus: geminiFailureStatus,
    allBusy: geminiFailureMsg === SERVER_BUSY_MESSAGE_UZ,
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

  const pool = await getRotatedGeminiPool({
    userId: options.userId,
    advanceCursor: true,
    includeCoolingFallback: false,
  });

  if (pool.orderedKeys.length === 0) {
    return {
      ok: false,
      message: pool.allBusyOrExhausted
        ? SERVER_BUSY_MESSAGE_UZ
        : 'Faol Gemini API kaliti topilmadi.',
      httpStatus: 503,
      allBusy: pool.allBusyOrExhausted,
      skippedAttempts,
    };
  }

  for (const keyItem of pool.orderedKeys) {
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
      await recordGeminiKeySuccess(keyItem).catch(() => {});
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
      return {
        ok: false,
        message: isQuotaOr429Error(res.status, res.message) || isBusyOr503Error(res.status, res.message)
          ? SERVER_BUSY_MESSAGE_UZ
          : res.message,
        httpStatus: isInvalidOrAuthError(res.status, res.message) ? 403 : 503,
        skippedAttempts,
      };
    }

    const fail = await recordGeminiKeyFailure(keyItem, res.status, res.message);
    skippedAttempts.push({
      provider: 'gemini_pool',
      label: keyItem.label,
      reason:
        fail.classified === 'quota'
          ? 'Limit tugadi (429)'
          : fail.classified === 'busy'
          ? 'Server band (503)'
          : fail.classified === 'invalid'
          ? 'Noto‘g‘ri kalit'
          : 'Vaqtincha xatolik',
    });
  }

  return {
    ok: false,
    message: SERVER_BUSY_MESSAGE_UZ,
    httpStatus: 503,
    allBusy: true,
    skippedAttempts,
  };
}

/**
 * Unified Speech-to-Text router for all 4 agents (Javlon, Madina, Sardor, Aziz).
 * Uses ElevenLabs STT (`scribe_v1`, key loaded dynamically from DB) as primary,
 * with automatic silent fallback to Gemini STT (`stt` scope).
 */
export async function transcribeSpeechWithFailover(options: {
  userId: number;
  audioBuffer: Buffer;
  mimeType: string;
  fileName?: string;
  language?: string;
  signal?: AbortSignal;
}) {
  const { transcribeSpeechWithFallback } = await import('./elevenLabsStt.ts');
  return transcribeSpeechWithFallback(options);
}

