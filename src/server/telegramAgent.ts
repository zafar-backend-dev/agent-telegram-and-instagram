import crypto from 'crypto';
import { Api, TelegramClient, sessions, password as telegramPassword } from 'telegram';
import { NewMessage, type NewMessageEvent } from 'telegram/events/index.js';
import {
  appendAgentLog,
  appendArchiveMessage,
  appendReactionMemory,
  getConversationHistory,
  getDecryptedSecretsForUser,
  getRuntimeRulesForUser,
  incrementAgentStat,
  listConnectedUsersForAutostart,
  mergeSyncedTelegramGroups,
  saveTelegramEmojisForUser,
  updateAgentSecretsForUser,
} from '../db/agentSecrets.ts';
import { generateAiReplyWithFailover, type AiMediaPart } from './aiRouter.ts';
import { maskPhoneNumber } from './crypto.ts';
import type { AISettings, MentionRule, TelegramGroup } from '../types.ts';

interface PendingLogin {
  authSessionId: string;
  userId: number;
  uid: string;
  phone: string;
  phoneMasked: string;
  phoneCodeHash: string;
  apiId: number;
  apiHash: string;
  client: TelegramClient;
  createdAt: number;
}

interface RecentGroupMessage {
  msgId: number;
  senderName: string;
  isSelf: boolean;
  text: string;
  mediaTag?: string;
  timestamp: number;
}

interface ActiveBot {
  userId: number;
  uid: string;
  client: TelegramClient;
  selfId: string;
  selfUsername: string;
  selfFirstName: string;
  chatCooldowns: Map<string, number>;
  chatRateWindows: Map<string, number[]>;
  groupBuffers: Map<string, RecentGroupMessage[]>;
  groupTitleCache: Map<string, string>;
  ownRecentReactions: Map<string, number>;
}

interface ExtractedMediaInfo {
  mediaTag: string;
  matchText: string;
  promptHint: string;
  aiPart?: AiMediaPart;
}

const pendingLogins = new Map<string, PendingLogin>();
const activeBots = new Map<number, ActiveBot>();

function pushGroupBuffer(bot: ActiveBot, chatId: string, entry: RecentGroupMessage): void {
  if (!chatId) return;
  const arr = bot.groupBuffers.get(chatId) ?? [];
  arr.push(entry);
  if (arr.length > 10) arr.splice(0, arr.length - 10);
  bot.groupBuffers.set(chatId, arr);
}

function peerToChatId(peer: Api.TypePeer | undefined): string {
  if (!peer) return '';
  if (peer instanceof Api.PeerUser) return String(peer.userId);
  if (peer instanceof Api.PeerChat) return `-${String(peer.chatId)}`;
  if (peer instanceof Api.PeerChannel) return `-100${String(peer.channelId)}`;
  return '';
}

function getPeerTitle(entity: unknown, fallback: string): string {
  if (!entity || typeof entity !== 'object') return fallback;
  const e = entity as { title?: string; firstName?: string; lastName?: string; username?: string };
  if (e.title) return String(e.title);
  const full = `${e.firstName || ''} ${e.lastName || ''}`.trim();
  if (full) return full;
  if (e.username) return `@${e.username}`;
  return fallback;
}

function isTelegramBotEntity(entity: unknown): boolean {
  if (!entity || typeof entity !== 'object') return false;
  return 'bot' in entity && Boolean((entity as { bot?: boolean }).bot);
}

async function safeDownloadBuffer(
  client: TelegramClient,
  msg: Api.Message,
  maxBytes: number,
  onSkipReason?: (reason: string) => void
): Promise<Buffer | null> {
  try {
    const raw = await client.downloadMedia(msg, {});
    if (!raw || typeof raw === 'string') {
      onSkipReason?.('Media yuklab olinmadi');
      return null;
    }
    const buf = Buffer.isBuffer(raw) ? raw : Buffer.from(raw);
    if (buf.length === 0) {
      onSkipReason?.('Media bo‘sh qaytdi');
      return null;
    }
    if (buf.length > maxBytes) {
      onSkipReason?.(
        `Media hajmi juda katta (${(buf.length / (1024 * 1024)).toFixed(1)} MB > ${(maxBytes / (1024 * 1024)).toFixed(0)} MB)`
      );
      return null;
    }
    return buf;
  } catch (err) {
    onSkipReason?.(formatTelegramError(err));
    return null;
  }
}

async function extractMessageMedia(bot: ActiveBot, msg: Api.Message): Promise<ExtractedMediaInfo | null> {
  const media = msg.media;
  if (!media) return null;

  // 1. Photo
  if (media instanceof Api.MessageMediaPhoto) {
    const buf = await safeDownloadBuffer(bot.client, msg, 6 * 1024 * 1024);
    return {
      mediaTag: 'Rasm',
      matchText: 'rasm photo image',
      promptHint: 'Foydalanuvchi rasm yubordi. Rasmni ko‘rib, mazmunini tushunib, tabiiy javob ber.',
      aiPart: buf
        ? { type: 'image', mimeType: 'image/jpeg', dataBase64: buf.toString('base64'), label: 'Rasm' }
        : undefined,
    };
  }

  // 2. Document (sticker, voice, audio, GIF, video note, video)
  if (media instanceof Api.MessageMediaDocument && media.document instanceof Api.Document) {
    const doc = media.document;
    const mime = (doc.mimeType || '').toLowerCase();
    const attrs = Array.isArray(doc.attributes) ? doc.attributes : [];

    const stickerAttr = attrs.find((a): a is Api.DocumentAttributeSticker => a instanceof Api.DocumentAttributeSticker);
    const audioAttr = attrs.find((a): a is Api.DocumentAttributeAudio => a instanceof Api.DocumentAttributeAudio);
    const videoAttr = attrs.find((a): a is Api.DocumentAttributeVideo => a instanceof Api.DocumentAttributeVideo);
    const isAnimated =
      attrs.some((a) => a instanceof Api.DocumentAttributeAnimated) || mime === 'image/gif';

    // Sticker (static webp, video webm, animated tgs)
    if (stickerAttr) {
      const alt = (stickerAttr.alt || '').trim();
      const label = alt ? `Stiker ${alt}` : 'Stiker';
      let aiPart: AiMediaPart | undefined;

      if (mime === 'image/webp' || mime === 'image/png') {
        const buf = await safeDownloadBuffer(bot.client, msg, 4 * 1024 * 1024);
        if (buf) {
          aiPart = { type: 'image', mimeType: mime, dataBase64: buf.toString('base64'), label };
        }
      } else if (mime === 'video/webm' || mime === 'video/mp4') {
        const buf = await safeDownloadBuffer(bot.client, msg, 4 * 1024 * 1024);
        if (buf) {
          aiPart = { type: 'video', mimeType: mime, dataBase64: buf.toString('base64'), label };
        }
      }

      return {
        mediaTag: label,
        matchText: `stiker sticker ${alt}`.trim(),
        promptHint: alt
          ? `Foydalanuvchi stiker yubordi (emoji ma’nosi: ${alt}). Kayfiyat va mazmuniga mos, qisqa va tabiiy javob ber.`
          : 'Foydalanuvchi stiker yubordi. Stikerga mos, qisqa va tabiiy javob ber.',
        aiPart,
      };
    }

    // Voice message / audio
    if (audioAttr) {
      const isVoice = Boolean(audioAttr.voice);
      const duration = Number(audioAttr.duration || 0);
      const label = isVoice
        ? `Ovozli xabar${duration > 0 ? ` (${Math.round(duration)}s)` : ''}`
        : `Audio${duration > 0 ? ` (${Math.round(duration)}s)` : ''}`;
      const buf = await safeDownloadBuffer(bot.client, msg, 10 * 1024 * 1024);
      const safeAudioMime =
        mime.startsWith('audio/') && mime !== 'audio/opus' ? mime : 'audio/ogg';
      return {
        mediaTag: label,
        matchText: isVoice ? 'ovozli xabar voice audio' : 'audio musiqa',
        promptHint:
          'Foydalanuvchi ovozli xabar yubordi. Audio ichidagi nutqni diqqat bilan tinglab, tushunib, o‘sha tilda to‘liq va tabiiy javob ber.',
        aiPart: buf
          ? { type: 'audio', mimeType: safeAudioMime, dataBase64: buf.toString('base64'), label }
          : undefined,
      };
    }

    // GIF / Animation
    if (isAnimated) {
      const buf = await safeDownloadBuffer(bot.client, msg, 8 * 1024 * 1024);
      const aiPart: AiMediaPart | undefined = buf
        ? mime === 'image/gif'
          ? { type: 'image', mimeType: 'image/gif', dataBase64: buf.toString('base64'), label: 'GIF' }
          : { type: 'video', mimeType: mime.startsWith('video/') ? mime : 'video/mp4', dataBase64: buf.toString('base64'), label: 'GIF' }
        : undefined;
      return {
        mediaTag: 'GIF',
        matchText: 'gif animatsiya animation',
        promptHint: 'Foydalanuvchi GIF animatsiya yubordi. Undagi holat/hazil/kayfiyatni ko‘rib, mos va tabiiy javob ber.',
        aiPart,
      };
    }

    // Video note (round circle) — full analysis up to 16 MB
    if ((videoAttr && videoAttr.roundMessage) || Boolean((msg as { videoNote?: unknown }).videoNote)) {
      const duration = Number(videoAttr?.duration || 0);
      const label = `Video xabar${duration > 0 ? ` (${Math.round(duration)}s)` : ''}`;
      let skipReason = '';
      const buf = await safeDownloadBuffer(bot.client, msg, 16 * 1024 * 1024, (r) => {
        skipReason = r;
      });
      if (!buf && skipReason) {
        await appendAgentLog(
          bot.userId,
          'WARNING',
          'telegram',
          `${label} yuklab olinmadi: ${skipReason}`
        ).catch(() => {});
      }
      return {
        mediaTag: label,
        matchText: 'video xabar videonote yumaloq video',
        promptHint:
          'Foydalanuvchi yumaloq video xabar (VideoNote) yubordi. Videoni boshidan oxirigacha diqqat bilan ko‘r va ovozini tingla: nima ko‘rsatilayotgani, nima deyilgani, kayfiyat va savolni to‘liq tushunib, o‘sha tilda aniq va tabiiy javob ber.',
        aiPart: buf
          ? { type: 'video', mimeType: 'video/mp4', dataBase64: buf.toString('base64'), label }
          : undefined,
      };
    }

    // Regular short video
    if (videoAttr && Number(doc.size || 0) <= 16 * 1024 * 1024) {
      let skipReason = '';
      const buf = await safeDownloadBuffer(bot.client, msg, 16 * 1024 * 1024, (r) => {
        skipReason = r;
      });
      if (!buf && skipReason) {
        await appendAgentLog(
          bot.userId,
          'WARNING',
          'telegram',
          `Video yuklab olinmadi: ${skipReason}`
        ).catch(() => {});
      }
      return {
        mediaTag: 'Video',
        matchText: 'video',
        promptHint: 'Foydalanuvchi video yubordi. Videoni to‘liq ko‘rib va tinglab, mazmuniga mos aniq javob ber.',
        aiPart: buf
          ? { type: 'video', mimeType: mime.startsWith('video/') ? mime : 'video/mp4', dataBase64: buf.toString('base64'), label: 'Video' }
          : undefined,
      };
    }
  }

  return null;
}

function cleanupExpiredPendingLogins(): void {
  const cutoff = Date.now() - 10 * 60 * 1000;
  for (const [id, item] of pendingLogins.entries()) {
    if (item.createdAt < cutoff) {
      pendingLogins.delete(id);
      void item.client.disconnect().catch(() => {});
    }
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function formatTelegramError(err: unknown): string {
  const raw = String((err as { errorMessage?: string; message?: string })?.errorMessage || (err as Error)?.message || err || '');
  const upper = raw.toUpperCase();
  if (upper.includes('PHONE_NUMBER_INVALID')) return 'Telefon raqami noto‘g‘ri formatda. Misol: +998 90 123 45 67';
  if (upper.includes('PHONE_NUMBER_BANNED')) return 'Bu telefon raqami Telegram tomonidan bloklangan.';
  if (upper.includes('PHONE_CODE_INVALID')) return 'Tasdiqlash kodi noto‘g‘ri. Qayta tekshirib kiriting.';
  if (upper.includes('PHONE_CODE_EXPIRED')) return 'Tasdiqlash kodi muddati tugagan. Qaytadan kod yuboring.';
  if (upper.includes('PHONE_CODE_EMPTY')) return 'Tasdiqlash kodini kiriting.';
  if (upper.includes('PASSWORD_HASH_INVALID')) return 'Ikki bosqichli (2FA) parol noto‘g‘ri.';
  if (upper.includes('API_ID_INVALID') || upper.includes('API_HASH_INVALID')) {
    return 'Telegram serveri sozlamalari noto‘g‘ri. Administratorga murojaat qiling.';
  }
  if (upper.includes('FLOOD_WAIT')) {
    const match = upper.match(/FLOOD_WAIT_(\d+)/);
    return `Juda ko‘p urinish. ${match ? `${match[1]} soniya` : 'Biroz'} kutib qayta urining.`;
  }
  if (upper.includes('AUTH_KEY_UNREGISTERED') || upper.includes('SESSION_REVOKED')) {
    return 'Telegram sessiyasi bekor qilingan. Qaytadan ulaning.';
  }
  if (
    upper.includes('TIMEOUT') ||
    upper.includes('ECONNREFUSED') ||
    upper.includes('ENOTFOUND') ||
    upper.includes('NETWORK') ||
    upper.includes('DISCONNECTED') ||
    upper.includes('CONNECTION')
  ) {
    return 'Telegram serveriga ulanib bo‘lmadi. Keyinroq qayta urinib ko‘ring.';
  }
  return 'Telegram serveriga ulanib bo‘lmadi. Qayta urinib ko‘ring.';
}

function getTashkentMinutesNow(): number {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Tashkent',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(new Date());
  const hh = Number(parts.find((p) => p.type === 'hour')?.value ?? '0') % 24;
  const mm = Number(parts.find((p) => p.type === 'minute')?.value ?? '0');
  return hh * 60 + mm;
}

function isQuietHoursActive(enabled: boolean, startHHMM: string, endHHMM: string): boolean {
  if (!enabled) return false;
  const parse = (val: string) => {
    const m = /^(\d{1,2}):(\d{2})$/.exec(val.trim());
    if (!m) return null;
    return Number(m[1]) * 60 + Number(m[2]);
  };
  const s = parse(startHHMM);
  const e = parse(endHHMM);
  if (s === null || e === null) return false;
  const cur = getTashkentMinutesNow();
  if (s <= e) return cur >= s && cur <= e;
  return cur >= s || cur <= e;
}

function safeMatchRule(text: string, trigger: string, mode: string): boolean {
  const t = text.toLowerCase();
  const needle = trigger.trim().toLowerCase();
  if (!needle) return false;
  if (mode === 'exact') return t.trim() === needle;
  if (mode === 'regex') {
    if (trigger.length > 80) return false;
    // Block nested quantifiers to guard against slow regex backtracking
    if (/(\+|\*|\{[^}]+\})\s*(\+|\*|\{)/.test(trigger) || /\([^)]*(\+|\*)[^)]*\)\s*(\+|\*)/.test(trigger)) {
      return false;
    }
    try {
      return new RegExp(trigger, 'i').test(text);
    } catch {
      return false;
    }
  }
  return t.includes(needle);
}

function createSilentClient(sessionStr: string, apiId: number, apiHash: string): TelegramClient {
  const session = new sessions.StringSession(sessionStr);
  const client = new TelegramClient(session, apiId, apiHash, {
    connectionRetries: 3,
    useWSS: false,
  });
  client.setLogLevel('none' as Parameters<TelegramClient['setLogLevel']>[0]);
  return client;
}

async function finalizeAuthenticatedClient(
  userId: number,
  uid: string,
  client: TelegramClient,
  apiId: number,
  apiHash: string,
  phoneFallback = ''
) {
  const me = await client.getMe();
  const sessionString = client.session.save() as unknown as string;
  const firstName = me && 'firstName' in me && typeof me.firstName === 'string' ? me.firstName : '';
  const lastName = me && 'lastName' in me && typeof me.lastName === 'string' ? me.lastName : '';
  const username =
    me && 'username' in me && typeof me.username === 'string' && me.username
      ? `@${me.username}`
      : '';
  const rawPhone =
    me && 'phone' in me && typeof me.phone === 'string' && me.phone
      ? `+${me.phone.replace(/^\+/, '')}`
      : phoneFallback;
  const phoneMasked = rawPhone ? maskPhoneNumber(rawPhone) : '';
  const fullName = `${firstName} ${lastName}`.trim() || username || 'Telegram';

  await updateAgentSecretsForUser(userId, {
    telegramApiId: String(apiId),
    telegramApiHash: apiHash,
    telegramSession: sessionString,
    telegramPhoneMasked: phoneMasked,
    telegramAccountName: fullName,
    telegramUsername: username,
    telegramConnected: true,
  });

  await appendAgentLog(
    userId,
    'SUCCESS',
    'telegram',
    `Telegram hisob ulandi: ${fullName}${username ? ` (${username})` : ''}.`
  ).catch(() => {});

  // Replace any previous active client cleanly
  await stopUserbot(userId);
  await attachLiveHandler(userId, uid, client, me);

  return { fullName, firstName, lastName, username, phoneMasked };
}

async function handleTelegramReactionUpdate(
  bot: ActiveBot,
  update: Api.UpdateMessageReactions
): Promise<void> {
  const chatId = peerToChatId(update.peer);
  if (!chatId || !update.reactions) return;

  const recent = Array.isArray(update.reactions.recentReactions)
    ? update.reactions.recentReactions
    : [];
  const results = Array.isArray(update.reactions.results)
    ? update.reactions.results
    : [];

  let emoji = '';
  let reactorName = 'Foydalanuvchi';
  if (recent.length > 0) {
    const last = recent[recent.length - 1];
    if (last.reaction instanceof Api.ReactionEmoji) {
      emoji = last.reaction.emoticon || '';
    }
    const peerUid = peerToChatId(last.peerId);
    // Skip reactions placed by ourselves
    if (peerUid && peerUid === bot.selfId) return;
    if (peerUid) {
      const entity = await bot.client.getEntity(last.peerId).catch(() => null);
      // Completely ignore reactions from Telegram bots
      if (isTelegramBotEntity(entity)) return;
      const cached = bot.groupTitleCache.get(`u:${peerUid}`);
      reactorName = cached || getPeerTitle(entity, 'Telegram foydalanuvchi');
      bot.groupTitleCache.set(`u:${peerUid}`, reactorName);
    }
  } else if (results.length > 0) {
    const first = results[0];
    if (first.reaction instanceof Api.ReactionEmoji) {
      emoji = first.reaction.emoticon || '';
    }
  }

  if (!emoji) return;
  const dedupeKey = `${chatId}:${update.msgId}:${emoji}`;
  const prevAt = bot.ownRecentReactions.get(dedupeKey) ?? 0;
  if (Date.now() - prevAt < 10_000) return;
  bot.ownRecentReactions.set(dedupeKey, Date.now());
  if (bot.ownRecentReactions.size > 300) {
    const cutoff = Date.now() - 60_000;
    for (const [k, ts] of bot.ownRecentReactions.entries()) {
      if (ts < cutoff) bot.ownRecentReactions.delete(k);
    }
  }

  const chatEntity = await bot.client.getEntity(update.peer).catch(() => null);
  // Completely ignore bot chats
  if (isTelegramBotEntity(chatEntity)) return;
  let chatTitle = bot.groupTitleCache.get(chatId) || '';
  if (!chatTitle) {
    chatTitle = getPeerTitle(chatEntity, `Chat ${chatId}`);
    bot.groupTitleCache.set(chatId, chatTitle);
  }

  await Promise.all([
    appendReactionMemory(
      bot.userId,
      chatTitle,
      reactorName,
      `Telegram xabar #${update.msgId}`,
      emoji,
      0,
      'Telegramdan kelgan reaksiya'
    ),
    incrementAgentStat(bot.userId, 'reaction'),
    appendAgentLog(
      bot.userId,
      'INFO',
      'reactions',
      `Telegram reaksiya keldi: ${emoji} — ${reactorName} (${chatTitle}, xabar #${update.msgId}).`
    ),
  ]).catch(() => {});
}

async function attachLiveHandler(
  userId: number,
  uid: string,
  client: TelegramClient,
  meObj?: Awaited<ReturnType<TelegramClient['getMe']>>
): Promise<void> {
  const me = meObj ?? (await client.getMe());
  const selfId = me && 'id' in me ? String(me.id) : '';
  const selfUsername =
    me && 'username' in me && typeof me.username === 'string'
      ? me.username.toLowerCase()
      : '';
  const selfFirstName =
    me && 'firstName' in me && typeof me.firstName === 'string'
      ? me.firstName.trim().toLowerCase()
      : '';

  const bot: ActiveBot = {
    userId,
    uid,
    client,
    selfId,
    selfUsername,
    selfFirstName,
    chatCooldowns: new Map(),
    chatRateWindows: new Map(),
    groupBuffers: new Map(),
    groupTitleCache: new Map(),
    ownRecentReactions: new Map(),
  };
  activeBots.set(userId, bot);

  // Track user's own manual outgoing messages (ignore bot chats) so full history & follow-ups stay accurate
  client.addEventHandler(async (event: NewMessageEvent) => {
    try {
      const msg = event.message;
      if (!msg || !msg.out) return;
      const chat = await msg.getChat().catch(() => null);
      if (isTelegramBotEntity(chat)) return;

      const chatId = peerToChatId(msg.peerId) || (msg.chatId ? String(msg.chatId) : '');
      if (!chatId) return;
      const text = (msg.message || '').trim();
      if (!text) return;

      const isBroadcast = Boolean(
        event.isChannel && !event.isGroup && chat && 'broadcast' in chat && chat.broadcast
      );
      const isGroup = Boolean(
        !isBroadcast &&
          (event.isGroup ||
            msg.peerId instanceof Api.PeerChat ||
            (chat && 'megagroup' in chat && chat.megagroup))
      );
      const chatType: 'private' | 'group' | 'channel' = isBroadcast
        ? 'channel'
        : isGroup
        ? 'group'
        : 'private';
      const chatTitle = getPeerTitle(chat, 'Shaxsiy chat');
      const chatUsername =
        chat && 'username' in chat && typeof chat.username === 'string' && chat.username
          ? `@${chat.username}`
          : chatTitle;

      if (isGroup) {
        pushGroupBuffer(bot, chatId, {
          msgId: msg.id,
          senderName: 'Siz',
          isSelf: true,
          text: text.slice(0, 300),
          timestamp: Date.now(),
        });
      }

      // Skip double-archiving if our agent just replied with this exact text in the last few seconds
      const outKey = `out:${chatId}:${text.slice(0, 40)}`;
      const prevOut = bot.ownRecentReactions.get(outKey) ?? 0;
      if (Date.now() - prevOut < 8_000) return;

      await appendArchiveMessage({
        userId: bot.userId,
        externalId: `tg-${chatId}`,
        chatTitle,
        chatType,
        username: chatUsername,
        role: 'assistant',
        senderName: 'Siz',
        text,
      }).catch(() => {});
    } catch {
      // ignore outgoing tracker errors
    }
  }, new NewMessage({ outgoing: true }));

  // Handle all incoming messages (text, sticker, voice, GIF, photo, video note)
  client.addEventHandler(async (event: NewMessageEvent) => {
    try {
      await handleIncomingMessage(bot, event);
    } catch (err) {
      console.error(`[TelegramAgent:${userId}] Handler error:`, err);
      await appendAgentLog(
        userId,
        'ERROR',
        'telegram',
        `Xabar qayta ishlanmadi: ${formatTelegramError(err)}`
      ).catch(() => {});
    }
  }, new NewMessage({ incoming: true }));

  // Capture live reaction events from Telegram chats & groups
  client.addEventHandler(async (update: unknown) => {
    try {
      if (update instanceof Api.UpdateMessageReactions) {
        await handleTelegramReactionUpdate(bot, update);
      }
    } catch (err) {
      console.error(`[TelegramAgent:${userId}] Reaction event error:`, err);
    }
  });
}

function normalizeGroupId(id: string): string {
  const s = id.trim();
  if (!s) return '';
  return s.replace(/^-100/, '').replace(/^-/, '');
}

function detectReplylessFollowUp(
  bot: ActiveBot,
  chatId: string,
  text: string
): { isCandidate: boolean; isDirectName: boolean; transcript: string } {
  const buf = bot.groupBuffers.get(chatId) ?? [];
  const now = Date.now();
  const windowMs = 5 * 60 * 1000;

  let selfIdx = -1;
  for (let i = buf.length - 1; i >= 0; i--) {
    if (buf[i].isSelf && now - buf[i].timestamp <= windowMs) {
      selfIdx = i;
      break;
    }
  }

  const messagesAfterSelf = selfIdx >= 0 ? buf.length - 1 - selfIdx : 99;
  const mentionsFirstName =
    bot.selfFirstName.length >= 3 &&
    text.toLowerCase().includes(bot.selfFirstName);

  const isCandidate =
    (selfIdx >= 0 && messagesAfterSelf <= 2) || mentionsFirstName;

  if (!isCandidate) return { isCandidate: false, isDirectName: false, transcript: '' };

  const recentSlice = buf.slice(-6);
  const transcript = recentSlice
    .map((m) => {
      const tag = m.mediaTag ? `[${m.mediaTag}] ` : '';
      return `${m.isSelf ? 'Siz (agent)' : m.senderName}: ${tag}${m.text || '(media)'}`;
    })
    .join('\n');

  return { isCandidate: true, isDirectName: mentionsFirstName, transcript };
}

async function handleIncomingMessage(bot: ActiveBot, event: NewMessageEvent): Promise<void> {
  const msg = event.message;
  if (!msg || msg.out) return;

  // Hard filter FIRST: completely ignore Telegram bots (both sender bot & private bot chat) & service account 777000
  const sender = await msg.getSender().catch(() => null);
  if (isTelegramBotEntity(sender)) return;
  const senderIdStr = msg.senderId ? String(msg.senderId) : '';
  if (senderIdStr === '777000') return;

  const chat = await msg.getChat().catch(() => null);
  if (isTelegramBotEntity(chat)) return;

  const text = (msg.message || '').trim();
  const mediaInfo = await extractMessageMedia(bot, msg);
  if (!text && !mediaInfo) return;

  const { cfg, reactionRules, groups } = await getRuntimeRulesForUser(bot.userId);
  if (!cfg) return;

  const senderName = getPeerTitle(sender, 'Foydalanuvchi');
  const senderUsername =
    sender && 'username' in sender && sender.username ? `@${sender.username}` : '';

  const chatId = peerToChatId(msg.peerId) || (msg.chatId ? String(msg.chatId) : '');
  const isBroadcastChannel = Boolean(
    event.isChannel &&
      !event.isGroup &&
      chat &&
      'broadcast' in chat &&
      Boolean(chat.broadcast)
  );
  const isGroup = Boolean(
    !isBroadcastChannel &&
      (event.isGroup ||
        msg.peerId instanceof Api.PeerChat ||
        (chat && 'megagroup' in chat && chat.megagroup))
  );
  const chatType: 'private' | 'group' | 'channel' = isBroadcastChannel
    ? 'channel'
    : isGroup
    ? 'group'
    : 'private';
  const isPrivateGroup = Boolean(
    isGroup &&
      !(chat && 'username' in chat && typeof chat.username === 'string' && chat.username.trim())
  );
  const chatTitle = getPeerTitle(chat, senderName || 'Shaxsiy chat');
  const chatUsername =
    chat && 'username' in chat && typeof chat.username === 'string' && chat.username
      ? `@${chat.username}`
      : senderUsername || chatTitle;
  if (chatId && chatTitle) bot.groupTitleCache.set(chatId, chatTitle);

  const gMeta = (cfg.groupsMetaJson ?? {}) as {
    enabled?: boolean;
    replyInPrivateGroups?: boolean;
    defaultMentionRule?: MentionRule;
    triggerKeywords?: string[];
    ignoreBots?: boolean;
    maxReplyPerMinute?: number;
  };

  const displayBody = text || (mediaInfo ? mediaInfo.mediaTag : '');
  const matchableText = `${text} ${mediaInfo?.matchText || ''}`.trim();
  const convExtId = `tg-${chatId || 'unknown'}`;

  // ALWAYS archive EVERY non-bot message across ALL private chats, groups, and channels
  await appendArchiveMessage({
    userId: bot.userId,
    externalId: convExtId,
    chatTitle,
    chatType,
    username: chatUsername,
    role: 'user',
    senderName: isBroadcastChannel ? chatTitle : senderName,
    text: displayBody,
    mediaTag: mediaInfo?.mediaTag,
  }).catch(() => {});

  // Log incoming event so every event across channels/groups/private chats is tracked
  await appendAgentLog(
    bot.userId,
    'INFO',
    isBroadcastChannel ? 'channels' : isGroup ? 'groups' : 'telegram',
    `Yangi ${mediaInfo ? mediaInfo.mediaTag.toLowerCase() : 'xabar'} (${chatTitle}${isBroadcastChannel ? ' · kanal' : isPrivateGroup ? ' · maxfiy' : ''} · ${senderName}): ${displayBody.slice(0, 120)}`
  ).catch(() => {});

  // Broadcast channels are archived & logged only — never reply inside read-only channels
  if (isBroadcastChannel || !cfg.running) return;

  // Keep group context before evaluating follow-up (check prior buffer first!)
  const followUpCheck = isGroup
    ? detectReplylessFollowUp(bot, chatId, displayBody)
    : { isCandidate: false, isDirectName: false, transcript: '' };

  if (isGroup) {
    pushGroupBuffer(bot, chatId, {
      msgId: msg.id,
      senderName,
      isSelf: false,
      text: text.slice(0, 300),
      mediaTag: mediaInfo?.mediaTag,
      timestamp: Date.now(),
    });
  }

  // --- 1. Reaction rules evaluation (matches text, caption, sticker emoji, or media type) ---
  const rMeta = (cfg.reactionsMetaJson ?? {}) as {
    enabled?: boolean;
    globalDelaySeconds?: number;
    cooldownSeconds?: number;
    quietHoursEnabled?: boolean;
    quietStart?: string;
    quietEnd?: string;
  };

  if (
    rMeta.enabled !== false &&
    !isQuietHoursActive(
      Boolean(rMeta.quietHoursEnabled),
      String(rMeta.quietStart || '01:00'),
      String(rMeta.quietEnd || '07:00')
    )
  ) {
    const cooldownMs = Math.max(0, Number(rMeta.cooldownSeconds ?? 8)) * 1000;
    const lastReactedAt = bot.chatCooldowns.get(chatId) ?? 0;

    if (Date.now() - lastReactedAt >= cooldownMs) {
      const matched = reactionRules.find(
        (r) => r.enabled && safeMatchRule(matchableText, r.triggerText, r.matchMode)
      );
      if (matched) {
        const prevCooldown = bot.chatCooldowns.get(chatId) ?? 0;
        bot.chatCooldowns.set(chatId, Date.now());
        const ruleDelay =
          matched.delaySeconds !== null &&
          matched.delaySeconds !== undefined &&
          Number.isFinite(Number(matched.delaySeconds))
            ? Number(matched.delaySeconds)
            : Number(rMeta.globalDelaySeconds ?? 0);
        const delaySec = Math.max(0, Math.min(15, Number.isFinite(ruleDelay) ? ruleDelay : 0));
        if (delaySec > 0) await sleep(delaySec * 1000);

        const emojiTrimmed = (matched.emoji || '').trim();
        const replyTrimmed = (matched.replyText || '').trim();
        let reactedEmoji = '';
        if ((matched.responseType === 'emoji' || matched.responseType === 'both') && emojiTrimmed) {
          try {
            bot.ownRecentReactions.set(`${chatId}:${msg.id}:${emojiTrimmed}`, Date.now());
            await bot.client.invoke(
              new Api.messages.SendReaction({
                peer: msg.peerId,
                msgId: msg.id,
                reaction: [new Api.ReactionEmoji({ emoticon: emojiTrimmed })],
              })
            );
            reactedEmoji = emojiTrimmed;
          } catch (err) {
            await appendAgentLog(
              bot.userId,
              'WARNING',
              'reactions',
              `Emoji (${emojiTrimmed}) yuborilmadi (${chatTitle}): ${formatTelegramError(err)}`
            ).catch(() => {});
          }
        }

        let sentReply = '';
        if ((matched.responseType === 'text' || matched.responseType === 'both') && replyTrimmed) {
          try {
            await msg.reply({ message: replyTrimmed });
            sentReply = replyTrimmed;
            if (isGroup) {
              pushGroupBuffer(bot, chatId, {
                msgId: msg.id,
                senderName: 'Siz',
                isSelf: true,
                text: replyTrimmed.slice(0, 300),
                timestamp: Date.now(),
              });
            }
          } catch (err) {
            await appendAgentLog(
              bot.userId,
              'WARNING',
              'reactions',
              `Javob xabari yuborilmadi (${chatTitle}): ${formatTelegramError(err)}`
            ).catch(() => {});
          }
        }

        if (reactedEmoji || sentReply) {
          await Promise.all([
            appendReactionMemory(
              bot.userId,
              chatTitle,
              senderName,
              displayBody,
              reactedEmoji || 'Javob',
              delaySec,
              sentReply || undefined
            ),
            incrementAgentStat(bot.userId, 'reaction'),
            appendAgentLog(
              bot.userId,
              'SUCCESS',
              'reactions',
              `Trigger "${matched.triggerText}" → ${reactedEmoji ? `${reactedEmoji}` : ''}${reactedEmoji && sentReply ? ' + ' : ''}${sentReply ? 'matnli javob' : ''} (${chatTitle}).`
            ),
          ]).catch(() => {});
        } else {
          if (prevCooldown > 0) bot.chatCooldowns.set(chatId, prevCooldown);
          else bot.chatCooldowns.delete(chatId);
        }
      }
    }
  }

  // --- 2. Decide whether AI should reply ---
  let shouldReply = !isGroup;
  let viaFollowUp = false;

  if (isGroup) {
    if (gMeta.enabled === false) return;
    const normChatId = normalizeGroupId(chatId);
    const savedGroup = groups.find(
      (g) =>
        g.externalId === chatId ||
        (normChatId.length > 0 && normalizeGroupId(g.externalId) === normChatId)
    );
    const allowPrivate = gMeta.replyInPrivateGroups !== false;
    // Allow private groups automatically when replyInPrivateGroups is enabled;
    // for public groups, respect the saved enabled switch.
    if (savedGroup && !savedGroup.enabled && !(isPrivateGroup && allowPrivate)) {
      return;
    }

    const rule: MentionRule =
      savedGroup && savedGroup.mentionRuleOverride && savedGroup.mentionRuleOverride !== 'default'
        ? (savedGroup.mentionRuleOverride as MentionRule)
        : (gMeta.defaultMentionRule || 'mention_or_reply');

    const isMentioned = Boolean(
      msg.mentioned ||
        (bot.selfUsername && text.toLowerCase().includes(`@${bot.selfUsername}`)) ||
        followUpCheck.isDirectName
    );
    let isReplyToMe = false;
    if (msg.replyTo && 'replyToMsgId' in msg.replyTo && msg.replyTo.replyToMsgId) {
      const replied = await msg.getReplyMessage().catch(() => null);
      if (replied && replied.senderId && String(replied.senderId) === bot.selfId) {
        isReplyToMe = true;
      }
    }
    const keywords = Array.isArray(gMeta.triggerKeywords) ? gMeta.triggerKeywords : [];
    const hasKeyword = keywords.some(
      (k) => typeof k === 'string' && k.trim() && text.toLowerCase().includes(k.trim().toLowerCase())
    );

    if (rule === 'all_messages') {
      shouldReply = true;
    } else if (rule === 'mention_only') {
      shouldReply = isMentioned;
    } else if (rule === 'mention_or_reply') {
      if (isMentioned || isReplyToMe) {
        shouldReply = true;
      } else if (followUpCheck.isCandidate) {
        shouldReply = true;
        viaFollowUp = true;
      }
    } else if (rule === 'keywords') {
      if (hasKeyword || isMentioned || isReplyToMe) {
        shouldReply = true;
      } else if (followUpCheck.isCandidate) {
        shouldReply = true;
        viaFollowUp = true;
      }
    }
  }

  if (!shouldReply) return;

  // Per-chat rate limit protection
  const maxPerMin = Math.max(1, Math.min(30, Number(gMeta.maxReplyPerMinute ?? 6)));
  const now = Date.now();
  const prevTimes = (bot.chatRateWindows.get(chatId) ?? []).filter((t) => now - t < 60_000);
  if (prevTimes.length >= maxPerMin) return;
  prevTimes.push(now);
  bot.chatRateWindows.set(chatId, prevTimes);

  const aiCfg = (cfg.aiJson ?? {}) as Partial<AISettings>;
  // Always load FULL stored chat history (up to 100 messages) so the AI understands every prior turn
  const rawHistory = await getConversationHistory(bot.userId, convExtId, 100);
  // Exclude the message we just archived above so it isn't duplicated as both history and current input
  const history =
    rawHistory.length > 0 && rawHistory[rawHistory.length - 1].role === 'user'
      ? rawHistory.slice(0, -1)
      : rawHistory;

  const baseSystemPrompt =
    typeof aiCfg.systemPrompt === 'string' && aiCfg.systemPrompt.trim()
      ? aiCfg.systemPrompt
      : 'Sen foydali va tabiiy javob beruvchi AI yordamchisan. Foydalanuvchi qaysi tilda yozsa, o‘sha tilda qisqa va aniq javob ber.';

  const historyInstruction =
    '\n\nTARIX TAHLILI: Avval ushbu chatning yuqorida berilgan to‘liq suhbat tarixini sinchiklab tahlil qil (avvalgi mavzular, ismlar, kelishuvlar, media xabarlar). Har doim shu tarixga tayanib, izchil va tabiiy javob ber.';

  const systemPrompt = viaFollowUp
    ? `${baseSystemPrompt}${historyInstruction}\n\nMUHIM QOIDA: Bu xabar guruhda to‘g‘ridan-to‘g‘ri reply qilmasdan yozilgan. Quyidagi oxirgi xabarlar kontekstiga qarab javob ber: agar bu gap senga qaratilgan bo‘lsa (hatto qisqa so‘z, savol, norozilik, davomiy fikr yoki ismingni aytgan bo‘lsa ham) — albatta tabiiy va qisqa javob ber. Faqat aniq boshqa uchinchi odamga qaratilgan bo‘lsagina FAQAT [SKIP] deb yoz.`
    : `${baseSystemPrompt}${historyInstruction}`;

  const userPrompt = [
    viaFollowUp && followUpCheck.transcript
      ? `Oxirgi guruh xabarlari:\n${followUpCheck.transcript}\n---`
      : '',
    mediaInfo ? mediaInfo.promptHint : '',
    text ? `${senderName}: ${text}` : mediaInfo ? `(${mediaInfo.mediaTag})` : '',
  ]
    .filter(Boolean)
    .join('\n');

  if (!viaFollowUp && aiCfg.typingSimulation !== false) {
    void bot.client
      .invoke(
        new Api.messages.SetTyping({
          peer: msg.peerId,
          action: new Api.SendMessageTypingAction(),
        })
      )
      .catch(() => {});
  }

  const aiRes = await generateAiReplyWithFailover({
    userId: bot.userId,
    uid: bot.uid,
    systemPrompt,
    history,
    userMessage: userPrompt,
    mediaParts: mediaInfo?.aiPart ? [mediaInfo.aiPart] : undefined,
    maxTokens: typeof aiCfg.maxTokens === 'number' ? aiCfg.maxTokens : 1024,
  });

  if (!aiRes.ok) {
    await appendAgentLog(bot.userId, 'ERROR', 'ai', `Javob yaratilmadi (${chatTitle}): ${aiRes.message}`).catch(() => {});
    return;
  }

  const replyText = aiRes.text.trim();
  if (viaFollowUp && (!replyText || replyText.toUpperCase().includes('[SKIP]'))) {
    await appendAgentLog(
      bot.userId,
      'INFO',
      'groups',
      `Replysiz guruh xabari menga tegishli emas deb topildi (${chatTitle} · ${senderName}).`
    ).catch(() => {});
    return;
  }

  const finalReply = replyText.slice(0, 4000);
  bot.ownRecentReactions.set(`out:${chatId}:${finalReply.slice(0, 40)}`, Date.now());
  await msg.reply({ message: finalReply });

  if (isGroup) {
    pushGroupBuffer(bot, chatId, {
      msgId: msg.id,
      senderName: 'Siz',
      isSelf: true,
      text: finalReply.slice(0, 300),
      timestamp: Date.now(),
    });
  }

  await Promise.all([
    appendArchiveMessage({
      userId: bot.userId,
      externalId: convExtId,
      chatTitle,
      chatType,
      username: chatUsername,
      role: 'assistant',
      senderName: 'Siz (agent)',
      text: finalReply,
    }),
    incrementAgentStat(bot.userId, 'message', aiRes.latencyMs),
    appendAgentLog(
      bot.userId,
      'SUCCESS',
      'ai',
      `${aiRes.provider === 'omniroute' ? 'OmniRoute' : aiRes.keyLabel || 'Gemini'} javob berdi (${aiRes.model}, ${aiRes.latencyMs} ms, ${history.length} xabar tarix${viaFollowUp ? ', replysiz kontekst' : ''}${mediaInfo ? `, ${mediaInfo.mediaTag}` : ''}) → ${chatTitle}.`
    ),
  ]).catch(() => {});
}

export function isUserbotOnline(userId: number): boolean {
  const bot = activeBots.get(userId);
  return Boolean(bot && bot.client.connected);
}

export async function stopUserbot(userId: number): Promise<void> {
  const existing = activeBots.get(userId);
  if (!existing) return;
  activeBots.delete(userId);
  try {
    await existing.client.disconnect();
  } catch {
    // ignore disconnect errors
  }
}

export async function startUserbot(
  userId: number,
  uid: string
): Promise<{ ok: true } | { ok: false; message: string }> {
  const secrets = await getDecryptedSecretsForUser(userId, uid);
  if (!secrets.telegramApiId || !secrets.telegramApiHash || !secrets.telegramSession) {
    return {
      ok: false,
      message: 'Telegram ulanishi topilmadi. Telefon raqamingiz bilan qaytadan ulaning.',
    };
  }

  await stopUserbot(userId);
  const client = createSilentClient(
    secrets.telegramSession,
    secrets.telegramApiId,
    secrets.telegramApiHash
  );

  try {
    await client.connect();
    const authorized = await client.isUserAuthorized();
    if (!authorized) {
      await client.disconnect().catch(() => {});
      await updateAgentSecretsForUser(userId, { telegramConnected: false });
      return { ok: false, message: 'Telegram sessiyasi yaroqsiz. Qaytadan hisobga kiring.' };
    }
    const me = await client.getMe();
    await attachLiveHandler(userId, uid, client, me);
    await appendAgentLog(userId, 'SUCCESS', 'telegram', 'Telegram userbot tinglash rejimi ishga tushdi.').catch(() => {});
    return { ok: true };
  } catch (err) {
    await client.disconnect().catch(() => {});
    const message = formatTelegramError(err);
    await appendAgentLog(userId, 'ERROR', 'telegram', `Userbot ulanmadi: ${message}`).catch(() => {});
    return { ok: false, message };
  }
}

export async function sendTelegramLoginCode(options: {
  userId: number;
  uid: string;
  phone: string;
  apiId?: string;
  apiHash?: string;
}): Promise<
  | { ok: true; authSessionId: string; phoneMasked: string }
  | { ok: false; message: string }
> {
  cleanupExpiredPendingLogins();
  const cleanPhone = options.phone.replace(/[\s\-()]/g, '');
  if (!/^\+\d{9,15}$/.test(cleanPhone)) {
    return { ok: false, message: 'Telefon raqamini xalqaro formatda kiriting. Misol: +998901234567' };
  }

  const secrets = await getDecryptedSecretsForUser(options.userId, options.uid);
  const apiIdNum =
    options.apiId && /^\d{4,12}$/.test(options.apiId.trim())
      ? Number(options.apiId.trim())
      : secrets.telegramApiId;
  const apiHash = (options.apiHash || '').trim() || secrets.telegramApiHash;

  if (!apiIdNum || !apiHash) {
    return {
      ok: false,
      message: 'Telegram xizmati hali administrator tomonidan sozlanmagan. Keyinroq qayta urinib ko‘ring.',
    };
  }

  const client = createSilentClient('', apiIdNum, apiHash);
  try {
    await client.connect();
    const sent = await client.sendCode({ apiId: apiIdNum, apiHash }, cleanPhone);
    const authSessionId = crypto.randomBytes(16).toString('hex');
    const phoneMasked = maskPhoneNumber(cleanPhone);

    pendingLogins.set(authSessionId, {
      authSessionId,
      userId: options.userId,
      uid: options.uid,
      phone: cleanPhone,
      phoneMasked,
      phoneCodeHash: sent.phoneCodeHash,
      apiId: apiIdNum,
      apiHash,
      client,
      createdAt: Date.now(),
    });

    return { ok: true, authSessionId, phoneMasked };
  } catch (err) {
    await client.disconnect().catch(() => {});
    return { ok: false, message: formatTelegramError(err) };
  }
}

export async function verifyTelegramLoginCode(options: {
  userId: number;
  uid: string;
  authSessionId: string;
  code: string;
}): Promise<
  | { ok: true; needs2fa: true; authSessionId: string }
  | {
      ok: true;
      needs2fa: false;
      account: { fullName: string; firstName: string; lastName: string; username: string; phoneMasked: string };
    }
  | { ok: false; message: string }
> {
  cleanupExpiredPendingLogins();
  const pending = pendingLogins.get(options.authSessionId);
  if (!pending || pending.userId !== options.userId) {
    return { ok: false, message: 'Kod sessiyasi topilmadi yoki muddati tugagan. Qaytadan kod yuboring.' };
  }

  const cleanCode = options.code.replace(/\D/g, '');
  if (cleanCode.length < 5 || cleanCode.length > 6) {
    return { ok: false, message: 'Telegramga kelgan 5 yoki 6 xonali kodni kiriting.' };
  }

  try {
    await pending.client.invoke(
      new Api.auth.SignIn({
        phoneNumber: pending.phone,
        phoneCodeHash: pending.phoneCodeHash,
        phoneCode: cleanCode,
      })
    );
    pendingLogins.delete(options.authSessionId);
    const account = await finalizeAuthenticatedClient(
      pending.userId,
      pending.uid,
      pending.client,
      pending.apiId,
      pending.apiHash,
      pending.phone
    );
    return { ok: true, needs2fa: false, account };
  } catch (err) {
    const raw = String((err as { errorMessage?: string; message?: string })?.errorMessage || (err as Error)?.message || '');
    if (raw.toUpperCase().includes('SESSION_PASSWORD_NEEDED')) {
      return { ok: true, needs2fa: true, authSessionId: pending.authSessionId };
    }
    return { ok: false, message: formatTelegramError(err) };
  }
}

export async function verifyTelegramLoginPassword(options: {
  userId: number;
  uid: string;
  authSessionId: string;
  password: string;
}): Promise<
  | {
      ok: true;
      account: { fullName: string; firstName: string; lastName: string; username: string; phoneMasked: string };
    }
  | { ok: false; message: string }
> {
  cleanupExpiredPendingLogins();
  const pending = pendingLogins.get(options.authSessionId);
  if (!pending || pending.userId !== options.userId) {
    return { ok: false, message: 'Sessiya topilmadi yoki muddati tugagan. Boshidan boshlang.' };
  }
  if (!options.password) {
    return { ok: false, message: '2 bosqichli (2FA) parolni kiriting.' };
  }

  try {
    const pwdInfo = await pending.client.invoke(new Api.account.GetPassword());
    const srp = await telegramPassword.computeCheck(pwdInfo, options.password);
    await pending.client.invoke(new Api.auth.CheckPassword({ password: srp }));
    pendingLogins.delete(options.authSessionId);
    const account = await finalizeAuthenticatedClient(
      pending.userId,
      pending.uid,
      pending.client,
      pending.apiId,
      pending.apiHash,
      pending.phone
    );
    return { ok: true, account };
  } catch (err) {
    return { ok: false, message: formatTelegramError(err) };
  }
}

export async function connectWithStringSession(options: {
  userId: number;
  uid: string;
  sessionString: string;
  apiId?: string;
  apiHash?: string;
}): Promise<
  | {
      ok: true;
      account: { fullName: string; firstName: string; lastName: string; username: string; phoneMasked: string };
    }
  | { ok: false; message: string }
> {
  const cleanSession = options.sessionString.trim();
  if (cleanSession.length < 30) {
    return { ok: false, message: 'StringSession noto‘g‘ri yoki juda qisqa.' };
  }
  const secrets = await getDecryptedSecretsForUser(options.userId, options.uid);
  const apiIdNum =
    options.apiId && /^\d{4,12}$/.test(options.apiId.trim())
      ? Number(options.apiId.trim())
      : secrets.telegramApiId;
  const apiHash = (options.apiHash || '').trim() || secrets.telegramApiHash;

  if (!apiIdNum || !apiHash) {
    return { ok: false, message: 'Avval API ID va API Hash ni kiriting.' };
  }

  const client = createSilentClient(cleanSession, apiIdNum, apiHash);
  try {
    await client.connect();
    const authorized = await client.isUserAuthorized();
    if (!authorized) {
      await client.disconnect().catch(() => {});
      return { ok: false, message: 'Kiritilgan StringSession yaroqsiz yoki muddati o‘tgan.' };
    }
    const account = await finalizeAuthenticatedClient(
      options.userId,
      options.uid,
      client,
      apiIdNum,
      apiHash
    );
    return { ok: true, account };
  } catch (err) {
    await client.disconnect().catch(() => {});
    return { ok: false, message: formatTelegramError(err) };
  }
}

export async function disconnectTelegramAccount(userId: number): Promise<void> {
  await stopUserbot(userId);
  await updateAgentSecretsForUser(userId, { clearFields: ['telegramSession'] });
  await appendAgentLog(userId, 'INFO', 'telegram', 'Telegram hisob uzildi.').catch(() => {});
}

export async function syncTelegramProfileLive(
  userId: number,
  uid: string
): Promise<
  | { ok: true; profile: { firstName: string; lastName: string; username: string; bio: string; phoneMasked: string } }
  | { ok: false; message: string }
> {
  let bot = activeBots.get(userId);
  if (!bot || !bot.client.connected) {
    const started = await startUserbot(userId, uid);
    if (!started.ok) return started;
    bot = activeBots.get(userId);
  }
  if (!bot) return { ok: false, message: 'Telegram ulanmagan.' };

  try {
    const me = await bot.client.getMe();
    const full = await bot.client.invoke(
      new Api.users.GetFullUser({ id: new Api.InputUserSelf() })
    );
    const firstName = me && 'firstName' in me && typeof me.firstName === 'string' ? me.firstName : '';
    const lastName = me && 'lastName' in me && typeof me.lastName === 'string' ? me.lastName : '';
    const username =
      me && 'username' in me && typeof me.username === 'string' && me.username
        ? `@${me.username}`
        : '';
    const bio = full?.fullUser?.about || '';
    const rawPhone =
      me && 'phone' in me && typeof me.phone === 'string' && me.phone
        ? `+${me.phone.replace(/^\+/, '')}`
        : '';
    const phoneMasked = rawPhone ? maskPhoneNumber(rawPhone) : '';

    return { ok: true, profile: { firstName, lastName, username, bio, phoneMasked } };
  } catch (err) {
    return { ok: false, message: formatTelegramError(err) };
  }
}

export async function updateTelegramProfileLive(
  userId: number,
  patch: { firstName?: string; lastName?: string; bio?: string }
): Promise<boolean> {
  const bot = activeBots.get(userId);
  if (!bot || !bot.client.connected) return false;
  try {
    await bot.client.invoke(
      new Api.account.UpdateProfile({
        firstName: patch.firstName,
        lastName: patch.lastName,
        about: patch.bio,
      })
    );
    return true;
  } catch {
    return false;
  }
}

export async function syncTelegramGroupsLive(
  userId: number,
  uid: string
): Promise<{ ok: true; groups: TelegramGroup[] } | { ok: false; message: string }> {
  let bot = activeBots.get(userId);
  if (!bot || !bot.client.connected) {
    const started = await startUserbot(userId, uid);
    if (!started.ok) return started;
    bot = activeBots.get(userId);
  }
  if (!bot) return { ok: false, message: 'Telegram ulanmagan.' };

  try {
    const dialogs = await bot.client.getDialogs({ limit: 80 });
    const parsed: Array<{ id: string; title: string; username: string; memberCount: number }> = [];
    for (const d of dialogs) {
      if (!d.isGroup) continue;
      const entity = d.entity;
      const id = d.id ? String(d.id) : '';
      if (!id) continue;
      const title = d.title || 'Nomsiz guruh';
      const username =
        entity && 'username' in entity && typeof entity.username === 'string' && entity.username
          ? `@${entity.username}`
          : 'Maxfiy guruh';
      const memberCount =
        entity && 'participantsCount' in entity && typeof entity.participantsCount === 'number'
          ? entity.participantsCount
          : 0;
      parsed.push({ id, title, username, memberCount });
    }
    const merged = await mergeSyncedTelegramGroups(userId, parsed);
    await appendAgentLog(
      userId,
      'SUCCESS',
      'groups',
      `Telegramdan ${parsed.length} ta guruh sinxronlandi.`
    ).catch(() => {});
    return { ok: true, groups: merged };
  } catch (err) {
    return { ok: false, message: formatTelegramError(err) };
  }
}

export async function fetchTelegramAvailableReactions(
  userId: number,
  uid: string
): Promise<{ ok: true; emojis: string[]; syncedAt: string } | { ok: false; message: string }> {
  let bot = activeBots.get(userId);
  if (!bot || !bot.client.connected) {
    const started = await startUserbot(userId, uid);
    if (!started.ok) return started;
    bot = activeBots.get(userId);
  }
  if (!bot) return { ok: false, message: 'Telegram ulanmagan.' };

  try {
    const res = await bot.client.invoke(new Api.messages.GetAvailableReactions({ hash: 0 }));
    const rawList =
      res instanceof Api.messages.AvailableReactions && Array.isArray(res.reactions)
        ? res.reactions
        : [];
    const emojis = rawList
      .filter((item) => !item.inactive && typeof item.reaction === 'string' && item.reaction.trim())
      .map((item) => item.reaction.trim());

    const saved = await saveTelegramEmojisForUser(userId, emojis);
    await appendAgentLog(
      userId,
      'SUCCESS',
      'reactions',
      `Telegramdan ${saved.emojis.length} ta reaksiya emojisi yuklandi.`
    ).catch(() => {});
    return { ok: true, emojis: saved.emojis, syncedAt: saved.syncedAt };
  } catch (err) {
    return { ok: false, message: formatTelegramError(err) };
  }
}

export async function autostartConnectedUserbots(): Promise<void> {
  try {
    const list = await listConnectedUsersForAutostart();
    for (const item of list) {
      void startUserbot(item.userId, item.uid).catch(() => {});
    }
  } catch {
    // Skip silently if database isn't ready yet during boot
  }
}
