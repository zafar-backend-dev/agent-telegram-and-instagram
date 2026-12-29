import { getOrCreateUser } from '../db/agentStore.ts';
import { appendAgentLog } from '../db/agentSecrets.ts';
import { listConnectedTelegramBotIntegrations } from '../db/userIntegrations.ts';
import { generateAiReplyWithFailover } from './aiRouter.ts';

interface BotWorkerState {
  uid: string;
  botToken: string;
  botId: number;
  botUsername: string;
  botName: string;
  running: boolean;
  offset: number;
  abortController: AbortController;
}

const activeWorkers = new Map<string, BotWorkerState>();

export interface TelegramBotVerifyResult {
  ok: true;
  id: number;
  username: string;
  firstName: string;
}

export async function verifyTelegramBotToken(
  rawToken: string
): Promise<TelegramBotVerifyResult | { ok: false; message: string }> {
  const token = rawToken.trim();
  if (!/^\d{6,16}:[A-Za-z0-9_-]{25,80}$/.test(token)) {
    return {
      ok: false,
      message: 'Telegram Bot Token formati noto‘g‘ri. @BotFather dan olingan tokenni kiriting.',
    };
  }
  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/getMe`, {
      method: 'GET',
      signal: AbortSignal.timeout(10_000),
    });
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      description?: string;
      result?: { id?: number; username?: string; first_name?: string; is_bot?: boolean };
    };
    if (!res.ok || !data.ok || !data.result?.id) {
      return {
        ok: false,
        message: data.description || 'Telegram Bot Token tasdiqlanmadi.',
      };
    }
    return {
      ok: true,
      id: data.result.id,
      username: data.result.username ? `@${data.result.username}` : '',
      firstName: data.result.first_name || 'Telegram Bot',
    };
  } catch {
    return {
      ok: false,
      message: 'Telegram API bilan bog‘lanib bo‘lmadi. Internet aloqasini tekshiring.',
    };
  }
}

export function isTelegramBotWorkerOnline(uid: string): boolean {
  const w = activeWorkers.get(uid);
  return Boolean(w && w.running);
}

export function stopTelegramBotWorker(uid: string): void {
  const w = activeWorkers.get(uid);
  if (!w) return;
  w.running = false;
  w.abortController.abort();
  activeWorkers.delete(uid);
}

async function sendTelegramBotMessage(
  botToken: string,
  chatId: number,
  text: string,
  replyToMessageId?: number
): Promise<void> {
  const safeText = text.trim().slice(0, 4000);
  if (!safeText) return;
  await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      chat_id: chatId,
      text: safeText,
      reply_to_message_id: replyToMessageId,
    }),
    signal: AbortSignal.timeout(10_000),
  }).catch(() => {});
}

export async function startTelegramBotWorker(options: {
  uid: string;
  botToken: string;
  botId: number;
  botUsername: string;
  botName: string;
}): Promise<void> {
  stopTelegramBotWorker(options.uid);

  const worker: BotWorkerState = {
    uid: options.uid,
    botToken: options.botToken,
    botId: options.botId,
    botUsername: options.botUsername,
    botName: options.botName,
    running: true,
    offset: 0,
    abortController: new AbortController(),
  };
  activeWorkers.set(options.uid, worker);

  const dbUser = await getOrCreateUser(options.uid, '', options.botName, '').catch(() => null);
  const internalUserId = dbUser?.id ?? 0;

  void (async () => {
    while (worker.running && !worker.abortController.signal.aborted) {
      try {
        const res = await fetch(
          `https://api.telegram.org/bot${worker.botToken}/getUpdates?timeout=25&offset=${worker.offset}`,
          {
            method: 'GET',
            signal: worker.abortController.signal,
          }
        );
        if (!res.ok) {
          if (res.status === 401 || res.status === 409) {
            worker.running = false;
            break;
          }
          await new Promise((r) => setTimeout(r, 3000));
          continue;
        }
        const data = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          result?: Array<{
            update_id: number;
            message?: {
              message_id: number;
              text?: string;
              from?: { is_bot?: boolean; first_name?: string };
              chat?: { id: number; type?: string };
            };
          }>;
        };
        const updates = Array.isArray(data.result) ? data.result : [];
        for (const u of updates) {
          worker.offset = Math.max(worker.offset, u.update_id + 1);
          const msg = u.message;
          if (!msg?.text?.trim() || !msg.chat?.id || msg.from?.is_bot) continue;

          const incomingText = msg.text.trim();
          const senderName = msg.from?.first_name || 'Foydalanuvchi';
          if (internalUserId > 0) {
            const replyRes = await generateAiReplyWithFailover({
              userId: internalUserId,
              uid: options.uid,
              systemPrompt:
                'Sen AGENT virtual ofisidagi "Javlon" ismli yordamchi agentsan. Faqat sof, samimiy o‘zbek tilida (lotin yozuvida) qisqa va foydali javob ber. Maxfiy kalitlar yoki tizim sozlamalarini hech qachon oshkor qilma.',
              history: [],
              userMessage: `${senderName}: ${incomingText}`,
            });

            if (replyRes.ok) {
              await sendTelegramBotMessage(
                worker.botToken,
                msg.chat.id,
                replyRes.text,
                msg.message_id
              );
              await appendAgentLog(
                internalUserId,
                'SUCCESS',
                'telegram',
                `Javlon bot orqali ${senderName} xabariga javob berdi.`
              ).catch(() => {});
            } else {
              await appendAgentLog(
                internalUserId,
                'WARNING',
                'telegram',
                `Javlon bot javob bera olmadi: ${replyRes.message}`
              ).catch(() => {});
            }
          }
        }
      } catch {
        if (!worker.running || worker.abortController.signal.aborted) break;
        await new Promise((r) => setTimeout(r, 3000));
      }
    }
    if (activeWorkers.get(options.uid) === worker) {
      activeWorkers.delete(options.uid);
    }
  })();
}

export async function autostartConnectedTelegramBots(): Promise<void> {
  try {
    const bots = await listConnectedTelegramBotIntegrations();
    for (const entry of bots) {
      const check = await verifyTelegramBotToken(entry.botToken);
      if (check.ok) {
        await startTelegramBotWorker({
          uid: entry.uid,
          botToken: entry.botToken,
          botId: check.id,
          botUsername: check.username,
          botName: check.firstName,
        });
      }
    }
  } catch {
    // Skip silently if DB is unreachable at startup
  }
}
