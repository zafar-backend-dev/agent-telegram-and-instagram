import {
  API_BASE_PATH,
  OMNIROUTE_DEFAULTS,
  resolveApiUrl as buildApiUrl,
} from '../../const.js';
import type {
  AuthUser,
  ConfigUpdatePayload,
  DashboardState,
  PublicServerConfig,
  StatusCheckResult,
} from '../types';
import { INITIAL_STATE } from '../data/defaults';
import { auth } from '../lib/firebase';
import { getSessionAccessToken } from '../lib/sessionToken';

const RAW_API_BASE =
  ((import.meta as unknown as { env?: Record<string, string | undefined> }).env?.VITE_API_URL) || '';

export function resolveApiUrl(input: string): string {
  return buildApiUrl(input || API_BASE_PATH, RAW_API_BASE);
}

async function apiFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const url = resolveApiUrl(input);
  const buildHeaders = async (forceRefresh: boolean) => {
    const headers = new Headers(init.headers);
    headers.set('X-Requested-With', 'AgentDashboard');
    const sessionToken = getSessionAccessToken();
    if (sessionToken) {
      headers.set('Authorization', `Bearer ${sessionToken}`);
    } else {
      await auth.authStateReady();
      const currentUser = auth.currentUser;
      if (currentUser) {
        const idToken = await currentUser.getIdToken(forceRefresh);
        headers.set('Authorization', `Bearer ${idToken}`);
      }
    }
    if (typeof init.body === 'string' && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }
    return headers;
  };

  const res = await fetch(url, {
    ...init,
    cache: 'no-store',
    headers: await buildHeaders(false),
  });

  if (res.status === 401 && !getSessionAccessToken() && auth.currentUser) {
    return fetch(url, {
      ...init,
      cache: 'no-store',
      headers: await buildHeaders(true),
    });
  }
  return res;
}

// Pure Cloud SQL persistence: no localStorage state cache.
export function isLocalBrowserOrigin(): boolean {
  if (typeof window === 'undefined') return false;
  const host = window.location.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  return host === 'localhost' || host === '127.0.0.1' || host === '::1';
}

export function validateOmniRouteUrlClient(
  raw: string,
  allowLocal: boolean = isLocalBrowserOrigin()
): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return allowLocal
      ? 'URL noto‘g‘ri formatda. Misol: http://localhost:8080 yoki https://api.example.com'
      : 'URL noto‘g‘ri formatda. Misol: https://api.example.com';
  }
  if (parsed.username || parsed.password) {
    return 'URL ichida login yoki parol bo‘lmasligi kerak.';
  }
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  const isLoopback = host === 'localhost' || host === '127.0.0.1' || host === '::1';
  if (parsed.protocol === 'http:') {
    if (!allowLocal || !isLoopback) {
      return allowLocal
        ? 'HTTP faqat localhost / 127.0.0.1 / [::1] uchun ruxsat etiladi. Tashqi manzillar uchun https:// ishlating.'
        : 'Bulutli server uchun https:// manzil kerak (mahalliy OmniRoute uchun ngrok / Cloudflare Tunnel ishlating yoki Gemini Pool ni tanlang).';
    }
  } else if (parsed.protocol !== 'https:') {
    return 'Faqat https:// manzil kiriting (mahalliy server uchun ngrok / Cloudflare Tunnel).';
  }
  const isBlockedPrivate =
    host === '0.0.0.0' ||
    host.endsWith('.local') ||
    host.endsWith('.localhost') ||
    host.endsWith('.internal') ||
    host.startsWith('fc') ||
    host.startsWith('fd') ||
    host.startsWith('fe80:') ||
    (host.startsWith('127.') && host !== '127.0.0.1') ||
    host.startsWith('10.') ||
    host.startsWith('192.168.') ||
    host.startsWith('169.254.') ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
    /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(host);
  if (isBlockedPrivate || (isLoopback && !allowLocal)) {
    return allowLocal
      ? 'Privat tarmoq IP manzillari bloklangan.'
      : '127.0.0.1, localhost yoki privat IP ishlatilmaydi.';
  }
  return null;
}

// --- Auth API ---

export async function fetchCurrentUser(): Promise<{
  ok: boolean;
  user?: AuthUser;
  localBackendAllowed?: boolean;
}> {
  try {
    const res = await apiFetch('/api/auth/me', { method: 'GET' });
    if (!res.ok) return { ok: false };
    const data = (await res.json()) as {
      ok?: boolean;
      user?: AuthUser;
      localBackendAllowed?: boolean;
    };
    return {
      ok: Boolean(data.ok && data.user),
      user: data.user,
      localBackendAllowed: Boolean(data.localBackendAllowed),
    };
  } catch {
    return { ok: false };
  }
}

// --- Protected Config & Data API ---

export const EMPTY_SERVER_CONFIG: PublicServerConfig = {
  aiProviderMode: 'gemini_pool',
  omniRouteUrl: '',
  omniRouteModel: OMNIROUTE_DEFAULTS.model,
  omniRouteApiKeyMask: '',
  geminiModel: 'gemini-helium',
  geminiKeysCount: 0,
  geminiActiveKeysCount: 0,
  telegramApiIdConfigured: false,
  telegramApiHashConfigured: false,
  telegramSessionConfigured: false,
  telegramConnected: false,
  telegramRuntimeOnline: false,
  telegramPhoneMasked: '',
  telegramAccountName: '',
  telegramUsername: '',
  omniRouteApiKeyConfigured: false,
  pexelsApiKeyConfigured: false,
  pexelsApiKeyMask: '',
  connectedMode: 'cloudsql',
};

export async function fetchServerConfig(): Promise<PublicServerConfig> {
  try {
    const res = await apiFetch('/api/config', { method: 'GET' });
    if (!res.ok) return EMPTY_SERVER_CONFIG;
    return (await res.json()) as PublicServerConfig;
  } catch {
    return EMPTY_SERVER_CONFIG;
  }
}

export async function fetchDashboardState(): Promise<DashboardState | null> {
  try {
    const res = await apiFetch('/api/dashboard-state', { method: 'GET' });
    if (!res.ok) return null;
    const data = (await res.json()) as { ok?: boolean; state?: Partial<DashboardState> | null };
    if (!data?.ok || !data.state) return null;
    const s = data.state;
    return {
      ...INITIAL_STATE,
      ...s,
      status: { ...INITIAL_STATE.status, ...(s.status ?? {}) },
      profile: { ...INITIAL_STATE.profile, ...(s.profile ?? {}) },
      ai: { ...INITIAL_STATE.ai, ...(s.ai ?? {}), apiKey: '' },
      reactions: { ...INITIAL_STATE.reactions, ...(s.reactions ?? {}) },
      groups: { ...INITIAL_STATE.groups, ...(s.groups ?? {}) },
    };
  } catch {
    return null;
  }
}

export async function saveServerConfig(
  payload: ConfigUpdatePayload
): Promise<{
  ok: boolean;
  message?: string;
  errorType?: string;
  config?: PublicServerConfig;
  syncResult?: StatusCheckResult | null;
  statusCheck?: StatusCheckResult | null;
}> {
  try {
    const res = await apiFetch('/api/config', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) {
      return {
        ok: false,
        errorType: data?.errorType,
        message: data?.message || 'Sozlamalarni saqlab bo‘lmadi.',
      };
    }
    return {
      ok: true,
      config: data.config as PublicServerConfig,
      syncResult: (data.syncResult ?? null) as StatusCheckResult | null,
      statusCheck: (data.statusCheck ?? null) as StatusCheckResult | null,
    };
  } catch {
    return {
      ok: false,
      errorType: 'Serverga ulanib bo‘lmadi',
      message: 'Serverga ulanib bo‘lmadi.',
    };
  }
}

export async function serverProxyRequest<T = unknown>(
  endpoint: string,
  method: 'GET' | 'POST' | 'PUT' | 'DELETE',
  body?: unknown
): Promise<Omit<StatusCheckResult, 'data'> & { data?: T }> {
  try {
    const res = await apiFetch(endpoint, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const data = await res.json();
    if (!res.ok || data?.ok === false) {
      return {
        ok: false,
        errorType:
          data?.errorType ||
          (res.status === 401 || res.status === 403
            ? 'Authorization failed'
            : 'Serverga ulanib bo‘lmadi'),
        message: data?.message || 'Serverga ulanib bo‘lmadi.',
        httpStatus: res.status,
      };
    }
    return { ok: true, data: data?.data as T, latencyMs: data?.latencyMs };
  } catch {
    return {
      ok: false,
      errorType: 'Serverga ulanib bo‘lmadi',
      message: 'Serverga ulanib bo‘lmadi.',
    };
  }
}

export function formatUptime(totalSeconds: number): string {
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  if (days > 0) return `${days} kun ${hours} soat`;
  if (hours > 0) return `${hours} soat ${minutes} daq`;
  return `${minutes} daqiqa`;
}

export function nowTimeString(): string {
  const d = new Date();
  return [d.getHours(), d.getMinutes(), d.getSeconds()]
    .map((n) => String(n).padStart(2, '0'))
    .join(':');
}

export async function fetchGeminiKeys(): Promise<import('../types').GeminiKeyItem[]> {
  try {
    const res = await apiFetch('/api/ai/gemini-keys', { method: 'GET' });
    if (!res.ok) return [];
    const data = (await res.json()) as { keys?: import('../types').GeminiKeyItem[] };
    return Array.isArray(data.keys) ? data.keys : [];
  } catch {
    return [];
  }
}

export async function addGeminiKeys(payload: {
  label?: string;
  apiKey?: string;
  bulkKeys?: string;
}): Promise<{
  ok: boolean;
  message?: string;
  added?: number;
  keys?: import('../types').GeminiKeyItem[];
  config?: PublicServerConfig;
}> {
  const res = await apiFetch('/api/ai/gemini-keys', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return res.json();
}

export async function updateGeminiKey(
  id: number,
  patch: { label?: string; enabled?: boolean; resetStatus?: boolean }
): Promise<{
  ok: boolean;
  message?: string;
  keys?: import('../types').GeminiKeyItem[];
  config?: PublicServerConfig;
}> {
  const res = await apiFetch(`/api/ai/gemini-keys/${id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });
  return res.json();
}

export async function deleteGeminiKey(id: number): Promise<{
  ok: boolean;
  message?: string;
  keys?: import('../types').GeminiKeyItem[];
  config?: PublicServerConfig;
}> {
  const res = await apiFetch(`/api/ai/gemini-keys/${id}`, { method: 'DELETE' });
  return res.json();
}

export async function testGeminiKey(id: number): Promise<{
  ok: boolean;
  latencyMs?: number;
  message?: string;
  keys?: import('../types').GeminiKeyItem[];
  config?: PublicServerConfig;
}> {
  const res = await apiFetch(`/api/ai/gemini-keys/${id}/test`, { method: 'POST' });
  return res.json();
}

export async function testAiFailover(payload: {
  prompt?: string;
  omniRouteUrl?: string;
  modelName?: string;
  apiKey?: string;
}): Promise<{
  ok: boolean;
  message?: string;
  latencyMs?: number;
  skippedAttempts?: Array<{ provider: string; label: string; reason: string }>;
  keys?: import('../types').GeminiKeyItem[];
  config?: PublicServerConfig;
  data?: {
    reply: string;
    provider: 'omniroute' | 'gemini_pool';
    model: string;
    keyLabel?: string;
    latencyMs: number;
    skippedAttempts: Array<{ provider: string; label: string; reason: string }>;
    keys: import('../types').GeminiKeyItem[];
    config: PublicServerConfig;
  };
}> {
  const res = await apiFetch('/api/ai/test', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return res.json();
}

export async function telegramSendCode(payload: {
  phone: string;
}): Promise<{
  ok: boolean;
  authSessionId?: string;
  phoneMasked?: string;
  message?: string;
  config?: PublicServerConfig;
}> {
  try {
    const res = await apiFetch('/api/telegram/send-code', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: payload.phone }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data?.ok === false) {
      return {
        ok: false,
        message: data?.message || 'Telegram serveriga ulanib bo‘lmadi.',
      };
    }
    return data;
  } catch {
    return {
      ok: false,
      message: 'Telegram serveriga ulanib bo‘lmadi. Internet aloqasini tekshiring.',
    };
  }
}

export async function telegramVerifyCode(payload: {
  authSessionId: string;
  code: string;
}): Promise<{
  ok: boolean;
  needs2fa?: boolean;
  authSessionId?: string;
  message?: string;
  account?: { fullName: string; firstName: string; lastName: string; username: string; phoneMasked: string };
  config?: PublicServerConfig;
  integrations?: import('../types').UserIntegrationsMap;
}> {
  try {
    const res = await apiFetch('/api/telegram/verify-code', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data?.ok === false) {
      return {
        ok: false,
        message: data?.message || 'Tasdiqlash kodi noto‘g‘ri.',
      };
    }
    return data;
  } catch {
    return {
      ok: false,
      message: 'Telegram serveriga ulanib bo‘lmadi. Qayta urinib ko‘ring.',
    };
  }
}

export async function telegramVerifyPassword(payload: {
  authSessionId: string;
  password: string;
}): Promise<{
  ok: boolean;
  message?: string;
  account?: { fullName: string; firstName: string; lastName: string; username: string; phoneMasked: string };
  config?: PublicServerConfig;
  integrations?: import('../types').UserIntegrationsMap;
}> {
  try {
    const res = await apiFetch('/api/telegram/verify-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data?.ok === false) {
      return {
        ok: false,
        message: data?.message || 'Ikki bosqichli parol noto‘g‘ri.',
      };
    }
    return data;
  } catch {
    return {
      ok: false,
      message: 'Telegram serveriga ulanib bo‘lmadi. Qayta urinib ko‘ring.',
    };
  }
}

export async function telegramConnectSession(payload: {
  sessionString: string;
}): Promise<{
  ok: boolean;
  message?: string;
  account?: { fullName: string; firstName: string; lastName: string; username: string; phoneMasked: string };
  config?: PublicServerConfig;
  integrations?: import('../types').UserIntegrationsMap;
}> {
  try {
    const res = await apiFetch('/api/telegram/connect-session', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionString: payload.sessionString }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data?.ok === false) {
      return {
        ok: false,
        message: data?.message || 'Telegram sessiyasini ulab bo‘lmadi.',
      };
    }
    return data;
  } catch {
    return {
      ok: false,
      message: 'Telegram serveriga ulanib bo‘lmadi. Qayta urinib ko‘ring.',
    };
  }
}

export async function telegramControl(
  action: 'start' | 'stop' | 'disconnect'
): Promise<{
  ok: boolean;
  message?: string;
  config?: PublicServerConfig;
  integrations?: import('../types').UserIntegrationsMap;
}> {
  try {
    const res = await apiFetch(`/api/telegram/${action}`, { method: 'POST' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data?.ok === false) {
      return {
        ok: false,
        message: data?.message || 'Amalni bajarib bo‘lmadi.',
      };
    }
    return data;
  } catch {
    return {
      ok: false,
      message: 'Telegram serveriga ulanib bo‘lmadi.',
    };
  }
}

export async function copyToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fallback below handles iframe Permissions-Policy restrictions
    }
  }
  if (typeof document === 'undefined') return false;
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.top = '-9999px';
    textarea.style.left = '-9999px';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    textarea.setSelectionRange(0, textarea.value.length);
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export async function fetchAgentChatContext(): Promise<{
  ok: boolean;
  message?: string;
  data?: {
    keys: import('../types').GeminiKeyItem[];
    snapshot: import('../types').AgentChatSnapshot;
  };
}> {
  try {
    const res = await apiFetch('/api/agent-chat/context', { method: 'GET' });
    const data = await res.json();
    if (!res.ok || data?.ok === false) {
      return { ok: false, message: data?.message || 'Holatni yuklab bo‘lmadi.' };
    }
    return { ok: true, data: data?.data };
  } catch {
    return { ok: false, message: 'Serverga ulanib bo‘lmadi.' };
  }
}

export async function sendAgentChatMessage(payload: {
  message: string;
  agentMode: import('../types').AgentChatRequestMode;
  history: Array<{ role: 'user' | 'assistant'; text: string; time?: string }>;
  customEmployee?: {
    name: string;
    role: string;
    systemPrompt: string;
    tasksSummary?: string;
    colleaguesSummary?: string;
    language?: string;
  };
}): Promise<{
  ok: boolean;
  status?: number;
  message?: string;
  agentId?: import('../types').AgentPersonaId;
  skippedAttempts?: import('../types').AgentSkippedAttempt[];
  keys?: import('../types').GeminiKeyItem[];
  snapshot?: import('../types').AgentChatSnapshot;
  data?: import('../types').AgentChatResponseData;
}> {
  try {
    const res = await apiFetch('/api/agent-chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok || data?.ok === false) {
      return {
        ok: false,
        status: res.status,
        message: data?.message || 'Agent javob bera olmadi.',
        agentId: data?.agentId,
        skippedAttempts: Array.isArray(data?.skippedAttempts) ? data.skippedAttempts : [],
        keys: Array.isArray(data?.keys) ? data.keys : undefined,
        snapshot: data?.snapshot,
      };
    }
    return { ok: true, status: res.status, data: data?.data };
  } catch {
    return { ok: false, status: 0, message: 'Serverga ulanib bo‘lmadi.' };
  }
}

async function consumeSseStream(
  res: Response,
  onEvent: (event: string, data: Record<string, unknown>) => void,
  signal?: AbortSignal
): Promise<void> {
  if (!res.body) throw new Error('Stream body missing');
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  const flushBlock = (block: string) => {
    const lines = block.split('\n');
    let eventName = 'message';
    const dataLines: string[] = [];
    for (const rawLine of lines) {
      const line = rawLine.trimEnd();
      if (line.startsWith('event:')) {
        eventName = line.slice(6).trim();
      } else if (line.startsWith('data:')) {
        dataLines.push(line.slice(5).trim());
      }
    }
    if (dataLines.length === 0) return;
    try {
      const parsed = JSON.parse(dataLines.join('\n')) as Record<string, unknown>;
      onEvent(eventName, parsed);
    } catch {
      // Ignore malformed chunk
    }
  };

  while (!signal?.aborted) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let sepIdx = buffer.indexOf('\n\n');
    while (sepIdx >= 0) {
      const block = buffer.slice(0, sepIdx);
      buffer = buffer.slice(sepIdx + 2);
      if (block.trim()) flushBlock(block);
      sepIdx = buffer.indexOf('\n\n');
    }
  }
  if (buffer.trim()) flushBlock(buffer);
}

export async function streamAgentChatMessage(
  payload: {
    message: string;
    agentMode: import('../types').AgentChatRequestMode;
    history: Array<{ role: 'user' | 'assistant'; text: string; time?: string }>;
    customEmployee?: {
      name: string;
      role: string;
      systemPrompt: string;
      tasksSummary?: string;
      colleaguesSummary?: string;
      language?: string;
    };
  },
  callbacks: {
    onDelta: (chunk: string, accumulated: string) => void;
    onDone?: (meta: { reply: string; latencyMs?: number; model?: string }) => void;
    onError?: (message: string) => void;
  },
  signal?: AbortSignal
): Promise<{ ok: boolean; status?: number; reply: string; message?: string }> {
  let accumulated = '';
  try {
    const res = await apiFetch('/api/agent-chat/stream', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal,
    });
    if (!res.ok) {
      let msg = 'Agent javob bera olmadi.';
      try {
        const j = (await res.json()) as { message?: string };
        if (j?.message) msg = j.message;
      } catch {
        // Ignore
      }
      callbacks.onError?.(msg);
      return { ok: false, status: res.status, reply: '', message: msg };
    }

    let finalError = '';
    await consumeSseStream(
      res,
      (event, data) => {
        if (event === 'delta' && typeof data.text === 'string') {
          accumulated += data.text;
          callbacks.onDelta(data.text, accumulated);
        } else if (event === 'done') {
          const reply = typeof data.reply === 'string' && data.reply.trim() ? data.reply.trim() : accumulated.trim();
          accumulated = reply;
          callbacks.onDone?.({
            reply,
            latencyMs: typeof data.latencyMs === 'number' ? data.latencyMs : undefined,
            model: typeof data.model === 'string' ? data.model : undefined,
          });
        } else if (event === 'error') {
          finalError = typeof data.message === 'string' ? data.message : 'Xatolik yuz berdi.';
          callbacks.onError?.(finalError);
        }
      },
      signal
    );

    if (finalError && !accumulated.trim()) {
      return { ok: false, status: 502, reply: '', message: finalError };
    }
    return { ok: true, status: res.status, reply: accumulated.trim() };
  } catch (err) {
    if ((err as { name?: string })?.name === 'AbortError') {
      return { ok: Boolean(accumulated.trim()), status: 0, reply: accumulated.trim() };
    }
    const msg = 'Serverga ulanib bo‘lmadi.';
    callbacks.onError?.(msg);
    return { ok: false, status: 0, reply: accumulated.trim(), message: msg };
  }
}

export async function streamAgentSpeechPcm(
  payload: {
    text: string;
    agentId: import('../types').AgentPersonaId;
    voice?: 'Puck' | 'Charon' | 'Kore' | 'Fenrir' | 'Zephyr';
  },
  callbacks: {
    onPcmChunk: (base64Pcm: string, sampleRate: number) => void;
    onError?: (message: string, status?: number) => void;
  },
  signal?: AbortSignal
): Promise<{ ok: boolean; chunksReceived: number; status?: number; message?: string }> {
  let chunksReceived = 0;
  try {
    const res = await apiFetch('/api/agent-chat/tts/live', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal,
    });
    if (!res.ok) {
      let msg = 'Ovoz oqimi ochilmadi.';
      try {
        const j = (await res.json()) as { message?: string };
        if (j?.message) msg = j.message;
      } catch {
        // Ignore
      }
      callbacks.onError?.(msg, res.status);
      return { ok: false, chunksReceived: 0, status: res.status, message: msg };
    }

    let errMsg = '';
    let errStatus: number | undefined;
    await consumeSseStream(
      res,
      (event, data) => {
        if (event === 'pcm' && typeof data.data === 'string') {
          chunksReceived += 1;
          const sr = typeof data.sampleRate === 'number' ? data.sampleRate : 24000;
          callbacks.onPcmChunk(data.data, sr);
        } else if (event === 'error') {
          errMsg = typeof data.message === 'string' ? data.message : 'TTS oqim xatoligi.';
          errStatus = typeof data.status === 'number' ? data.status : 502;
          callbacks.onError?.(errMsg, errStatus);
        }
      },
      signal
    );

    if (chunksReceived === 0) {
      return {
        ok: false,
        chunksReceived: 0,
        status: errStatus ?? 502,
        message: errMsg || 'Audio yaratilmadi — model javob qaytarmadi.',
      };
    }
    return { ok: true, chunksReceived };
  } catch (err) {
    if ((err as { name?: string })?.name === 'AbortError') {
      return { ok: chunksReceived > 0, chunksReceived, status: 499 };
    }
    const msg = 'Tarmoq xatosi — internet aloqasini tekshiring.';
    callbacks.onError?.(msg, 0);
    return { ok: false, chunksReceived, status: 0, message: msg };
  }
}

export interface TtsWavMeta {
  validWav: boolean;
  byteLength: number;
  sampleRate: number | null;
  channels: number | null;
  bitsPerSample: number | null;
  durationSec: number | null;
}

export interface TtsPlanChunk {
  index: number;
  text: string;
  charLength: number;
  byteLength: number;
  charStart: number;
  charEnd: number;
  paragraphBreakAfter: boolean;
  cached: boolean;
}

export interface TtsPlanData {
  model: string;
  voice: string;
  langVersion: string;
  totalChars: number;
  totalBytes: number;
  totalChunks: number;
  cachedCount: number;
  chunks: TtsPlanChunk[];
}

export interface TtsChunkResponseData {
  audioBase64: string;
  mimeType: string;
  model: string;
  voice: string;
  normalizedText: string;
  style: string;
  keyLabel: string;
  latencyMs: number;
  cacheHit?: boolean;
  splitParts?: number;
  wavMeta?: TtsWavMeta;
}

export async function planAgentSpeech(
  payload: {
    text: string;
    agentId: import('../types').AgentPersonaId;
    voice?: 'Puck' | 'Charon' | 'Kore' | 'Fenrir' | 'Zephyr';
  },
  signal?: AbortSignal
): Promise<{
  ok: boolean;
  message?: string;
  data?: TtsPlanData;
}> {
  try {
    const res = await apiFetch('/api/agent-chat/tts/plan', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal,
    });
    const data = await res.json();
    if (!res.ok || data?.ok === false) {
      return {
        ok: false,
        message: data?.message || 'Matnni qismlarga ajratib bo‘lmadi.',
      };
    }
    return { ok: true, data: data?.data };
  } catch (err) {
    if ((err as Error)?.name === 'AbortError') {
      return { ok: false, message: 'Bekor qilindi.' };
    }
    return { ok: false, message: 'Ovoz serveriga ulanib bo‘lmadi.' };
  }
}

export async function synthesizeAgentSpeechChunk(
  payload: {
    text: string;
    agentId: import('../types').AgentPersonaId;
    voice?: 'Puck' | 'Charon' | 'Kore' | 'Fenrir' | 'Zephyr';
    alreadyNormalized?: boolean;
  },
  signal?: AbortSignal
): Promise<{
  ok: boolean;
  status?: number;
  code?: string;
  retryable?: boolean;
  message?: string;
  aborted?: boolean;
  data?: TtsChunkResponseData;
}> {
  try {
    const res = await apiFetch('/api/agent-chat/tts/chunk', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal,
    });
    const data = await res.json();
    if (!res.ok || data?.ok === false) {
      return {
        ok: false,
        status: res.status,
        code: data?.code,
        retryable: Boolean(data?.retryable),
        message: data?.message || 'O‘zbekcha ovoz yaratib bo‘lmadi.',
      };
    }
    return { ok: true, data: data?.data };
  } catch (err) {
    if ((err as Error)?.name === 'AbortError') {
      return { ok: false, aborted: true, retryable: false, message: 'Bekor qilindi.' };
    }
    return {
      ok: false,
      retryable: true,
      code: 'network',
      message: 'Internet yoki server aloqasi uzildi. Tayyor qismlar saqlandi.',
    };
  }
}

export async function synthesizeAgentSpeech(
  payload: {
    text: string;
    agentId: import('../types').AgentPersonaId;
    voice?: 'Puck' | 'Charon' | 'Kore' | 'Fenrir' | 'Zephyr';
  },
  signal?: AbortSignal
): Promise<{
  ok: boolean;
  status?: number;
  code?: string;
  retryable?: boolean;
  message?: string;
  data?: TtsChunkResponseData;
}> {
  try {
    const res = await apiFetch('/api/agent-chat/tts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data?.ok === false) {
      return {
        ok: false,
        status: res.status,
        code: data?.code,
        retryable: Boolean(data?.retryable),
        message: data?.message || 'O‘zbekcha ovoz yaratib bo‘lmadi.',
      };
    }
    return { ok: true, status: res.status, data: data?.data };
  } catch (err) {
    if ((err as Error)?.name === 'AbortError') {
      return { ok: false, status: 499, message: 'Bekor qilindi.' };
    }
    return {
      ok: false,
      status: 0,
      retryable: true,
      message: 'Tarmoq xatosi — internet aloqasini tekshiring.',
    };
  }
}

export async function saveUiPrefs(patch: {
  sidebarCollapsed?: boolean;
}): Promise<boolean> {
  try {
    const res = await apiFetch('/api/ui-prefs', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function fetchAgentChatMessages(
  agentIdOrOptions?:
    | import('../types').AgentPersonaId
    | {
        agentId?: import('../types').AgentPersonaId;
        limit?: number;
        beforeId?: number | null;
        signal?: AbortSignal;
      }
): Promise<{
  ok: boolean;
  messages: import('../types').AgentChatMessage[];
  hasMore: boolean;
  nextCursor: number | null;
}> {
  try {
    const opts =
      typeof agentIdOrOptions === 'string'
        ? { agentId: agentIdOrOptions }
        : agentIdOrOptions ?? {};
    const params = new URLSearchParams();
    if (opts.agentId) params.set('agentId', opts.agentId);
    if (typeof opts.limit === 'number' && Number.isFinite(opts.limit)) {
      params.set('limit', String(Math.max(1, Math.min(100, Math.floor(opts.limit)))));
    }
    if (typeof opts.beforeId === 'number' && Number.isFinite(opts.beforeId) && opts.beforeId > 0) {
      params.set('beforeId', String(Math.floor(opts.beforeId)));
    }
    const qs = params.toString();
    const res = await apiFetch(`/api/agent-chat/messages${qs ? `?${qs}` : ''}`, {
      method: 'GET',
      signal: opts.signal,
    });
    if (!res.ok) return { ok: false, messages: [], hasMore: false, nextCursor: null };
    const data = (await res.json()) as {
      ok?: boolean;
      messages?: import('../types').AgentChatMessage[];
      hasMore?: boolean;
      nextCursor?: number | null;
    };
    return {
      ok: Boolean(data?.ok !== false),
      messages: Array.isArray(data?.messages) ? data.messages : [],
      hasMore: Boolean(data?.hasMore),
      nextCursor: typeof data?.nextCursor === 'number' ? data.nextCursor : null,
    };
  } catch {
    return { ok: false, messages: [], hasMore: false, nextCursor: null };
  }
}

export async function clearAgentChatMessages(
  agentId?: import('../types').AgentPersonaId
): Promise<boolean> {
  try {
    const query = agentId ? `?agentId=${encodeURIComponent(agentId)}` : '';
    const res = await apiFetch(`/api/agent-chat/messages${query}`, { method: 'DELETE' });
    return res.ok;
  } catch {
    return false;
  }
}

export async function fetchDatabaseConfig(): Promise<{
  ok: boolean;
  message?: string;
  data?: import('../types').DatabaseConfigPublic;
}> {
  try {
    const res = await apiFetch('/api/database/config', { method: 'GET' });
    const data = await res.json();
    if (!res.ok || data?.ok === false) {
      return { ok: false, message: data?.message || 'Database holatini yuklab bo‘lmadi.' };
    }
    return { ok: true, data: data?.data };
  } catch {
    return { ok: false, message: 'Serverga ulanib bo‘lmadi.' };
  }
}

export async function testDatabaseConfig(payload: {
  connectionString?: string;
  host: string;
  port: number;
  dbName: string;
  user: string;
  password: string;
  sslMode: import('../types').DatabaseSslMode;
  supabaseUrl?: string;
}): Promise<{
  ok: boolean;
  message?: string;
  data?: import('../types').DatabaseProbeData;
}> {
  try {
    const res = await apiFetch('/api/database/test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok || data?.ok === false) {
      return { ok: false, message: data?.message || 'Ulanishni tekshirib bo‘lmadi.' };
    }
    return { ok: true, data: data?.data };
  } catch {
    return { ok: false, message: 'Serverga ulanib bo‘lmadi.' };
  }
}

export async function saveDatabaseConfig(payload: {
  connectionString?: string;
  host: string;
  port: number;
  dbName: string;
  user: string;
  password: string;
  sslMode: import('../types').DatabaseSslMode;
  supabaseUrl?: string;
}): Promise<{
  ok: boolean;
  message?: string;
  data?: import('../types').DatabaseConfigPublic;
}> {
  try {
    const res = await apiFetch('/api/database/save', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok || data?.ok === false) {
      return { ok: false, message: data?.message || 'Saqlab bo‘lmadi.' };
    }
    return { ok: true, message: data?.message, data: data?.data };
  } catch {
    return { ok: false, message: 'Serverga ulanib bo‘lmadi.' };
  }
}

export async function initDatabaseSchema(): Promise<{
  ok: boolean;
  message?: string;
  data?: import('../types').DatabaseConfigPublic;
}> {
  try {
    const res = await apiFetch('/api/database/init-schema', { method: 'POST' });
    const data = await res.json();
    if (!res.ok || data?.ok === false) {
      return { ok: false, message: data?.message || 'Jadvallarni yaratib bo‘lmadi.' };
    }
    return { ok: true, message: data?.message, data: data?.data };
  } catch {
    return { ok: false, message: 'Serverga ulanib bo‘lmadi.' };
  }
}

export async function fetchUserIntegrations(): Promise<{
  ok: boolean;
  message?: string;
  integrations?: import('../types').UserIntegrationsMap;
}> {
  try {
    const res = await apiFetch('/api/user-integrations/me', { method: 'GET' });
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      message?: string;
      integrations?: import('../types').UserIntegrationsMap;
    };
    if (!res.ok || data.ok === false) {
      return { ok: false, message: data.message || 'Ulanishlarni yuklab bo‘lmadi.' };
    }
    return { ok: true, integrations: data.integrations };
  } catch {
    return { ok: false, message: 'Serverga ulanib bo‘lmadi.' };
  }
}

export async function saveUserTelegramIntegration(payload: {
  action?: 'connect' | 'disconnect' | 'start' | 'stop';
  mode?: 'session';
  sessionString?: string;
}): Promise<{
  ok: boolean;
  message?: string;
  integrations?: import('../types').UserIntegrationsMap;
}> {
  try {
    const res = await apiFetch('/api/user-integrations/me', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ platform: 'telegram', ...payload }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      message?: string;
      integrations?: import('../types').UserIntegrationsMap;
    };
    if (!res.ok || data.ok === false) {
      return { ok: false, message: data.message || 'Telegram sozlamalarini saqlab bo‘lmadi.' };
    }
    return { ok: true, message: data.message, integrations: data.integrations };
  } catch {
    return { ok: false, message: 'Serverga ulanib bo‘lmadi.' };
  }
}

export async function fetchVirtualOfficeBootstrap(): Promise<{
  ok: boolean;
  message?: string;
  data?: import('../types').VirtualOfficeBootstrap;
}> {
  try {
    const res = await apiFetch('/api/office/bootstrap', { method: 'GET' });
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      message?: string;
      data?: import('../types').VirtualOfficeBootstrap;
    };
    if (!res.ok || data.ok === false) {
      return { ok: false, message: data.message || 'Virtual ofis ma’lumotlarini yuklab bo‘lmadi.' };
    }
    return { ok: true, data: data.data };
  } catch {
    return { ok: false, message: 'Serverga ulanib bo‘lmadi.' };
  }
}

export async function updateVirtualOfficeAgent(
  agentId: string,
  patch: {
    statusKind?: import('../types').UserAgentStatusKind;
    statusLabel?: string;
    posture?: 'sit' | 'stand';
    systemPrompt?: string;
    name?: string;
    role?: string;
  }
): Promise<{
  ok: boolean;
  data?: import('../types').UserAgentRecord;
}> {
  try {
    const res = await apiFetch(`/api/office/agents/${encodeURIComponent(agentId)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      data?: import('../types').UserAgentRecord;
    };
    if (!res.ok || data.ok === false) return { ok: false };
    return { ok: true, data: data.data };
  } catch {
    return { ok: false };
  }
}

export async function fetchOfficeTasks(agentId?: string): Promise<{
  ok: boolean;
  tasks: import('../types').UserTaskRecord[];
}> {
  try {
    const query = agentId ? `?agentId=${encodeURIComponent(agentId)}` : '';
    const res = await apiFetch(`/api/tasks${query}`, { method: 'GET' });
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      data?: { tasks?: import('../types').UserTaskRecord[] };
    };
    if (!res.ok || data.ok === false) return { ok: false, tasks: [] };
    return { ok: true, tasks: Array.isArray(data.data?.tasks) ? data.data!.tasks : [] };
  } catch {
    return { ok: false, tasks: [] };
  }
}

export async function createOfficeTask(payload: {
  id?: string;
  agentId?: string;
  employeeId?: string;
  title: string;
  status?: import('../types').UserTaskStatus;
  priority?: import('../types').UserTaskPriority;
  dueLabel?: string;
}): Promise<{
  ok: boolean;
  message?: string;
  data?: import('../types').UserTaskRecord;
}> {
  try {
    const res = await apiFetch('/api/tasks', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      message?: string;
      data?: import('../types').UserTaskRecord;
    };
    if (!res.ok || data.ok === false) {
      return { ok: false, message: data.message || 'Vazifani saqlab bo‘lmadi.' };
    }
    return { ok: true, data: data.data };
  } catch {
    return { ok: false, message: 'Serverga ulanib bo‘lmadi.' };
  }
}

export async function updateOfficeTask(
  taskId: string,
  patch: {
    agentId?: string;
    employeeId?: string;
    title?: string;
    status?: import('../types').UserTaskStatus;
    priority?: import('../types').UserTaskPriority;
    dueLabel?: string;
  }
): Promise<{
  ok: boolean;
  data?: import('../types').UserTaskRecord;
}> {
  try {
    const res = await apiFetch(`/api/tasks/${encodeURIComponent(taskId)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      data?: import('../types').UserTaskRecord;
    };
    if (!res.ok || data.ok === false) return { ok: false };
    return { ok: true, data: data.data };
  } catch {
    return { ok: false };
  }
}

export async function deleteOfficeTask(taskId: string): Promise<boolean> {
  try {
    const res = await apiFetch(`/api/tasks/${encodeURIComponent(taskId)}`, {
      method: 'DELETE',
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function fetchAgentMemory(agentId?: string): Promise<{
  ok: boolean;
  memory: import('../types').AgentMemoryRecord[];
}> {
  try {
    const query = agentId ? `?agentId=${encodeURIComponent(agentId)}` : '';
    const res = await apiFetch(`/api/office/memory${query}`, { method: 'GET' });
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      data?: { memory?: import('../types').AgentMemoryRecord[] };
    };
    if (!res.ok || data.ok === false) return { ok: false, memory: [] };
    return { ok: true, memory: Array.isArray(data.data?.memory) ? data.data!.memory : [] };
  } catch {
    return { ok: false, memory: [] };
  }
}

export async function upsertAgentMemoryApi(payload: {
  agentId: string;
  key: string;
  value: string;
}): Promise<{
  ok: boolean;
  data?: import('../types').AgentMemoryRecord;
}> {
  try {
    const res = await apiFetch('/api/office/memory', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      data?: import('../types').AgentMemoryRecord;
    };
    if (!res.ok || data.ok === false) return { ok: false };
    return { ok: true, data: data.data };
  } catch {
    return { ok: false };
  }
}

export async function deleteAgentMemoryApi(agentId: string, key: string): Promise<boolean> {
  try {
    const res = await apiFetch(
      `/api/office/memory?agentId=${encodeURIComponent(agentId)}&key=${encodeURIComponent(key)}`,
      { method: 'DELETE' }
    );
    return res.ok;
  } catch {
    return false;
  }
}

export interface ElevenLabsSttSettingsResponse {
  ok: boolean;
  isConfigured: boolean;
  maskedKey: string;
  sttModel: string;
  updatedAt: string | null;
  message?: string;
}

export async function fetchElevenLabsSettings(): Promise<ElevenLabsSttSettingsResponse> {
  try {
    const res = await apiFetch('/api/admin/settings/elevenlabs', { method: 'GET' });
    const data = (await res.json().catch(() => ({}))) as Partial<ElevenLabsSttSettingsResponse>;
    if (!res.ok || data.ok === false) {
      return {
        ok: false,
        isConfigured: false,
        maskedKey: '',
        sttModel: 'scribe_v1',
        updatedAt: null,
        message: data.message || 'ElevenLabs sozlamalarini yuklab bo‘lmadi.',
      };
    }
    return {
      ok: true,
      isConfigured: Boolean(data.isConfigured),
      maskedKey: data.maskedKey || '',
      sttModel: data.sttModel || 'scribe_v1',
      updatedAt: data.updatedAt ?? null,
    };
  } catch {
    return {
      ok: false,
      isConfigured: false,
      maskedKey: '',
      sttModel: 'scribe_v1',
      updatedAt: null,
      message: 'Serverga ulanib bo‘lmadi.',
    };
  }
}

export async function saveElevenLabsSettings(payload: {
  apiKey?: string;
  sttModel?: string;
}): Promise<ElevenLabsSttSettingsResponse> {
  try {
    const res = await apiFetch('/api/admin/settings/elevenlabs', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = (await res.json().catch(() => ({}))) as Partial<ElevenLabsSttSettingsResponse>;
    if (!res.ok || data.ok === false) {
      return {
        ok: false,
        isConfigured: false,
        maskedKey: '',
        sttModel: payload.sttModel || 'scribe_v1',
        updatedAt: null,
        message: data.message || 'ElevenLabs sozlamalarini saqlab bo‘lmadi.',
      };
    }
    return {
      ok: true,
      isConfigured: Boolean(data.isConfigured),
      maskedKey: data.maskedKey || '',
      sttModel: data.sttModel || 'scribe_v1',
      updatedAt: data.updatedAt ?? null,
      message: data.message,
    };
  } catch {
    return {
      ok: false,
      isConfigured: false,
      maskedKey: '',
      sttModel: payload.sttModel || 'scribe_v1',
      updatedAt: null,
      message: 'Serverga ulanib bo‘lmadi.',
    };
  }
}

export async function testElevenLabsSettings(apiKey?: string): Promise<{
  ok: boolean;
  status: number;
  tier?: string;
  message: string;
}> {
  try {
    const res = await apiFetch('/api/admin/settings/elevenlabs/test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(apiKey ? { apiKey } : {}),
    });
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      status?: number;
      tier?: string;
      message?: string;
    };
    return {
      ok: Boolean(res.ok && data.ok !== false),
      status: data.status ?? res.status,
      tier: data.tier,
      message: data.message || (res.ok ? 'Kalit muvaffaqiyatli tasdiqlandi.' : 'Kalitni tekshirib bo‘lmadi.'),
    };
  } catch {
    return {
      ok: false,
      status: 503,
      message: 'Serverga ulanib bo‘lmadi.',
    };
  }
}

export async function transcribeAgentSpeech(payload: {
  audioBase64: string;
  mimeType: string;
  fileName?: string;
  language?: string;
  agentId?: string;
  signal?: AbortSignal;
}): Promise<{
  ok: boolean;
  text: string;
  provider?: 'elevenlabs' | 'gemini';
  model?: string;
  latencyMs?: number;
  message?: string;
}> {
  try {
    const res = await apiFetch('/api/agent-chat/stt', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        audioBase64: payload.audioBase64,
        mimeType: payload.mimeType,
        fileName: payload.fileName,
        language: payload.language || 'uz',
        agentId: payload.agentId,
      }),
      signal: payload.signal,
    });
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      message?: string;
      data?: {
        text?: string;
        provider?: 'elevenlabs' | 'gemini';
        model?: string;
        latencyMs?: number;
      };
    };
    if (!res.ok || data.ok === false) {
      return { ok: false, text: '', message: data.message || 'Ovozni matnga aylantirib bo‘lmadi.' };
    }
    return {
      ok: true,
      text: data.data?.text || '',
      provider: data.data?.provider,
      model: data.data?.model,
      latencyMs: data.data?.latencyMs,
    };
  } catch {
    return { ok: false, text: '', message: 'Serverga ulanib bo‘lmadi.' };
  }
}


