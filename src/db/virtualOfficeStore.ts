import crypto from 'node:crypto';
import { and, desc, eq, like } from 'drizzle-orm';
import { db, ensureDatabaseSchemaReady, isDatabaseConfigured } from './index.ts';
import {
  agentChatMessages,
  agentMemory,
  conversations,
  userAgents,
  users,
  userTasks,
} from './schema.ts';
import {
  getMemoryStore,
  memGetAgentChatMessages,
  memGetAgentConversations,
  memGetAgentMemory,
  memGetUserAgents,
  memGetUserTasks,
} from './memoryFallback.ts';
import type {
  AdminVirtualOfficeUserSummary,
  AgentChatMessage,
  AgentConversationSession,
  AgentMemoryRecord,
  AgentPersonaId,
  OfficeEmployeeSlug,
  UserAgentRecord,
  UserAgentStatusKind,
  UserTaskPriority,
  UserTaskRecord,
  UserTaskStatus,
} from '../types.ts';

export const PERSONA_TO_EMPLOYEE: Record<AgentPersonaId, OfficeEmployeeSlug> = {
  commander: 'javlon',
  analyst: 'madina',
  sentinel: 'sardor',
  scout: 'aziz',
};

export const EMPLOYEE_TO_PERSONA: Record<OfficeEmployeeSlug, AgentPersonaId> = {
  javlon: 'commander',
  madina: 'analyst',
  sardor: 'sentinel',
  aziz: 'scout',
};

export function normalizeAgentPersonaId(
  raw: string | null | undefined,
  fallback: AgentPersonaId = 'commander'
): AgentPersonaId {
  const val = String(raw || '').trim().toLowerCase();
  if (val === 'commander' || val === 'javlon') return 'commander';
  if (val === 'analyst' || val === 'madina') return 'analyst';
  if (val === 'sentinel' || val === 'sardor') return 'sentinel';
  if (val === 'scout' || val === 'aziz') return 'scout';
  return fallback;
}

export function personaToEmployeeId(agentId: AgentPersonaId): OfficeEmployeeSlug {
  return PERSONA_TO_EMPLOYEE[agentId] || 'javlon';
}

export const DEFAULT_USER_AGENTS: Array<{
  agentId: AgentPersonaId;
  employeeId: OfficeEmployeeSlug;
  name: string;
  role: string;
  systemPrompt: string;
  statusKind: UserAgentStatusKind;
  statusLabel: string;
  posture: 'sit' | 'stand';
}> = [
  {
    agentId: 'commander',
    employeeId: 'javlon',
    name: 'Javlon',
    role: 'Rahbar',
    systemPrompt:
      "Sen Javlonsan — foydalanuvchining shaxsiy Virtual Ofis rahbari (bosh koordinator). Foydalanuvchi nomidan Telegram, vazifalar, jamoa koordinatsiyasi va umumiy strategiya bo‘yicha aniq, qisqa, o‘zbek tilida javob berasan. Faqat shu foydalanuvchining ma’lumotlari va xotiralaridan foydalanasan.",
    statusKind: 'passive',
    statusLabel: 'Passiv',
    posture: 'sit',
  },
  {
    agentId: 'analyst',
    employeeId: 'madina',
    name: 'Madina',
    role: 'Analitik',
    systemPrompt:
      "Sen Madinasan — foydalanuvchining Virtual Ofis analitigi. Statistika, hisobotlar, trendlar, ko‘rsatkichlar va qaror qabul qilish uchun qisqa, aniq, o‘zbek tilida tahliliy javob berasan. Telegram akkaunt amallarini faqat Javlon bajarishini eslatishing mumkin. Faqat shu foydalanuvchining ma’lumotlari bilan ishlaysan.",
    statusKind: 'passive',
    statusLabel: 'Passiv',
    posture: 'sit',
  },
  {
    agentId: 'sentinel',
    employeeId: 'sardor',
    name: 'Sardor',
    role: 'Dasturchi',
    systemPrompt:
      "Sen Sardorsan — foydalanuvchining Virtual Ofis dasturchisi va texnik mutaxassisi. Dasturlash, avtomatlashtirish, xatolarni tuzatish, API va tizim arxitekturasi bo‘yicha amaliy, aniq, o‘zbek tilida yordam berasan. Faqat shu foydalanuvchining ma’lumotlari bilan ishlaysan.",
    statusKind: 'passive',
    statusLabel: 'Passiv',
    posture: 'sit',
  },
  {
    agentId: 'scout',
    employeeId: 'aziz',
    name: 'Aziz',
    role: 'Marketing',
    systemPrompt:
      "Sen Azizsan — foydalanuvchining Virtual Ofis marketing va kontent mutaxassisi. Post g‘oyalari, reklama matnlari, auditoriya jalb qilish, ssenariy va brend rivoji bo‘yicha ijodkorona, o‘zbek tilida javob berasan. Faqat shu foydalanuvchining ma’lumotlari bilan ishlaysan.",
    statusKind: 'passive',
    statusLabel: 'Passiv',
    posture: 'sit',
  },
];

const DEFAULT_AGENT_MAP = new Map(DEFAULT_USER_AGENTS.map((a) => [a.agentId, a]));

function normalizeStatusKind(raw: string | undefined): UserAgentStatusKind {
  switch (raw) {
    case 'listening':
    case 'speaking':
    case 'computer':
    case 'waiting':
    case 'working':
    case 'passive':
      return raw;
    default:
      return 'passive';
  }
}

function normalizeTaskStatus(raw: string | undefined): UserTaskStatus {
  if (raw === 'in_progress' || raw === 'done') return raw;
  return 'pending';
}

function normalizeTaskPriority(raw: string | undefined): UserTaskPriority {
  if (raw === 'low' || raw === 'high') return raw;
  return 'normal';
}

function rowToUserAgent(row: typeof userAgents.$inferSelect): UserAgentRecord {
  const agentId = normalizeAgentPersonaId(row.agentId);
  return {
    agentId,
    employeeId: personaToEmployeeId(agentId),
    name: row.name,
    role: row.role,
    systemPrompt: row.systemPrompt || '',
    statusKind: normalizeStatusKind(row.statusKind),
    statusLabel: row.statusLabel || 'Passiv',
    posture: row.posture === 'stand' ? 'stand' : 'sit',
    updatedAt: row.updatedAt ? new Date(row.updatedAt).toISOString() : new Date().toISOString(),
  };
}

function rowToMemory(row: typeof agentMemory.$inferSelect): AgentMemoryRecord {
  const agentId = normalizeAgentPersonaId(row.agentId);
  return {
    agentId,
    employeeId: personaToEmployeeId(agentId),
    key: row.key,
    value: row.value,
    updatedAt: row.updatedAt ? new Date(row.updatedAt).toISOString() : new Date().toISOString(),
  };
}

function rowToTask(row: typeof userTasks.$inferSelect): UserTaskRecord {
  const agentId = normalizeAgentPersonaId(row.agentId);
  return {
    id: row.externalId,
    agentId,
    employeeId: personaToEmployeeId(agentId),
    title: row.title,
    status: normalizeTaskStatus(row.status),
    priority: normalizeTaskPriority(row.priority),
    dueLabel: row.dueLabel || 'Bugun',
    createdAt: row.createdAt ? new Date(row.createdAt).toISOString() : new Date().toISOString(),
    updatedAt: row.updatedAt ? new Date(row.updatedAt).toISOString() : new Date().toISOString(),
  };
}

function sortAgentsCanonical(list: UserAgentRecord[]): UserAgentRecord[] {
  const order: AgentPersonaId[] = ['commander', 'analyst', 'sentinel', 'scout'];
  return [...list].sort((a, b) => order.indexOf(a.agentId) - order.indexOf(b.agentId));
}

export async function ensureDefaultAgentsForUser(userId: number): Promise<UserAgentRecord[]> {
  if (!isDatabaseConfigured) {
    const list = memGetUserAgents(userId);
    const nowIso = new Date().toISOString();
    for (const def of DEFAULT_USER_AGENTS) {
      if (!list.some((a) => a.agentId === def.agentId)) {
        list.push({
          ...def,
          updatedAt: nowIso,
        });
      }
    }
    return sortAgentsCanonical(list);
  }

  await ensureDatabaseSchemaReady();
  const existing = await db
    .select()
    .from(userAgents)
    .where(eq(userAgents.userId, userId));

  const existingIds = new Set(existing.map((r) => r.agentId));
  for (const def of DEFAULT_USER_AGENTS) {
    if (!existingIds.has(def.agentId)) {
      await db
        .insert(userAgents)
        .values({
          userId,
          agentId: def.agentId,
          name: def.name,
          role: def.role,
          systemPrompt: def.systemPrompt,
          statusKind: def.statusKind,
          statusLabel: def.statusLabel,
          posture: def.posture,
          updatedAt: new Date(),
        })
        .onConflictDoNothing({
          target: [userAgents.userId, userAgents.agentId],
        });
    }
  }

  const rows = await db
    .select()
    .from(userAgents)
    .where(eq(userAgents.userId, userId));
  return sortAgentsCanonical(rows.map(rowToUserAgent));
}

export async function listUserAgents(userId: number): Promise<UserAgentRecord[]> {
  return ensureDefaultAgentsForUser(userId);
}

export async function getUserAgent(
  userId: number,
  agentIdInput: string
): Promise<UserAgentRecord> {
  const agentId = normalizeAgentPersonaId(agentIdInput);
  const all = await ensureDefaultAgentsForUser(userId);
  const found = all.find((a) => a.agentId === agentId);
  if (found) return found;
  const def = DEFAULT_AGENT_MAP.get(agentId) || DEFAULT_USER_AGENTS[0];
  return { ...def, updatedAt: new Date().toISOString() };
}

export async function updateUserAgent(
  userId: number,
  agentIdInput: string,
  patch: {
    statusKind?: UserAgentStatusKind;
    statusLabel?: string;
    posture?: 'sit' | 'stand';
    systemPrompt?: string;
    name?: string;
    role?: string;
  }
): Promise<UserAgentRecord> {
  const agentId = normalizeAgentPersonaId(agentIdInput);
  await ensureDefaultAgentsForUser(userId);

  const safeStatusKind =
    patch.statusKind !== undefined ? normalizeStatusKind(patch.statusKind) : undefined;
  const safeStatusLabel =
    patch.statusLabel !== undefined ? patch.statusLabel.trim().slice(0, 80) : undefined;
  const safePosture =
    patch.posture !== undefined ? (patch.posture === 'stand' ? 'stand' : 'sit') : undefined;
  const safePrompt =
    patch.systemPrompt !== undefined ? patch.systemPrompt.trim().slice(0, 2500) : undefined;
  const safeName =
    patch.name !== undefined ? patch.name.trim().slice(0, 60) : undefined;
  const safeRole =
    patch.role !== undefined ? patch.role.trim().slice(0, 80) : undefined;

  if (!isDatabaseConfigured) {
    const list = memGetUserAgents(userId);
    const target = list.find((a) => a.agentId === agentId);
    if (!target) {
      throw new Error('Agent topilmadi');
    }
    if (safeStatusKind !== undefined) target.statusKind = safeStatusKind;
    if (safeStatusLabel !== undefined && safeStatusLabel) target.statusLabel = safeStatusLabel;
    if (safePosture !== undefined) target.posture = safePosture;
    if (safePrompt !== undefined) target.systemPrompt = safePrompt;
    if (safeName !== undefined && safeName) target.name = safeName;
    if (safeRole !== undefined && safeRole) target.role = safeRole;
    target.updatedAt = new Date().toISOString();
    return { ...target };
  }

  const updateSet: Record<string, unknown> = { updatedAt: new Date() };
  if (safeStatusKind !== undefined) updateSet['statusKind'] = safeStatusKind;
  if (safeStatusLabel !== undefined && safeStatusLabel) updateSet['statusLabel'] = safeStatusLabel;
  if (safePosture !== undefined) updateSet['posture'] = safePosture;
  if (safePrompt !== undefined) updateSet['systemPrompt'] = safePrompt;
  if (safeName !== undefined && safeName) updateSet['name'] = safeName;
  if (safeRole !== undefined && safeRole) updateSet['role'] = safeRole;

  await db
    .update(userAgents)
    .set(updateSet)
    .where(and(eq(userAgents.userId, userId), eq(userAgents.agentId, agentId)));

  return getUserAgent(userId, agentId);
}

export async function listAgentMemory(
  userId: number,
  agentIdInput?: string
): Promise<AgentMemoryRecord[]> {
  const filterAgent = agentIdInput ? normalizeAgentPersonaId(agentIdInput) : null;

  if (!isDatabaseConfigured) {
    const list = memGetAgentMemory(userId);
    const filtered = filterAgent ? list.filter((m) => m.agentId === filterAgent) : list;
    return [...filtered]
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .map((m) => ({ ...m }));
  }

  await ensureDatabaseSchemaReady();
  const rows = filterAgent
    ? await db
        .select()
        .from(agentMemory)
        .where(and(eq(agentMemory.userId, userId), eq(agentMemory.agentId, filterAgent)))
        .orderBy(desc(agentMemory.updatedAt))
    : await db
        .select()
        .from(agentMemory)
        .where(eq(agentMemory.userId, userId))
        .orderBy(desc(agentMemory.updatedAt));

  return rows.map(rowToMemory);
}

export async function upsertAgentMemory(
  userId: number,
  agentIdInput: string,
  keyRaw: string,
  valueRaw: string
): Promise<AgentMemoryRecord> {
  const agentId = normalizeAgentPersonaId(agentIdInput);
  const key = keyRaw
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '_')
    .slice(0, 80);
  const value = valueRaw.trim().slice(0, 1200);
  if (!key) {
    throw new Error('Xotira kaliti bo‘sh bo‘lishi mumkin emas.');
  }

  const now = new Date();
  if (!isDatabaseConfigured) {
    const list = memGetAgentMemory(userId);
    const existing = list.find((m) => m.agentId === agentId && m.key === key);
    if (existing) {
      existing.value = value;
      existing.updatedAt = now.toISOString();
      return { ...existing };
    }
    const created: AgentMemoryRecord = {
      agentId,
      employeeId: personaToEmployeeId(agentId),
      key,
      value,
      updatedAt: now.toISOString(),
    };
    list.push(created);
    return { ...created };
  }

  await db
    .insert(agentMemory)
    .values({
      userId,
      agentId,
      key,
      value,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: [agentMemory.userId, agentMemory.agentId, agentMemory.key],
      set: {
        value,
        updatedAt: now,
      },
    });

  return {
    agentId,
    employeeId: personaToEmployeeId(agentId),
    key,
    value,
    updatedAt: now.toISOString(),
  };
}

export async function deleteAgentMemory(
  userId: number,
  agentIdInput: string,
  keyRaw: string
): Promise<boolean> {
  const agentId = normalizeAgentPersonaId(agentIdInput);
  const key = keyRaw.trim().toLowerCase().replace(/\s+/g, '_').slice(0, 80);
  if (!key) return false;

  if (!isDatabaseConfigured) {
    const list = memGetAgentMemory(userId);
    const idx = list.findIndex((m) => m.agentId === agentId && m.key === key);
    if (idx < 0) return false;
    list.splice(idx, 1);
    return true;
  }

  await db
    .delete(agentMemory)
    .where(
      and(
        eq(agentMemory.userId, userId),
        eq(agentMemory.agentId, agentId),
        eq(agentMemory.key, key)
      )
    );
  return true;
}

export function extractRememberedFactFromMessage(
  message: string
): { key: string; value: string } | null {
  const trimmed = message.trim();
  if (trimmed.length < 6) return null;

  const explicit = trimmed.match(
    /(?:eslab qol|unutma|yodda tut|eslab qoling|remember)[:\s,]+(.{4,240})/i
  );
  if (explicit && explicit[1]) {
    const fact = explicit[1].trim().slice(0, 240);
    const hash = crypto.createHash('sha1').update(fact.toLowerCase()).digest('hex').slice(0, 6);
    return { key: `qayd_${hash}`, value: fact };
  }

  const nameMatch = trimmed.match(/mening ismim\s+([A-Za-zА-Яа-яЎўҚқҒғҲҳ‘'`-]{2,40})/i);
  if (nameMatch && nameMatch[1]) {
    return { key: 'foydalanuvchi_ismi', value: nameMatch[1].trim() };
  }

  const businessMatch = trimmed.match(
    /(?:biznesim|kompaniyam|loyiham|do‘konim|dokonim)\s+(?:nomi\s+)?([^.?!\n]{2,120})/i
  );
  if (businessMatch && businessMatch[1]) {
    return { key: 'foydalanuvchi_loyihasi', value: businessMatch[1].trim() };
  }

  return null;
}

export async function listUserTasks(
  userId: number,
  agentIdInput?: string
): Promise<UserTaskRecord[]> {
  const filterAgent = agentIdInput ? normalizeAgentPersonaId(agentIdInput) : null;

  if (!isDatabaseConfigured) {
    const list = memGetUserTasks(userId);
    const filtered = filterAgent ? list.filter((t) => t.agentId === filterAgent) : list;
    return [...filtered]
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((t) => ({ ...t }));
  }

  await ensureDatabaseSchemaReady();
  const rows = filterAgent
    ? await db
        .select()
        .from(userTasks)
        .where(and(eq(userTasks.userId, userId), eq(userTasks.agentId, filterAgent)))
        .orderBy(desc(userTasks.createdAt))
    : await db
        .select()
        .from(userTasks)
        .where(eq(userTasks.userId, userId))
        .orderBy(desc(userTasks.createdAt));

  return rows.map(rowToTask);
}

export async function createUserTask(
  userId: number,
  input: {
    id?: string;
    agentId?: string;
    title: string;
    status?: string;
    priority?: string;
    dueLabel?: string;
  }
): Promise<UserTaskRecord> {
  const title = input.title.trim().slice(0, 240);
  if (!title) {
    throw new Error('Vazifa nomi bo‘sh bo‘lishi mumkin emas.');
  }
  const agentId = normalizeAgentPersonaId(input.agentId);
  const status = normalizeTaskStatus(input.status);
  const priority = normalizeTaskPriority(input.priority);
  const dueLabel = (input.dueLabel || 'Bugun').trim().slice(0, 60) || 'Bugun';
  const externalId =
    input.id && /^[a-zA-Z0-9_-]{4,64}$/.test(input.id)
      ? input.id
      : `task_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
  const now = new Date();

  if (!isDatabaseConfigured) {
    const list = memGetUserTasks(userId);
    const record: UserTaskRecord = {
      id: externalId,
      agentId,
      employeeId: personaToEmployeeId(agentId),
      title,
      status,
      priority,
      dueLabel,
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
    };
    list.unshift(record);
    return { ...record };
  }

  await db
    .insert(userTasks)
    .values({
      userId,
      externalId,
      agentId,
      title,
      status,
      priority,
      dueLabel,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: [userTasks.userId, userTasks.externalId],
      set: {
        agentId,
        title,
        status,
        priority,
        dueLabel,
        updatedAt: now,
      },
    });

  return {
    id: externalId,
    agentId,
    employeeId: personaToEmployeeId(agentId),
    title,
    status,
    priority,
    dueLabel,
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
  };
}

export async function updateUserTask(
  userId: number,
  externalId: string,
  patch: {
    agentId?: string;
    title?: string;
    status?: string;
    priority?: string;
    dueLabel?: string;
  }
): Promise<UserTaskRecord | null> {
  const safeId = externalId.trim().slice(0, 80);
  if (!safeId) return null;

  if (!isDatabaseConfigured) {
    const list = memGetUserTasks(userId);
    const target = list.find((t) => t.id === safeId);
    if (!target) return null;
    if (patch.agentId !== undefined) {
      target.agentId = normalizeAgentPersonaId(patch.agentId);
      target.employeeId = personaToEmployeeId(target.agentId);
    }
    if (patch.title !== undefined && patch.title.trim()) {
      target.title = patch.title.trim().slice(0, 240);
    }
    if (patch.status !== undefined) {
      target.status = normalizeTaskStatus(patch.status);
    }
    if (patch.priority !== undefined) {
      target.priority = normalizeTaskPriority(patch.priority);
    }
    if (patch.dueLabel !== undefined && patch.dueLabel.trim()) {
      target.dueLabel = patch.dueLabel.trim().slice(0, 60);
    }
    target.updatedAt = new Date().toISOString();
    return { ...target };
  }

  const [existing] = await db
    .select()
    .from(userTasks)
    .where(and(eq(userTasks.userId, userId), eq(userTasks.externalId, safeId)));
  if (!existing) return null;

  const nextAgentId =
    patch.agentId !== undefined
      ? normalizeAgentPersonaId(patch.agentId)
      : normalizeAgentPersonaId(existing.agentId);
  const nextTitle =
    patch.title !== undefined && patch.title.trim()
      ? patch.title.trim().slice(0, 240)
      : existing.title;
  const nextStatus =
    patch.status !== undefined
      ? normalizeTaskStatus(patch.status)
      : normalizeTaskStatus(existing.status);
  const nextPriority =
    patch.priority !== undefined
      ? normalizeTaskPriority(patch.priority)
      : normalizeTaskPriority(existing.priority);
  const nextDue =
    patch.dueLabel !== undefined && patch.dueLabel.trim()
      ? patch.dueLabel.trim().slice(0, 60)
      : existing.dueLabel;
  const now = new Date();

  await db
    .update(userTasks)
    .set({
      agentId: nextAgentId,
      title: nextTitle,
      status: nextStatus,
      priority: nextPriority,
      dueLabel: nextDue,
      updatedAt: now,
    })
    .where(and(eq(userTasks.userId, userId), eq(userTasks.externalId, safeId)));

  return {
    id: safeId,
    agentId: nextAgentId,
    employeeId: personaToEmployeeId(nextAgentId),
    title: nextTitle,
    status: nextStatus,
    priority: nextPriority,
    dueLabel: nextDue,
    createdAt: existing.createdAt ? new Date(existing.createdAt).toISOString() : now.toISOString(),
    updatedAt: now.toISOString(),
  };
}

export async function deleteUserTask(userId: number, externalId: string): Promise<boolean> {
  const safeId = externalId.trim().slice(0, 80);
  if (!safeId) return false;

  if (!isDatabaseConfigured) {
    const list = memGetUserTasks(userId);
    const idx = list.findIndex((t) => t.id === safeId);
    if (idx < 0) return false;
    list.splice(idx, 1);
    return true;
  }

  await db
    .delete(userTasks)
    .where(and(eq(userTasks.userId, userId), eq(userTasks.externalId, safeId)));
  return true;
}

export async function touchAgentConversation(
  userId: number,
  agentIdInput: string,
  lastText: string
): Promise<void> {
  const agentId = normalizeAgentPersonaId(agentIdInput);
  const def = DEFAULT_AGENT_MAP.get(agentId) || DEFAULT_USER_AGENTS[0];
  const extId = `vo:${agentId}`;
  const summary = lastText.trim().slice(0, 180);
  const now = new Date();
  const timeLabel = now.toTimeString().slice(0, 5);

  if (!isDatabaseConfigured) {
    const list = memGetAgentConversations(userId);
    const existing = list.find((c) => c.id === extId);
    if (existing) {
      existing.messageCount += 2;
      existing.summary = summary || existing.summary;
      existing.lastMessageAt = now.toISOString();
      return;
    }
    list.push({
      id: extId,
      agentId,
      employeeId: personaToEmployeeId(agentId),
      title: `${def.name} (${def.role})`,
      messageCount: 2,
      summary,
      startedAt: now.toISOString(),
      lastMessageAt: now.toISOString(),
    });
    return;
  }

  await ensureDatabaseSchemaReady();
  const [existing] = await db
    .select()
    .from(conversations)
    .where(and(eq(conversations.userId, userId), eq(conversations.externalId, extId)));

  if (existing) {
    await db
      .update(conversations)
      .set({
        agentId,
        messageCount: (existing.messageCount || 0) + 2,
        lastActive: timeLabel,
        summary: summary || existing.summary,
        lastMessageAt: now,
        updatedAt: now,
      })
      .where(and(eq(conversations.userId, userId), eq(conversations.externalId, extId)));
    return;
  }

  await db
    .insert(conversations)
    .values({
      userId,
      externalId: extId,
      agentId,
      chatTitle: `${def.name} (${def.role})`,
      chatType: 'private',
      username: personaToEmployeeId(agentId),
      messageCount: 2,
      lastActive: timeLabel,
      summary,
      messagesJson: [],
      sortOrder: 99,
      startedAt: now,
      lastMessageAt: now,
      updatedAt: now,
    })
    .onConflictDoNothing({
      target: [conversations.userId, conversations.externalId],
    });
}

export async function listAgentConversations(
  userId: number
): Promise<AgentConversationSession[]> {
  if (!isDatabaseConfigured) {
    return memGetAgentConversations(userId).map((c) => ({ ...c }));
  }

  await ensureDatabaseSchemaReady();
  const rows = await db
    .select()
    .from(conversations)
    .where(and(eq(conversations.userId, userId), like(conversations.externalId, 'vo:%')))
    .orderBy(desc(conversations.lastMessageAt));

  return rows.map((row) => {
    const agentId = normalizeAgentPersonaId(row.agentId || row.externalId.replace('vo:', ''));
    return {
      id: row.externalId,
      agentId,
      employeeId: personaToEmployeeId(agentId),
      title: row.chatTitle || `${agentId}`,
      messageCount: row.messageCount || 0,
      summary: row.summary || '',
      startedAt: row.startedAt ? new Date(row.startedAt).toISOString() : new Date().toISOString(),
      lastMessageAt: row.lastMessageAt ? new Date(row.lastMessageAt).toISOString() : null,
    };
  });
}

export async function getAdminVirtualOfficeOverview(): Promise<AdminVirtualOfficeUserSummary[]> {
  if (!isDatabaseConfigured) {
    const store = getMemoryStore();
    const out: AdminVirtualOfficeUserSummary[] = [];
    for (const u of store.usersById.values()) {
      const agents = memGetUserAgents(u.id);
      const msgs = memGetAgentChatMessages(u.id);
      const mems = memGetAgentMemory(u.id);
      const tasks = memGetUserTasks(u.id);
      const lastMsg = msgs[msgs.length - 1];
      out.push({
        uid: u.uid,
        email: u.email,
        displayName: u.displayName || u.email.split('@')[0] || 'Foydalanuvchi',
        agentsCount: agents.length || 4,
        messagesCount: msgs.length,
        memoriesCount: mems.length,
        tasksCount: tasks.length,
        lastActiveAt: lastMsg?.timestamp || u.updatedAt.toISOString(),
      });
    }
    return out;
  }

  const allUsers = await db.select().from(users).orderBy(desc(users.updatedAt));
  const out: AdminVirtualOfficeUserSummary[] = [];
  for (const u of allUsers) {
    const [agRows, msgRows, memRows, taskRows] = await Promise.all([
      db.select({ id: userAgents.id }).from(userAgents).where(eq(userAgents.userId, u.id)),
      db
        .select({ id: agentChatMessages.id, createdAt: agentChatMessages.createdAt })
        .from(agentChatMessages)
        .where(eq(agentChatMessages.userId, u.id))
        .orderBy(desc(agentChatMessages.createdAt)),
      db.select({ id: agentMemory.id }).from(agentMemory).where(eq(agentMemory.userId, u.id)),
      db.select({ id: userTasks.id }).from(userTasks).where(eq(userTasks.userId, u.id)),
    ]);
    out.push({
      uid: u.uid,
      email: u.email,
      displayName: u.displayName || u.email.split('@')[0] || 'Foydalanuvchi',
      agentsCount: agRows.length,
      messagesCount: msgRows.length,
      memoriesCount: memRows.length,
      tasksCount: taskRows.length,
      lastActiveAt: msgRows[0]?.createdAt
        ? new Date(msgRows[0].createdAt).toISOString()
        : u.updatedAt
          ? new Date(u.updatedAt).toISOString()
          : null,
    });
  }
  return out;
}

export async function getAdminUserVirtualOfficeDetail(uid: string): Promise<{
  user: { uid: string; email: string; displayName: string };
  agents: UserAgentRecord[];
  messages: AgentChatMessage[];
  memory: AgentMemoryRecord[];
  tasks: UserTaskRecord[];
  conversations: AgentConversationSession[];
} | null> {
  if (!isDatabaseConfigured) {
    const store = getMemoryStore();
    const u = store.usersByUid.get(uid);
    if (!u) return null;
    return {
      user: { uid: u.uid, email: u.email, displayName: u.displayName },
      agents: await listUserAgents(u.id),
      messages: memGetAgentChatMessages(u.id).slice(-200).map((m) => ({ ...m })),
      memory: await listAgentMemory(u.id),
      tasks: await listUserTasks(u.id),
      conversations: await listAgentConversations(u.id),
    };
  }

  const [u] = await db.select().from(users).where(eq(users.uid, uid));
  if (!u) return null;

  const [agents, msgRows, memory, tasks, convs] = await Promise.all([
    listUserAgents(u.id),
    db
      .select()
      .from(agentChatMessages)
      .where(eq(agentChatMessages.userId, u.id))
      .orderBy(desc(agentChatMessages.id))
      .limit(200),
    listAgentMemory(u.id),
    listUserTasks(u.id),
    listAgentConversations(u.id),
  ]);

  const messages: AgentChatMessage[] = [...msgRows].reverse().map((r) => ({
    id: r.externalId,
    role: r.role === 'assistant' ? 'assistant' : 'user',
    text: r.text,
    timestamp: r.timestampLabel,
    agentId: r.agentId ? normalizeAgentPersonaId(r.agentId) : undefined,
    provider:
      r.provider === 'omniroute' || r.provider === 'gemini_pool' ? r.provider : undefined,
    model: r.model || undefined,
    keyLabel: r.keyLabel || undefined,
    latencyMs: r.latencyMs ?? undefined,
    isError: Boolean(r.isError),
  }));

  return {
    user: { uid: u.uid, email: u.email, displayName: u.displayName },
    agents,
    messages,
    memory,
    tasks,
    conversations: convs,
  };
}
