import React, { useEffect, useMemo, useRef, useState } from 'react';
import { NavLink, useNavigate, useParams, Navigate } from 'react-router-dom';
import {
  Plus,
  Trash2,
  Save,
  Clock,
  Edit3,
  ListChecks,
  Sliders,
  RefreshCw,
  Loader2,
  AlertCircle,
  CheckCircle2,
  Activity,
  DownloadCloud,
} from 'lucide-react';
import type { ReactionSettings, ReactionRule, ReactionMemoryRecord } from '../types';
import { SectionHeader, ToggleSwitch, ModalShell } from '../components/ui/Controls';

function isUnsafeRegexPattern(pattern: string): boolean {
  return (
    /(\+|\*|\{[^}]+\})\s*(\+|\*|\{)/.test(pattern) ||
    /\([^)]*(\+|\*)[^)]*\)\s*(\+|\*)/.test(pattern)
  );
}

function validateRule(rule: ReactionRule): string | null {
  const trigger = rule.triggerText.trim();
  if (!trigger) return 'Trigger matnni kiriting.';

  if (rule.matchMode === 'regex') {
    if (trigger.length > 80) return 'Regex uzunligi 80 belgidan oshmasligi kerak.';
    if (isUnsafeRegexPattern(trigger)) {
      return 'Xavfsizlik sababli ichma-ich takrorlanuvchi regex (+, *, {}) qo‘llab-quvvatlanmaydi.';
    }
    try {
      new RegExp(trigger, 'i');
    } catch {
      return 'Regex sintaksisi noto‘g‘ri.';
    }
  }

  const emoji = rule.emoji.trim();
  const reply = rule.replyText.trim();
  if (rule.responseType === 'emoji' && !emoji) {
    return 'Telegramdan emoji tanlang yoki kiriting.';
  }
  if (rule.responseType === 'text' && !reply) {
    return 'Yuboriladigan xabar matnini kiriting.';
  }
  if (rule.responseType === 'both' && (!emoji || !reply)) {
    return '«Emoji va xabar» rejimi uchun emoji va xabar matnini ham kiriting.';
  }
  return null;
}

function testRuleMatch(rule: ReactionRule, sample: string): boolean | null {
  const sampleTrimmed = sample.trim();
  const trigger = rule.triggerText.trim();
  if (!sampleTrimmed || !trigger) return null;
  if (rule.matchMode === 'exact') {
    return sampleTrimmed.toLowerCase() === trigger.toLowerCase();
  }
  if (rule.matchMode === 'regex') {
    if (trigger.length > 80 || isUnsafeRegexPattern(trigger)) return false;
    try {
      return new RegExp(trigger, 'i').test(sampleTrimmed);
    } catch {
      return false;
    }
  }
  return sampleTrimmed.toLowerCase().includes(trigger.toLowerCase());
}

export function ReactionsView({
  reactions,
  reactionMemory,
  refreshing = false,
  syncingTelegram = false,
  onRefresh,
  onSyncTelegram,
  onSave,
}: {
  reactions: ReactionSettings;
  reactionMemory: ReactionMemoryRecord[];
  refreshing?: boolean;
  syncingTelegram?: boolean;
  onRefresh?: () => void;
  onSyncTelegram?: () => void;
  onSave: (next: ReactionSettings, toastMessage?: string) => Promise<boolean>;
}) {
  const navigate = useNavigate();
  const { tab, ruleId } = useParams<{ tab?: string; ruleId?: string }>();
  const activeTab: 'qoidalar' | 'hodisalar' | 'sozlamalar' =
    tab === 'sozlamalar'
      ? 'sozlamalar'
      : tab === 'hodisalar'
      ? 'hodisalar'
      : 'qoidalar';

  const telegramEmojis = useMemo(
    () => (Array.isArray(reactions.telegramEmojis) ? reactions.telegramEmojis : []),
    [reactions.telegramEmojis]
  );

  const [timingDraft, setTimingDraft] = useState({
    globalDelaySeconds: reactions.globalDelaySeconds,
    cooldownSeconds: reactions.cooldownSeconds,
    quietHoursEnabled: reactions.quietHoursEnabled,
    quietStart: reactions.quietStart,
    quietEnd: reactions.quietEnd,
  });
  const [editingRule, setEditingRule] = useState<ReactionRule | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [testSample, setTestSample] = useState('');
  const [saving, setSaving] = useState(false);
  const [busyRuleId, setBusyRuleId] = useState<string | null>(null);
  const lastOpenedRuleKeyRef = useRef<string | null>(null);
  const autoSyncedRef = useRef(false);

  // Auto-sync real Telegram reactions once when opening this view with no cached list
  useEffect(() => {
    if (autoSyncedRef.current || telegramEmojis.length > 0 || !onSyncTelegram) return;
    autoSyncedRef.current = true;
    onSyncTelegram();
  }, [telegramEmojis.length, onSyncTelegram]);

  useEffect(() => {
    setTimingDraft({
      globalDelaySeconds: reactions.globalDelaySeconds,
      cooldownSeconds: reactions.cooldownSeconds,
      quietHoursEnabled: reactions.quietHoursEnabled,
      quietStart: reactions.quietStart,
      quietEnd: reactions.quietEnd,
    });
  }, [
    reactions.globalDelaySeconds,
    reactions.cooldownSeconds,
    reactions.quietHoursEnabled,
    reactions.quietStart,
    reactions.quietEnd,
  ]);

  const timingDirty = useMemo(
    () =>
      timingDraft.globalDelaySeconds !== reactions.globalDelaySeconds ||
      timingDraft.cooldownSeconds !== reactions.cooldownSeconds ||
      timingDraft.quietHoursEnabled !== reactions.quietHoursEnabled ||
      timingDraft.quietStart !== reactions.quietStart ||
      timingDraft.quietEnd !== reactions.quietEnd,
    [timingDraft, reactions]
  );

  const isNewRoute = ruleId === 'yangi';
  const isModalOpen = Boolean(ruleId);

  useEffect(() => {
    if (!ruleId) {
      lastOpenedRuleKeyRef.current = null;
      setEditingRule(null);
      setFormError(null);
      setTestSample('');
      return;
    }
    if (lastOpenedRuleKeyRef.current === ruleId) {
      return;
    }
    if (ruleId === 'yangi') {
      lastOpenedRuleKeyRef.current = ruleId;
      setFormError(null);
      setTestSample('');
      setEditingRule({
        id: `rx-${Date.now()}`,
        enabled: true,
        triggerText: '',
        responseType: 'both',
        emoji: telegramEmojis[0] || '',
        replyText: '',
        delaySeconds: reactions.globalDelaySeconds,
        matchMode: 'contains',
      });
      return;
    }
    const found = reactions.rules.find((r) => r.id === ruleId);
    if (found) {
      lastOpenedRuleKeyRef.current = ruleId;
      setFormError(null);
      setTestSample('');
      setEditingRule({ ...found });
    } else {
      lastOpenedRuleKeyRef.current = null;
      navigate('/reaksiyalar/qoidalar', { replace: true });
    }
  }, [ruleId, reactions.globalDelaySeconds, reactions.rules, telegramEmojis, navigate]);

  if (tab && tab !== 'qoidalar' && tab !== 'hodisalar' && tab !== 'sozlamalar') {
    return <Navigate to="/reaksiyalar/qoidalar" replace />;
  }

  const handleToggleMaster = async (enabled: boolean) => {
    setSaving(true);
    try {
      await onSave(
        { ...reactions, enabled },
        enabled ? 'Reaksiyalar moduli yoqildi.' : 'Reaksiyalar moduli o‘chirildi.'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleSaveTiming = async () => {
    setSaving(true);
    try {
      await onSave(
        { ...reactions, ...timingDraft },
        'Vaqt va sokin soatlar saqlandi.'
      );
    } finally {
      setSaving(false);
    }
  };

  const saveRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingRule) return;
    const err = validateRule(editingRule);
    if (err) {
      setFormError(err);
      return;
    }
    setFormError(null);
    const cleaned: ReactionRule = {
      ...editingRule,
      triggerText: editingRule.triggerText.trim(),
      emoji: editingRule.emoji.trim(),
      replyText: editingRule.replyText.trim(),
    };
    const nextRules = isNewRoute
      ? [cleaned, ...reactions.rules]
      : reactions.rules.map((r) => (r.id === cleaned.id ? cleaned : r));

    setSaving(true);
    try {
      const ok = await onSave(
        { ...reactions, rules: nextRules },
        isNewRoute ? 'Yangi reaksiya qoidasi qo‘shildi.' : 'Reaksiya qoidasi yangilandi.'
      );
      if (ok) {
        navigate('/reaksiyalar/qoidalar');
      }
    } finally {
      setSaving(false);
    }
  };

  const toggleRule = async (id: string, enabled: boolean) => {
    setBusyRuleId(id);
    try {
      const nextRules = reactions.rules.map((r) =>
        r.id === id ? { ...r, enabled } : r
      );
      await onSave(
        { ...reactions, rules: nextRules },
        enabled ? 'Qoida yoqildi.' : 'Qoida o‘chirildi.'
      );
    } finally {
      setBusyRuleId(null);
    }
  };

  const deleteRule = async (id: string) => {
    setBusyRuleId(id);
    try {
      const nextRules = reactions.rules.filter((r) => r.id !== id);
      await onSave({ ...reactions, rules: nextRules }, 'Qoida o‘chirildi.');
    } finally {
      setBusyRuleId(null);
    }
  };

  const liveMatch = editingRule ? testRuleMatch(editingRule, testSample) : null;
  const activeRulesCount = reactions.rules.filter((r) => r.enabled).length;

  return (
    <div className="view-enter space-y-6">
      <SectionHeader
        title="Reaksiyalar"
        description="Telegramdan olingan haqiqiy reaksiya emojilari, avtomatik qoidalar va jonli hodisalar."
        actions={
          <>
            {onSyncTelegram ? (
              <button
                type="button"
                onClick={onSyncTelegram}
                disabled={syncingTelegram || saving}
                className="inline-flex items-center gap-2 rounded-xl border border-cyan-500/35 bg-cyan-500/10 px-4 py-2.5 text-sm font-medium text-cyan-200 transition-colors hover:border-cyan-400/60 hover:bg-cyan-500/15 disabled:opacity-60 whitespace-nowrap"
              >
                {syncingTelegram ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <DownloadCloud className="h-4 w-4" />
                )}
                <span>Telegramdan yuklash</span>
              </button>
            ) : null}
            {onRefresh ? (
              <button
                type="button"
                onClick={onRefresh}
                disabled={refreshing || saving}
                className="inline-flex items-center gap-2 rounded-xl border border-slate-700/80 bg-slate-900/60 px-4 py-2.5 text-sm font-medium text-slate-200 transition-colors hover:border-cyan-400/40 hover:text-cyan-200 disabled:opacity-60 whitespace-nowrap"
              >
                {refreshing ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <RefreshCw className="h-4 w-4" />
                )}
                <span>Yangilash</span>
              </button>
            ) : null}
            <NavLink
              to="/reaksiyalar/qoidalar/yangi"
              className="btn-neon inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-semibold text-white whitespace-nowrap"
            >
              <Plus className="h-4 w-4" />
              <span>Qoida qo‘shish</span>
            </NavLink>
          </>
        }
      />

      {/* Master toggle bar */}
      <div className="glass-panel flex flex-wrap items-center justify-between gap-4 rounded-2xl px-6 py-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2.5">
            <h2 className="font-display text-base font-semibold text-slate-50">
              Reaksiyalar moduli
            </h2>
            <span
              className={`text-xs font-medium ${
                reactions.enabled ? 'text-emerald-300' : 'text-slate-400'
              }`}
            >
              {reactions.enabled ? 'Faol' : 'To‘xtatilgan'}
            </span>
          </div>
          <p className="mt-0.5 text-xs text-slate-400">
            {reactions.enabled
              ? `${activeRulesCount} / ${reactions.rules.length} ta qoida · ${telegramEmojis.length} ta Telegram emoji · ${reactionMemory.length} ta hodisa`
              : 'O‘chirilgan — barcha avtomatik emoji va matnli reaksiyalar vaqtincha to‘xtatilgan.'}
          </p>
        </div>
        <div className="flex items-center gap-3">
          {saving ? <Loader2 className="h-4 w-4 animate-spin text-cyan-300" /> : null}
          <ToggleSwitch
            checked={reactions.enabled}
            onChange={(checked) => {
              void handleToggleMaster(checked);
            }}
            label="Reaksiyalar modulini yoqish yoki o‘chirish"
          />
        </div>
      </div>

      {/* Routed sub-tabs */}
      <div className="inline-flex flex-wrap gap-1 rounded-xl bg-slate-950/75 p-1 ring-1 ring-slate-800/80">
        <NavLink
          to="/reaksiyalar/qoidalar"
          className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition-colors whitespace-nowrap ${
            activeTab === 'qoidalar'
              ? 'bg-gradient-to-r from-cyan-500/20 to-purple-500/18 text-cyan-200 ring-1 ring-cyan-400/35'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <ListChecks className="h-4 w-4" />
          <span>Qoidalar ({reactions.rules.length})</span>
        </NavLink>
        <NavLink
          to="/reaksiyalar/hodisalar"
          className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition-colors whitespace-nowrap ${
            activeTab === 'hodisalar'
              ? 'bg-gradient-to-r from-cyan-500/20 to-purple-500/18 text-cyan-200 ring-1 ring-cyan-400/35'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <Activity className="h-4 w-4" />
          <span>Hodisalar ({reactionMemory.length})</span>
        </NavLink>
        <NavLink
          to="/reaksiyalar/sozlamalar"
          className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition-colors whitespace-nowrap ${
            activeTab === 'sozlamalar'
              ? 'bg-gradient-to-r from-cyan-500/20 to-purple-500/18 text-cyan-200 ring-1 ring-cyan-400/35'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <Sliders className="h-4 w-4" />
          <span>Vaqt va sokin soatlar</span>
        </NavLink>
      </div>

      {activeTab === 'hodisalar' ? (
        <div className="glass-panel rounded-2xl p-6">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-lg font-semibold text-slate-50">
                Jonli reaksiya hodisalari
              </h2>
              <p className="text-xs text-slate-400">
                Telegram chat va guruhlardan kelgan hamda agent yuborgan barcha reaksiyalar tarixi.
              </p>
            </div>
            <span className="text-xs text-slate-400 tabular-nums">
              {reactionMemory.length} ta hodisa
            </span>
          </div>

          {reactionMemory.length === 0 ? (
            <div className="py-12 text-center text-sm text-slate-400">
              Hozircha Telegramdan birorta reaksiya hodisasi qayd etilmagan.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[680px] text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-800/80 text-xs font-medium text-slate-400">
                    <th className="pb-3 pr-4">Chat va foydalanuvchi</th>
                    <th className="pb-3 pr-4">Xabar / Sabab</th>
                    <th className="pb-3 pr-4">Reaksiya / Izoh</th>
                    <th className="pb-3 text-right">Vaqt</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {reactionMemory.map((rec) => (
                    <tr
                      key={rec.id}
                      className="transition-colors hover:bg-white/[0.025]"
                    >
                      <td className="py-3.5 pr-4">
                        <p className="font-medium text-slate-100">{rec.chatTitle}</p>
                        <p className="text-xs text-slate-500">{rec.senderName}</p>
                      </td>
                      <td className="py-3.5 pr-4 text-xs text-slate-300">
                        {rec.triggerMessage}
                      </td>
                      <td className="py-3.5 pr-4 text-xs text-slate-300">
                        <span className="mr-2 align-middle text-base">
                          {rec.reactionApplied}
                        </span>
                        <span className="text-slate-400">
                          {rec.replySent || 'Faqat emoji'}
                        </span>
                      </td>
                      <td className="py-3.5 text-right font-mono text-xs text-slate-400 tabular-nums">
                        {rec.timestamp}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : activeTab === 'sozlamalar' ? (
        <div className="glass-panel space-y-6 rounded-2xl p-6">
          <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
            <div>
              <div className="mb-2 flex items-center justify-between text-sm">
                <span className="text-slate-300">Standart kutish vaqti</span>
                <span className="font-mono font-semibold text-cyan-300 tabular-nums">
                  {timingDraft.globalDelaySeconds === 0
                    ? 'Darhol (0s)'
                    : `${timingDraft.globalDelaySeconds} soniya`}
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={15}
                step={0.5}
                value={timingDraft.globalDelaySeconds}
                onChange={(e) =>
                  setTimingDraft({
                    ...timingDraft,
                    globalDelaySeconds: Number(e.target.value),
                  })
                }
                className="neon-range"
              />
              <p className="mt-1.5 text-[11px] text-slate-500">
                Yangi qoidalar uchun boshlang‘ich kutish vaqti.
              </p>
            </div>

            <div>
              <div className="mb-2 flex items-center justify-between text-sm">
                <span className="text-slate-300">Takrorlash oralig‘i</span>
                <span className="font-mono font-semibold text-purple-300 tabular-nums">
                  {timingDraft.cooldownSeconds} soniya
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={60}
                step={1}
                value={timingDraft.cooldownSeconds}
                onChange={(e) =>
                  setTimingDraft({
                    ...timingDraft,
                    cooldownSeconds: Number(e.target.value),
                  })
                }
                className="neon-range"
              />
              <p className="mt-1.5 text-[11px] text-slate-500">
                Bitta chatda ketma-ket reaksiyalar orasidagi minimal pauza.
              </p>
            </div>

            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-sm text-slate-300">Tungi sokin soatlar</span>
                <ToggleSwitch
                  checked={timingDraft.quietHoursEnabled}
                  onChange={(checked) =>
                    setTimingDraft({ ...timingDraft, quietHoursEnabled: checked })
                  }
                  label="Tungi sokin soatlar"
                />
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="time"
                  value={timingDraft.quietStart}
                  disabled={!timingDraft.quietHoursEnabled}
                  onChange={(e) =>
                    setTimingDraft({ ...timingDraft, quietStart: e.target.value })
                  }
                  className="glass-input w-full rounded-lg px-2.5 py-1.5 font-mono text-xs text-slate-200 disabled:opacity-45"
                />
                <span className="text-xs text-slate-500">—</span>
                <input
                  type="time"
                  value={timingDraft.quietEnd}
                  disabled={!timingDraft.quietHoursEnabled}
                  onChange={(e) =>
                    setTimingDraft({ ...timingDraft, quietEnd: e.target.value })
                  }
                  className="glass-input w-full rounded-lg px-2.5 py-1.5 font-mono text-xs text-slate-200 disabled:opacity-45"
                />
              </div>
              <p className="text-[11px] text-slate-500">
                Toshkent vaqti bo‘yicha (UTC+5).
              </p>
            </div>
          </div>

          <div className="flex items-center justify-end gap-3 border-t border-slate-800/70 pt-4">
            {timingDirty ? (
              <span className="text-xs text-amber-300">Saqlanmagan o‘zgarishlar bor</span>
            ) : (
              <span className="text-xs text-slate-500">Barchasi saqlangan</span>
            )}
            <button
              type="button"
              disabled={!timingDirty || saving}
              onClick={() => {
                void handleSaveTiming();
              }}
              className="btn-neon inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
            >
              {saving ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Save className="h-4 w-4" />
              )}
              <span>Saqlash</span>
            </button>
          </div>
        </div>
      ) : (
        <div className="glass-panel rounded-2xl p-6">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="font-display text-lg font-semibold text-slate-50">
              Reaksiya qoidalari
            </h2>
            <span className="text-xs text-slate-400 tabular-nums">
              {activeRulesCount} / {reactions.rules.length} faol
            </span>
          </div>

          <p className="mb-4 text-xs text-slate-400">
            Matn, stiker (masalan: <span className="font-mono text-slate-300">stiker</span> yoki emoji), ovozli xabar (<span className="font-mono text-slate-300">ovozli xabar</span>) va GIF (<span className="font-mono text-slate-300">gif</span>) bo‘yicha ham qoida qo‘shishingiz mumkin.
          </p>

          {reactions.rules.length === 0 ? (
            <div className="py-12 text-center">
              <p className="text-sm text-slate-400">
                Hozircha birorta reaksiya qoidasi yaratilmagan.
              </p>
              <NavLink
                to="/reaksiyalar/qoidalar/yangi"
                className="btn-neon mt-4 inline-block rounded-xl px-4 py-2 text-sm font-semibold text-white"
              >
                Birinchi qoidani qo‘shish
              </NavLink>
            </div>
          ) : (
            <div className="divide-y divide-slate-800/70">
              {reactions.rules.map((rule) => {
                const isBusy = busyRuleId === rule.id;
                return (
                  <div
                    key={rule.id}
                    className={`flex flex-col gap-4 py-4 transition-opacity first:pt-1 last:pb-1 sm:flex-row sm:items-center sm:justify-between ${
                      reactions.enabled && rule.enabled ? 'opacity-100' : 'opacity-60'
                    }`}
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2 text-sm">
                        <span className="font-semibold text-slate-100">
                          “{rule.triggerText}”
                        </span>
                        <span aria-hidden="true" className="text-slate-600">
                          ·
                        </span>
                        <span className="text-xs text-slate-400">
                          {rule.matchMode === 'exact'
                            ? 'Aniq moslik'
                            : rule.matchMode === 'regex'
                            ? 'Regex'
                            : 'Matn ichida'}
                        </span>
                        <span aria-hidden="true" className="text-slate-600">
                          ·
                        </span>
                        <span className="inline-flex items-center gap-1 font-mono text-xs text-cyan-300 tabular-nums">
                          <Clock className="h-3 w-3" />
                          {rule.delaySeconds === 0 ? 'Darhol' : `${rule.delaySeconds}s kutish`}
                        </span>
                      </div>

                      <p className="text-xs text-slate-400">
                        {rule.responseType !== 'text' && rule.emoji ? (
                          <span className="mr-2 align-middle text-base">
                            {rule.emoji}
                          </span>
                        ) : null}
                        {rule.responseType === 'emoji'
                          ? 'Faqat emoji reaksiyasi yuboriladi'
                          : rule.replyText
                          ? rule.replyText
                          : 'Xabar matni kiritilmagan'}
                      </p>
                    </div>

                    <div className="flex shrink-0 items-center gap-2.5">
                      {isBusy ? (
                        <Loader2 className="h-4 w-4 animate-spin text-cyan-300" />
                      ) : null}
                      <NavLink
                        to={`/reaksiyalar/qoidalar/${encodeURIComponent(rule.id)}`}
                        aria-label="Qoidani tahrirlash"
                        className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-white/5 hover:text-cyan-200"
                      >
                        <Edit3 className="h-4 w-4" />
                      </NavLink>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => {
                          void deleteRule(rule.id);
                        }}
                        aria-label="Qoidani o‘chirish"
                        className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-rose-500/10 hover:text-rose-300 disabled:opacity-50"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                      <ToggleSwitch
                        checked={rule.enabled}
                        onChange={(checked) => {
                          void toggleRule(rule.id, checked);
                        }}
                        label={`${rule.triggerText} qoidasini yoqish`}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Routed Add/Edit modal */}
      <ModalShell
        open={isModalOpen && Boolean(editingRule)}
        onClose={() => navigate('/reaksiyalar/qoidalar')}
        title={isNewRoute ? 'Yangi reaksiya qoidasi' : 'Qoidani tahrirlash'}
        description="Trigger so‘z (yoki stiker, ovozli xabar, gif), Telegram emoji va javob matnini kiriting."
      >
        {editingRule ? (
          <form onSubmit={(e) => void saveRule(e)} className="space-y-4">
            {formError ? (
              <div className="flex items-start gap-2 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{formError}</span>
              </div>
            ) : null}

            <label className="block">
              <span className="mb-1.5 block text-sm font-medium text-slate-300">
                Trigger matn
              </span>
              <input
                type="text"
                required
                value={editingRule.triggerText}
                onChange={(e) => {
                  setFormError(null);
                  setEditingRule({ ...editingRule, triggerText: e.target.value });
                }}
                placeholder={
                  editingRule.matchMode === 'regex'
                    ? 'Masalan: (salom|assalom)'
                    : 'Masalan: rahmat, stiker, ovozli xabar, gif'
                }
                className="glass-input w-full rounded-xl px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-500"
              />
            </label>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <label className="block">
                <span className="mb-1.5 block text-sm font-medium text-slate-300">
                  Javob turi
                </span>
                <select
                  value={editingRule.responseType}
                  onChange={(e) => {
                    setFormError(null);
                    setEditingRule({
                      ...editingRule,
                      responseType: e.target.value as ReactionRule['responseType'],
                    });
                  }}
                  className="glass-input w-full rounded-xl px-3 py-2.5 text-sm text-slate-100"
                >
                  <option value="both" className="bg-slate-950">
                    Emoji va xabar
                  </option>
                  <option value="text" className="bg-slate-950">
                    Faqat xabar
                  </option>
                  <option value="emoji" className="bg-slate-950">
                    Faqat emoji
                  </option>
                </select>
              </label>

              <label className="block">
                <span className="mb-1.5 block text-sm font-medium text-slate-300">
                  Moslik usuli
                </span>
                <select
                  value={editingRule.matchMode}
                  onChange={(e) => {
                    setFormError(null);
                    setEditingRule({
                      ...editingRule,
                      matchMode: e.target.value as ReactionRule['matchMode'],
                    });
                  }}
                  className="glass-input w-full rounded-xl px-3 py-2.5 text-sm text-slate-100"
                >
                  <option value="contains" className="bg-slate-950">
                    Matn ichida
                  </option>
                  <option value="exact" className="bg-slate-950">
                    Aniq moslik
                  </option>
                  <option value="regex" className="bg-slate-950">
                    Regex
                  </option>
                </select>
              </label>
            </div>

            {editingRule.responseType !== 'text' ? (
              <div>
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <span className="text-sm font-medium text-slate-300">
                    Telegram emojilari ({telegramEmojis.length})
                  </span>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={editingRule.emoji}
                      onChange={(e) => {
                        setFormError(null);
                        setEditingRule({
                          ...editingRule,
                          emoji: e.target.value.slice(0, 8),
                        });
                      }}
                      placeholder="Emoji"
                      aria-label="Emoji kiritish"
                      className="glass-input w-20 rounded-lg px-2 py-1 text-center text-sm text-slate-100 placeholder:text-xs placeholder:text-slate-500"
                    />
                    {onSyncTelegram ? (
                      <button
                        type="button"
                        disabled={syncingTelegram}
                        onClick={onSyncTelegram}
                        className="rounded-lg border border-cyan-500/35 bg-cyan-500/10 px-2.5 py-1 text-xs font-medium text-cyan-200 hover:bg-cyan-500/20 disabled:opacity-50"
                      >
                        {syncingTelegram ? 'Yuklanmoqda...' : 'Yangilash'}
                      </button>
                    ) : null}
                  </div>
                </div>
                {telegramEmojis.length > 0 ? (
                  <div className="flex max-h-36 flex-wrap gap-1.5 overflow-y-auto rounded-xl border border-slate-800/80 bg-slate-950/50 p-2">
                    {telegramEmojis.map((em) => (
                      <button
                        key={em}
                        type="button"
                        onClick={() => {
                          setFormError(null);
                          setEditingRule({ ...editingRule, emoji: em });
                        }}
                        className={`flex h-9 w-9 items-center justify-center rounded-lg text-lg transition-all ${
                          editingRule.emoji === em
                            ? 'bg-cyan-500/25 ring-1 ring-cyan-400'
                            : 'bg-slate-900/75 hover:bg-slate-800'
                        }`}
                      >
                        {em}
                      </button>
                    ))}
                  </div>
                ) : (
                  <div className="rounded-xl border border-slate-800/80 bg-slate-950/50 px-3.5 py-3 text-xs text-slate-400">
                    Telegramdan emojilar hali yuklanmagan. Yuqoridagi «Yangilash» tugmasini bosing yoki emojini qo‘lda kiriting.
                  </div>
                )}
              </div>
            ) : null}

            {editingRule.responseType !== 'emoji' ? (
              <label className="block">
                <span className="mb-1.5 block text-sm font-medium text-slate-300">
                  Xabar matni
                </span>
                <textarea
                  rows={3}
                  value={editingRule.replyText}
                  onChange={(e) => {
                    setFormError(null);
                    setEditingRule({ ...editingRule, replyText: e.target.value });
                  }}
                  placeholder="Foydalanuvchiga yuboriladigan javob..."
                  className="glass-input w-full resize-none rounded-xl px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-500"
                />
              </label>
            ) : null}

            <div>
              <div className="mb-2 flex items-center justify-between text-sm">
                <span className="text-slate-300">Kutish vaqti</span>
                <span className="font-mono font-semibold text-cyan-300 tabular-nums">
                  {editingRule.delaySeconds === 0
                    ? 'Darhol (0s)'
                    : `${editingRule.delaySeconds} soniya`}
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={15}
                step={0.5}
                value={editingRule.delaySeconds}
                onChange={(e) =>
                  setEditingRule({
                    ...editingRule,
                    delaySeconds: Number(e.target.value),
                  })
                }
                className="neon-range"
              />
            </div>

            <div className="rounded-xl border border-slate-800/80 bg-slate-950/50 p-3">
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-slate-400">
                  Sinov xabari (ixtiyoriy)
                </span>
                {liveMatch !== null ? (
                  <span
                    className={`inline-flex items-center gap-1 text-xs font-medium ${
                      liveMatch ? 'text-emerald-300' : 'text-slate-400'
                    }`}
                  >
                    {liveMatch ? (
                      <CheckCircle2 className="h-3.5 w-3.5" />
                    ) : (
                      <AlertCircle className="h-3.5 w-3.5" />
                    )}
                    {liveMatch ? 'Mos keladi' : 'Mos kelmaydi'}
                  </span>
                ) : null}
              </div>
              <input
                type="text"
                value={testSample}
                onChange={(e) => setTestSample(e.target.value)}
                placeholder="Xabar matnini yozib tekshiring..."
                className="glass-input w-full rounded-lg px-3 py-1.5 text-xs text-slate-100 placeholder:text-slate-500"
              />
            </div>

            <div className="flex justify-end gap-2.5 pt-2">
              <button
                type="button"
                disabled={saving}
                onClick={() => navigate('/reaksiyalar/qoidalar')}
                className="rounded-xl px-4 py-2.5 text-sm font-medium text-slate-400 hover:text-slate-100 disabled:opacity-50"
              >
                Bekor qilish
              </button>
              <button
                type="submit"
                disabled={saving}
                className="btn-neon inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-60"
              >
                {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                <span>{isNewRoute ? 'Qo‘shish' : 'Saqlash'}</span>
              </button>
            </div>
          </form>
        ) : null}
      </ModalShell>
    </div>
  );
}
