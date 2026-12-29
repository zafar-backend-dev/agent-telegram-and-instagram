import { INITIAL_STATE } from '../data/defaults.ts';
import type {
  AgentChatMessage,
  AiProviderMode,
  DashboardState,
  GeminiKeyStatus,
} from '../types.ts';

export interface MemUser {
  id: number;
  uid: string;
  email: string;
  displayName: string;
  photoUrl: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface MemAgentSettings {
  id: number;
  userId: number;
  aiProviderMode: AiProviderMode;
  omniRouteUrl: string;
  omniRouteModel: string;
  omniRouteApiKeyEnc: string;
  omniRouteApiKeyMask: string;
  geminiModel: string;
  telegramApiIdEnc: string;
  telegramApiHashEnc: string;
  telegramSessionEnc: string;
  telegramPhoneMasked: string;
  telegramAccountName: string;
  telegramUsername: string;
  telegramConnected: boolean;
  pexelsApiKeyEnc: string;
  pexelsApiKeyMask: string;
  updatedAt: Date;
}

export interface MemGeminiKey {
  id: number;
  userId: number;
  label: string;
  apiKeyEnc: string;
  keyMask: string;
  enabled: boolean;
  status: GeminiKeyStatus;
  cooldownUntil: Date | null;
  lastError: string;
  successCount: number;
  errorCount: number;
  lastUsedAt: Date | null;
  sortOrder: number;
  createdAt: Date;
  updatedAt: Date;
}

interface MemoryStore {
  nextUserId: number;
  nextSettingsId: number;
  nextKeyId: number;
  usersByUid: Map<string, MemUser>;
  usersById: Map<number, MemUser>;
  settingsByUserId: Map<number, MemAgentSettings>;
  geminiKeysByUserId: Map<number, MemGeminiKey[]>;
  statesByUserId: Map<number, DashboardState>;
  agentChatMessagesByUserId: Map<number, AgentChatMessage[]>;
}

declare global {
  var _agentMemoryStore: MemoryStore | undefined;
}

export function getMemoryStore(): MemoryStore {
  if (!global._agentMemoryStore) {
    global._agentMemoryStore = {
      nextUserId: 1,
      nextSettingsId: 1,
      nextKeyId: 1,
      usersByUid: new Map(),
      usersById: new Map(),
      settingsByUserId: new Map(),
      geminiKeysByUserId: new Map(),
      statesByUserId: new Map(),
      agentChatMessagesByUserId: new Map(),
    };
  }
  return global._agentMemoryStore;
}

function cloneInitialState(): DashboardState {
  return structuredClone(INITIAL_STATE);
}

export function memGetOrCreateUser(
  uid: string,
  email: string,
  displayName = '',
  photoUrl = ''
): MemUser {
  const store = getMemoryStore();
  const safeName = displayName.trim().slice(0, 120);
  const safePhoto =
    photoUrl.startsWith('https://') || photoUrl.startsWith('http://')
      ? photoUrl.slice(0, 500)
      : '';
  const existing = store.usersByUid.get(uid);
  if (existing) {
    existing.email = email || existing.email;
    existing.displayName = safeName || existing.displayName;
    existing.photoUrl = safePhoto || existing.photoUrl;
    existing.updatedAt = new Date();
    return existing;
  }
  const now = new Date();
  const user: MemUser = {
    id: store.nextUserId++,
    uid,
    email: email || '',
    displayName: safeName,
    photoUrl: safePhoto,
    createdAt: now,
    updatedAt: now,
  };
  store.usersByUid.set(uid, user);
  store.usersById.set(user.id, user);
  return user;
}

export function memEnsureState(userId: number): DashboardState {
  const store = getMemoryStore();
  let state = store.statesByUserId.get(userId);
  if (!state) {
    state = cloneInitialState();
    state.ai.omniRouteUrl = (process.env.OMNIROUTE_URL || '').trim();
    state.ai.modelName = (
      process.env.OMNIROUTE_MODEL || state.ai.modelName
    ).trim();
    store.statesByUserId.set(userId, state);
  }
  return state;
}

export function memEnsureSettings(userId: number): MemAgentSettings {
  const store = getMemoryStore();
  let row = store.settingsByUserId.get(userId);
  if (!row) {
    row = {
      id: store.nextSettingsId++,
      userId,
      aiProviderMode: 'auto',
      omniRouteUrl: (process.env.OMNIROUTE_URL || '').trim(),
      omniRouteModel: (
        process.env.OMNIROUTE_MODEL || 'smart-coder'
      ).trim(),
      omniRouteApiKeyEnc: '',
      omniRouteApiKeyMask: '',
      geminiModel: 'gemini-helium',
      telegramApiIdEnc: '',
      telegramApiHashEnc: '',
      telegramSessionEnc: '',
      telegramPhoneMasked: '',
      telegramAccountName: '',
      telegramUsername: '',
      telegramConnected: false,
      pexelsApiKeyEnc: '',
      pexelsApiKeyMask: '',
      updatedAt: new Date(),
    };
    store.settingsByUserId.set(userId, row);
  }
  return row;
}

export function memGetGeminiKeys(userId: number): MemGeminiKey[] {
  const store = getMemoryStore();
  let list = store.geminiKeysByUserId.get(userId);
  if (!list) {
    list = [];
    store.geminiKeysByUserId.set(userId, list);
  }
  return list;
}

export function memNextGeminiKeyId(): number {
  return getMemoryStore().nextKeyId++;
}

export function memGetAgentChatMessages(userId: number): AgentChatMessage[] {
  const store = getMemoryStore();
  let list = store.agentChatMessagesByUserId.get(userId);
  if (!list) {
    list = [];
    store.agentChatMessagesByUserId.set(userId, list);
  }
  return list;
}
