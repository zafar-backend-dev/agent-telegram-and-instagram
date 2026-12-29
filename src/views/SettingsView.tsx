import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Instagram,
  Loader2,
  Play,
  Send,
  Square,
  Unplug,
  Youtube,
} from 'lucide-react';
import type { UserIntegrationsMap } from '../types';
import {
  fetchUserIntegrations,
  saveUserTelegramIntegration,
} from '../services/api';

type TelegramMode = 'bot_token' | 'session';

export function SettingsView({
  onNotify,
}: {
  onNotify: (tone: 'success' | 'info' | 'error', message: string) => void;
}) {
  const [integrations, setIntegrations] = useState<UserIntegrationsMap | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  const [mode, setMode] = useState<TelegramMode>('bot_token');
  const [botToken, setBotToken] = useState('');
  const [sessionString, setSessionString] = useState('');
  const [apiId, setApiId] = useState('');
  const [apiHash, setApiHash] = useState('');
  const [feedback, setFeedback] = useState<{
    tone: 'success' | 'error';
    message: string;
  } | null>(null);

  const loadIntegrations = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchUserIntegrations();
      if (res.ok && res.integrations) {
        setIntegrations(res.integrations);
        if (res.integrations.telegram.mode) {
          setMode(res.integrations.telegram.mode);
        }
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadIntegrations();
  }, [loadIntegrations]);

  const tg = integrations?.telegram;
  const tgConnected = Boolean(tg?.connected);
  const tgOnline = Boolean(tg?.runtimeOnline);

  const handleConnect = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    if (mode === 'bot_token' && !botToken.trim()) {
      setFeedback({
        tone: 'error',
        message: 'Telegram bot tokenini kiriting.',
      });
      return;
    }
    if (mode === 'session' && !sessionString.trim()) {
      setFeedback({
        tone: 'error',
        message: 'Telegram StringSession matnini kiriting.',
      });
      return;
    }

    setSubmitting(true);
    try {
      const res = await saveUserTelegramIntegration({
        action: 'connect',
        mode,
        botToken: mode === 'bot_token' ? botToken.trim() : undefined,
        sessionString: mode === 'session' ? sessionString.trim() : undefined,
        apiId: mode === 'session' && apiId.trim() ? apiId.trim() : undefined,
        apiHash: mode === 'session' && apiHash.trim() ? apiHash.trim() : undefined,
      });
      if (!res.ok) {
        const msg = res.message || 'Telegram ulanmadi.';
        setFeedback({ tone: 'error', message: msg });
        onNotify('error', msg);
        return;
      }
      if (res.integrations) setIntegrations(res.integrations);
      setBotToken('');
      setSessionString('');
      setApiHash('');
      const okMsg =
        res.message || 'Telegram muvaffaqiyatli ulandi. Javlon endi xabarlarga javob beradi.';
      setFeedback({ tone: 'success', message: okMsg });
      onNotify('success', okMsg);
    } finally {
      setSubmitting(false);
    }
  };

  const handleControl = async (action: 'start' | 'stop' | 'disconnect') => {
    setFeedback(null);
    setSubmitting(true);
    try {
      const res = await saveUserTelegramIntegration({ action });
      if (!res.ok) {
        const msg = res.message || 'Amalni bajarib bo‘lmadi.';
        setFeedback({ tone: 'error', message: msg });
        onNotify('error', msg);
        return;
      }
      if (res.integrations) setIntegrations(res.integrations);
      if (res.message) {
        setFeedback({ tone: 'success', message: res.message });
        onNotify(action === 'disconnect' ? 'info' : 'success', res.message);
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold tracking-tight text-white sm:text-3xl">
          Sozlamalar
        </h1>
        <p className="mt-1 text-sm text-slate-400">
          O‘zingizning shaxsiy ijtimoiy tarmoq ulanishlaringizni boshqaring.
        </p>
      </div>

      {/* Telegram Integration (Active) */}
      <section className="glass-panel rounded-2xl border border-white/10 p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-white/10 pb-4">
          <div className="flex items-start gap-3.5">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-sky-500/15 text-sky-300 ring-1 ring-sky-400/30">
              <Send className="h-5 w-5" />
            </div>
            <div>
              <h2 className="font-display text-lg font-bold text-white">
                Telegram ulanishi
              </h2>
              <p className="mt-0.5 text-sm text-slate-400">
                Bot tokeni yoki shaxsiy StringSession kiriting — ulangandan so‘ng Javlon xabarlarga javob beradi.
              </p>
            </div>
          </div>

          <div className="text-right">
            {loading ? (
              <span className="inline-flex items-center gap-1.5 text-xs text-slate-400">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                Yuklanmoqda...
              </span>
            ) : tgConnected ? (
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-300">
                <CheckCircle2 className="h-4 w-4" />
                {tgOnline ? 'Ulangan va faol' : 'Ulangan (to‘xtatilgan)'}
              </span>
            ) : (
              <span className="text-xs font-medium text-slate-400">Ulanmagan</span>
            )}
          </div>
        </div>

        {tgConnected && tg && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-400/20 bg-emerald-500/[0.06] px-4 py-3 text-sm">
            <div className="space-y-0.5">
              <p className="font-medium text-white">
                {tg.accountName || 'Telegram akkaunt'}{' '}
                {tg.username ? (
                  <span className="text-sky-300">({tg.username})</span>
                ) : null}
              </p>
              <p className="text-xs text-slate-400">
                Usul: {tg.mode === 'bot_token' ? 'Bot Token' : 'Akkaunt StringSession'}
                {tg.tokenMask ? ` · ${tg.tokenMask}` : ''}
                {tg.phoneMasked ? ` · ${tg.phoneMasked}` : ''}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {tgOnline ? (
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleControl('stop')}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-amber-400/35 bg-amber-500/10 px-3.5 py-2 text-xs font-semibold text-amber-200 transition hover:bg-amber-500/20 disabled:opacity-50"
                >
                  <Square className="h-3.5 w-3.5" />
                  To‘xtatish
                </button>
              ) : (
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleControl('start')}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-400/35 bg-emerald-500/15 px-3.5 py-2 text-xs font-semibold text-emerald-200 transition hover:bg-emerald-500/25 disabled:opacity-50"
                >
                  <Play className="h-3.5 w-3.5" />
                  Ishga tushirish
                </button>
              )}
              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleControl('disconnect')}
                className="inline-flex items-center gap-1.5 rounded-xl border border-rose-400/30 bg-rose-500/10 px-3.5 py-2 text-xs font-semibold text-rose-200 transition hover:bg-rose-500/20 disabled:opacity-50"
              >
                <Unplug className="h-3.5 w-3.5" />
                Uzish
              </button>
            </div>
          </div>
        )}

        <div className="mt-5 inline-flex rounded-xl border border-white/10 bg-slate-950/50 p-1">
          <button
            type="button"
            onClick={() => {
              setMode('bot_token');
              setFeedback(null);
            }}
            className={`rounded-lg px-4 py-1.5 text-xs font-semibold transition ${
              mode === 'bot_token'
                ? 'bg-sky-500/20 text-sky-200 ring-1 ring-sky-400/35'
                : 'text-slate-400 hover:text-slate-100'
            }`}
          >
            Bot Token
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('session');
              setFeedback(null);
            }}
            className={`rounded-lg px-4 py-1.5 text-xs font-semibold transition ${
              mode === 'session'
                ? 'bg-sky-500/20 text-sky-200 ring-1 ring-sky-400/35'
                : 'text-slate-400 hover:text-slate-100'
            }`}
          >
            Akkaunt Session
          </button>
        </div>

        <form onSubmit={handleConnect} className="mt-4 space-y-4">
          {mode === 'bot_token' ? (
            <div>
              <label
                htmlFor="tg-bot-token"
                className="block text-xs font-medium text-slate-300"
              >
                Telegram Bot Token (@BotFather)
              </label>
              <input
                id="tg-bot-token"
                type="password"
                autoComplete="off"
                value={botToken}
                onChange={(e) => setBotToken(e.target.value)}
                placeholder={
                  tgConnected && tg?.mode === 'bot_token'
                    ? 'Yangi token kiritib yangilang...'
                    : '123456789:AA...'
                }
                className="mt-1.5 h-11 w-full rounded-xl border border-white/12 bg-slate-950/60 px-3.5 text-sm text-white placeholder:text-slate-500 focus:border-sky-400/70 focus:outline-none"
              />
            </div>
          ) : (
            <div className="space-y-3">
              <div>
                <label
                  htmlFor="tg-session"
                  className="block text-xs font-medium text-slate-300"
                >
                  Telegram StringSession
                </label>
                <textarea
                  id="tg-session"
                  rows={3}
                  autoComplete="off"
                  value={sessionString}
                  onChange={(e) => setSessionString(e.target.value)}
                  placeholder="StringSession matnini shu yerga kiriting..."
                  className="mt-1.5 w-full rounded-xl border border-white/12 bg-slate-950/60 px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-sky-400/70 focus:outline-none"
                />
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="tg-api-id"
                    className="block text-xs font-medium text-slate-300"
                  >
                    API ID (ixtiyoriy, my.telegram.org)
                  </label>
                  <input
                    id="tg-api-id"
                    type="text"
                    autoComplete="off"
                    value={apiId}
                    onChange={(e) => setApiId(e.target.value)}
                    placeholder="12345678"
                    className="mt-1.5 h-11 w-full rounded-xl border border-white/12 bg-slate-950/60 px-3.5 text-sm text-white placeholder:text-slate-500 focus:border-sky-400/70 focus:outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor="tg-api-hash"
                    className="block text-xs font-medium text-slate-300"
                  >
                    API Hash (ixtiyoriy)
                  </label>
                  <input
                    id="tg-api-hash"
                    type="password"
                    autoComplete="off"
                    value={apiHash}
                    onChange={(e) => setApiHash(e.target.value)}
                    placeholder="••••••••••••••••"
                    className="mt-1.5 h-11 w-full rounded-xl border border-white/12 bg-slate-950/60 px-3.5 text-sm text-white placeholder:text-slate-500 focus:border-sky-400/70 focus:outline-none"
                  />
                </div>
              </div>
            </div>
          )}

          {feedback && (
            <div
              role="status"
              className={`rounded-xl border px-3.5 py-2.5 text-xs font-medium ${
                feedback.tone === 'success'
                  ? 'border-emerald-400/30 bg-emerald-500/10 text-emerald-200'
                  : 'border-rose-400/35 bg-rose-500/10 text-rose-200'
              }`}
            >
              {feedback.message}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <p className="text-xs text-slate-500">
              Ma’lumotlaringiz serverda shifrlangan holda saqlanadi.
            </p>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex h-10 items-center gap-2 rounded-xl bg-sky-500 px-5 text-sm font-semibold text-slate-950 transition hover:bg-sky-400 disabled:opacity-50"
            >
              {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
              {tgConnected ? 'Yangilash va ulash' : 'Saqlash va ulash'}
            </button>
          </div>
        </form>
      </section>

      {/* Instagram (Coming Soon) */}
      <section className="glass-panel flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-white/10 p-5 opacity-70 sm:p-6">
        <div className="flex items-start gap-3.5">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-pink-500/10 text-pink-300/70 ring-1 ring-pink-400/20">
            <Instagram className="h-5 w-5" />
          </div>
          <div>
            <h2 className="font-display text-lg font-bold text-slate-200">
              Instagram ulanishi
            </h2>
            <p className="mt-0.5 text-sm text-slate-400">
              Direct xabarlar va izohlarga avtomatik javob berish.
            </p>
          </div>
        </div>
        <button
          type="button"
          disabled
          className="cursor-not-allowed rounded-xl border border-white/10 bg-white/[0.04] px-4 py-2 text-xs font-semibold text-slate-400"
        >
          Tez orada
        </button>
      </section>

      {/* YouTube (Coming Soon) */}
      <section className="glass-panel flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-white/10 p-5 opacity-70 sm:p-6">
        <div className="flex items-start gap-3.5">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-red-500/10 text-red-300/70 ring-1 ring-red-400/20">
            <Youtube className="h-5 w-5" />
          </div>
          <div>
            <h2 className="font-display text-lg font-bold text-slate-200">
              YouTube ulanishi
            </h2>
            <p className="mt-0.5 text-sm text-slate-400">
              Izohlarni kuzatish va kanal bo‘yicha aqlli javoblar.
            </p>
          </div>
        </div>
        <button
          type="button"
          disabled
          className="cursor-not-allowed rounded-xl border border-white/10 bg-white/[0.04] px-4 py-2 text-xs font-semibold text-slate-400"
        >
          Tez orada
        </button>
      </section>
    </div>
  );
}
