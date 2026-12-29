import React, { useEffect, useState } from 'react';
import {
  NavLink,
  useNavigate,
  useParams,
  useSearchParams,
  Navigate,
} from 'react-router-dom';
import {
  Plus,
  Search,
  Save,
  Trash2,
  X,
  Users,
  Shield,
  RefreshCw,
  Loader2,
} from 'lucide-react';
import type { GroupSettings, MentionRule, TelegramGroup } from '../types';
import { SectionHeader, ToggleSwitch, ModalShell } from '../components/ui/Controls';

const MENTION_RULES: Array<{
  id: MentionRule;
  label: string;
  desc: string;
}> = [
  {
    id: 'mention_only',
    label: 'Faqat @mention',
    desc: 'Userbot faqat @username bilan chaqirilganda javob beradi.',
  },
  {
    id: 'mention_or_reply',
    label: '@mention va reply',
    desc: 'Chaqirilganda yoki xabariga reply qilinganda javob beradi.',
  },
  {
    id: 'keywords',
    label: 'Kalit so‘zlar',
    desc: 'Belgilangan so‘zlar qatnashgan xabarlarga javob beradi.',
  },
  {
    id: 'all_messages',
    label: 'Barcha xabarlar',
    desc: 'Guruhdagi har bir xabarni kuzatib, mos javob yuboradi.',
  },
];

export function GroupsView({
  groups,
  syncing = false,
  onSyncTelegram,
  onSave,
}: {
  groups: GroupSettings;
  syncing?: boolean;
  onSyncTelegram?: () => void;
  onSave: (next: GroupSettings) => void;
}) {
  const navigate = useNavigate();
  const { tab } = useParams<{ tab?: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const search = searchParams.get('q') || '';

  const isAddRoute = tab === 'yangi';
  const activeTab: 'royxat' | 'qoidalar' =
    tab === 'qoidalar' ? 'qoidalar' : 'royxat';

  const [draft, setDraft] = useState<GroupSettings>(groups);
  const [kwInput, setKwInput] = useState('');
  const [newTitle, setNewTitle] = useState('');
  const [newUsername, setNewUsername] = useState('');
  const [newOverride, setNewOverride] = useState<MentionRule | 'default'>('default');
  const groupsSig = JSON.stringify(groups);

  useEffect(() => {
    setDraft(groups);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [groupsSig]);

  if (tab && tab !== 'royxat' && tab !== 'qoidalar' && tab !== 'yangi') {
    return <Navigate to="/guruhlar/royxat" replace />;
  }

  const safeGroupList = Array.isArray(draft.groups) ? draft.groups : [];
  const safeKeywords = Array.isArray(draft.triggerKeywords) ? draft.triggerKeywords : [];

  const filteredGroups = safeGroupList.filter((g) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      (g.title || '').toLowerCase().includes(q) ||
      (g.username || '').toLowerCase().includes(q)
    );
  });

  const addKeyword = () => {
    const clean = kwInput.trim().toLowerCase();
    if (!clean || safeKeywords.includes(clean)) return;
    setDraft({
      ...draft,
      triggerKeywords: [...safeKeywords, clean],
    });
    setKwInput('');
  };

  const handleAddGroup = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;
    const item: TelegramGroup = {
      id: `grp-${Date.now()}`,
      title: newTitle.trim(),
      username: newUsername.trim() || 'Maxfiy guruh',
      enabled: true,
      mentionRuleOverride: newOverride,
      memberCount: 1,
      messagesHandled: 0,
      lastMessageAt: 'Yangi qo‘shildi',
    };
    setDraft({ ...draft, groups: [item, ...safeGroupList] });
    setNewTitle('');
    setNewUsername('');
    setNewOverride('default');
    navigate('/guruhlar/royxat');
  };

  return (
    <div className="view-enter space-y-6">
      <SectionHeader
        title="Guruhlar"
        description="Guruhlardagi ishlashni yoqish/o‘chirish, @mention qoidalarini tanlash va har bir guruhni alohida boshqarish."
        actions={
          <>
            {onSyncTelegram ? (
              <button
                type="button"
                onClick={onSyncTelegram}
                disabled={syncing}
                className="inline-flex items-center gap-2 rounded-xl border border-slate-700/80 bg-slate-900/60 px-4 py-2.5 text-sm font-medium text-slate-200 transition-colors hover:border-purple-400/45 hover:text-purple-200 disabled:opacity-60 whitespace-nowrap"
              >
                {syncing ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <RefreshCw className="h-4 w-4" />
                )}
                <span>Telegramdan yuklash</span>
              </button>
            ) : null}
            <NavLink
              to="/guruhlar/yangi"
              className="inline-flex items-center gap-2 rounded-xl border border-slate-700/80 bg-slate-900/60 px-4 py-2.5 text-sm font-medium text-slate-200 transition-colors hover:border-cyan-400/40 hover:text-cyan-200 whitespace-nowrap"
            >
              <Plus className="h-4 w-4" />
              <span>Guruh qo‘shish</span>
            </NavLink>
            <button
              type="button"
              onClick={() => onSave(draft)}
              className="btn-neon inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-semibold text-white whitespace-nowrap"
            >
              <Save className="h-4 w-4" />
              <span>Saqlash</span>
            </button>
          </>
        }
      />

      {/* Routed sub-tabs */}
      <div className="inline-flex flex-wrap gap-1 rounded-xl bg-slate-950/75 p-1 ring-1 ring-slate-800/80">
        <NavLink
          to="/guruhlar/royxat"
          className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition-colors whitespace-nowrap ${
            activeTab === 'royxat'
              ? 'bg-gradient-to-r from-cyan-500/20 to-purple-500/18 text-cyan-200 ring-1 ring-cyan-400/35'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <Users className="h-4 w-4" />
          <span>Guruhlar ro‘yxati</span>
        </NavLink>
        <NavLink
          to="/guruhlar/qoidalar"
          className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition-colors whitespace-nowrap ${
            activeTab === 'qoidalar'
              ? 'bg-gradient-to-r from-cyan-500/20 to-purple-500/18 text-cyan-200 ring-1 ring-cyan-400/35'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <Shield className="h-4 w-4" />
          <span>@mention qoidalari</span>
        </NavLink>
      </div>

      {activeTab === 'qoidalar' ? (
        <div className="glass-panel space-y-6 rounded-2xl p-6">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800/70 pb-5">
            <div>
              <h2 className="font-display text-lg font-semibold text-slate-50">
                Guruh rejimi
              </h2>
              <p className="text-xs text-slate-400">
                Umumiy kalit o‘chirilsa, userbot faqat shaxsiy chatlarda ishlaydi.
              </p>
            </div>
            <div className="flex items-center gap-3">
              <span className="text-sm font-medium text-slate-300">
                {draft.enabled ? 'Yoqilgan' : 'O‘chirilgan'}
              </span>
              <ToggleSwitch
                checked={draft.enabled}
                onChange={(checked) => setDraft({ ...draft, enabled: checked })}
                label="Guruh rejimini yoqish yoki o‘chirish"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800/70 pb-5">
            <div>
              <h3 className="text-sm font-semibold text-slate-100">
                Maxfiy (private) guruhlarda ham javob berish
              </h3>
              <p className="text-xs text-slate-400">
                Yoqilsa, usernamesiz barcha maxfiy guruh va superguruhlarda ham avtomatik javob beradi.
              </p>
            </div>
            <div className="flex items-center gap-3">
              <span className="text-sm font-medium text-slate-300">
                {draft.replyInPrivateGroups !== false ? 'Yoqilgan' : 'O‘chirilgan'}
              </span>
              <ToggleSwitch
                checked={draft.replyInPrivateGroups !== false}
                onChange={(checked) =>
                  setDraft({ ...draft, replyInPrivateGroups: checked })
                }
                label="Maxfiy guruhlarda ham javob berish"
              />
            </div>
          </div>

          <div>
            <span className="mb-3 block text-sm font-medium text-slate-200">
              Standart @mention qoidasi
            </span>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
              {MENTION_RULES.map((rule) => {
                const active = draft.defaultMentionRule === rule.id;
                return (
                  <button
                    key={rule.id}
                    type="button"
                    onClick={() =>
                      setDraft({ ...draft, defaultMentionRule: rule.id })
                    }
                    className={`rounded-xl p-4 text-left transition-all duration-150 ${
                      active
                        ? 'bg-gradient-to-br from-cyan-500/18 to-purple-500/14 ring-1 ring-cyan-400/45'
                        : 'bg-slate-950/55 ring-1 ring-slate-800/80 hover:ring-slate-700'
                    }`}
                  >
                    <p
                      className={`text-sm font-semibold ${
                        active ? 'text-cyan-200' : 'text-slate-100'
                      }`}
                    >
                      {rule.label}
                    </p>
                    <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
                      {rule.desc}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-6 border-t border-slate-800/70 pt-5 lg:grid-cols-2">
            <div>
              <span className="mb-2 block text-sm font-medium text-slate-300">
                Trigger kalit so‘zlari
              </span>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={kwInput}
                  onChange={(e) => setKwInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      addKeyword();
                    }
                  }}
                  placeholder="Masalan: agent"
                  className="glass-input flex-1 rounded-xl px-3.5 py-2 text-sm text-slate-100 placeholder:text-slate-500"
                />
                <button
                  type="button"
                  onClick={addKeyword}
                  className="rounded-xl border border-cyan-400/35 bg-cyan-500/12 px-4 py-2 text-sm font-medium text-cyan-200 hover:bg-cyan-500/20"
                >
                  Qo‘shish
                </button>
              </div>
              <div className="mt-2.5 flex flex-wrap gap-2">
                {safeKeywords.map((kw) => (
                  <button
                    key={kw}
                    type="button"
                    onClick={() =>
                      setDraft({
                        ...draft,
                        triggerKeywords: safeKeywords.filter((k) => k !== kw),
                      })
                    }
                    className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900/80 px-2.5 py-1 text-xs text-slate-200 ring-1 ring-slate-700/70 hover:text-rose-200 hover:ring-rose-400/40"
                  >
                    <span>{kw}</span>
                    <X className="h-3 w-3" />
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-4">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <p className="text-sm font-medium text-slate-200">
                    Boshqa botlarni e’tiborsiz qoldirish
                  </p>
                  <p className="text-xs text-slate-500">
                    Botlar orasida cheksiz javob zanjirini oldini oladi.
                  </p>
                </div>
                <ToggleSwitch
                  checked={draft.ignoreBots}
                  onChange={(checked) =>
                    setDraft({ ...draft, ignoreBots: checked })
                  }
                  label="Botlarni e’tiborsiz qoldirish"
                />
              </div>
              <div>
                <div className="mb-1.5 flex items-center justify-between text-sm">
                  <span className="text-slate-300">Daqiqasiga maksimal javob</span>
                  <span className="font-mono font-semibold text-purple-300 tabular-nums">
                    {draft.maxReplyPerMinute} ta
                  </span>
                </div>
                <input
                  type="range"
                  min={1}
                  max={20}
                  value={draft.maxReplyPerMinute}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      maxReplyPerMinute: Number(e.target.value),
                    })
                  }
                  className="neon-range"
                />
              </div>
            </div>
          </div>
        </div>
      ) : (
        <div className="glass-panel rounded-2xl p-6">
          <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="font-display text-lg font-semibold text-slate-50">
                Guruhlar ro‘yxati
              </h2>
              <p className="text-xs text-slate-400 tabular-nums">
                {safeGroupList.filter((g) => g.enabled).length} / {safeGroupList.length} ta guruh faol · Maxfiy guruhlar:{' '}
                {draft.replyInPrivateGroups !== false ? 'yoqilgan' : 'o‘chirilgan'}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {safeGroupList.some(
                (g) => (!g.username || g.username === 'Maxfiy guruh') && !g.enabled
              ) ? (
                <button
                  type="button"
                  onClick={() => {
                    const next: GroupSettings = {
                      ...draft,
                      replyInPrivateGroups: true,
                      groups: safeGroupList.map((g) =>
                        !g.username || g.username === 'Maxfiy guruh'
                          ? { ...g, enabled: true }
                          : g
                      ),
                    };
                    setDraft(next);
                    onSave(next);
                  }}
                  className="rounded-xl border border-emerald-400/35 bg-emerald-500/12 px-3.5 py-2 text-xs font-medium text-emerald-200 hover:bg-emerald-500/20 whitespace-nowrap"
                >
                  Maxfiy guruhlarni yoqish
                </button>
              ) : null}
            <div className="relative w-full sm:w-72">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-500" />
              <input
                type="search"
                value={search}
                onChange={(e) => {
                  const val = e.target.value;
                  if (val) {
                    setSearchParams({ q: val }, { replace: true });
                  } else {
                    setSearchParams({}, { replace: true });
                  }
                }}
                placeholder="Guruh nomi yoki @username..."
                className="glass-input w-full rounded-xl py-2 pr-3 pl-9 text-sm text-slate-100 placeholder:text-slate-500"
              />
            </div>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[680px] text-left text-sm">
              <thead>
                <tr className="border-b border-slate-800/80 text-xs font-medium text-slate-400">
                  <th className="pb-3 pr-4">Guruh</th>
                  <th className="pb-3 pr-4">@mention qoidasi</th>
                  <th className="pb-3 pr-4 text-right">A’zolar</th>
                  <th className="pb-3 pr-4 text-right">Javoblar</th>
                  <th className="pb-3 pr-4">Oxirgi xabar</th>
                  <th className="pb-3 text-right">Holat</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {filteredGroups.map((g) => (
                  <tr
                    key={g.id}
                    className="transition-colors hover:bg-white/[0.025]"
                  >
                    <td className="py-3.5 pr-4">
                      <p className="font-medium text-slate-100">{g.title}</p>
                      <p className="text-xs text-slate-500">{g.username}</p>
                    </td>
                    <td className="py-3.5 pr-4">
                      <select
                        value={g.mentionRuleOverride || 'default'}
                        onChange={(e) =>
                          setDraft({
                            ...draft,
                            groups: safeGroupList.map((item) =>
                              item.id === g.id
                                ? {
                                    ...item,
                                    mentionRuleOverride: e.target
                                      .value as MentionRule | 'default',
                                  }
                                : item
                            ),
                          })
                        }
                        className="glass-input rounded-lg px-2.5 py-1.5 text-xs text-slate-200"
                      >
                        <option value="default" className="bg-slate-950">
                          Standart qoida
                        </option>
                        <option value="mention_only" className="bg-slate-950">
                          Faqat @mention
                        </option>
                        <option value="mention_or_reply" className="bg-slate-950">
                          @mention va reply
                        </option>
                        <option value="keywords" className="bg-slate-950">
                          Kalit so‘zlar
                        </option>
                        <option value="all_messages" className="bg-slate-950">
                          Barcha xabarlar
                        </option>
                      </select>
                    </td>
                    <td className="py-3.5 pr-4 text-right font-mono text-xs text-slate-300 tabular-nums">
                      {(Number(g.memberCount) || 0).toLocaleString('uz-UZ')}
                    </td>
                    <td className="py-3.5 pr-4 text-right font-mono text-xs text-cyan-300 tabular-nums">
                      {(Number(g.messagesHandled) || 0).toLocaleString('uz-UZ')}
                    </td>
                    <td className="py-3.5 pr-4 text-xs text-slate-400">
                      {g.lastMessageAt || '—'}
                    </td>
                    <td className="py-3.5 text-right">
                      <div className="inline-flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            setDraft({
                              ...draft,
                              groups: safeGroupList.filter((x) => x.id !== g.id),
                            })
                          }
                          aria-label={`${g.title || 'Guruh'} guruhini o‘chirish`}
                          className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-rose-500/10 hover:text-rose-300"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                        <ToggleSwitch
                          checked={Boolean(g.enabled)}
                          onChange={(checked) =>
                            setDraft({
                              ...draft,
                              groups: safeGroupList.map((item) =>
                                item.id === g.id
                                  ? { ...item, enabled: checked }
                                  : item
                              ),
                            })
                          }
                          label={`${g.title || 'Guruh'} holati`}
                        />
                      </div>
                    </td>
                  </tr>
                ))}
                {filteredGroups.length === 0 ? (
                  <tr>
                    <td
                      colSpan={6}
                      className="py-10 text-center text-sm text-slate-500"
                    >
                      Qidiruv bo‘yicha guruh topilmadi.
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Routed Add Group modal (/guruhlar/yangi) */}
      <ModalShell
        open={isAddRoute}
        onClose={() => navigate('/guruhlar/royxat')}
        title="Yangi guruh qo‘shish"
        description="Guruh nomi yoki username/ID ma’lumotlarini kiriting."
      >
        <form onSubmit={handleAddGroup} className="space-y-4">
          <label className="block">
            <span className="mb-1.5 block text-sm font-medium text-slate-300">
              Guruh nomi
            </span>
            <input
              type="text"
              required
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder="Masalan: Uzbekistan AI Devs"
              className="glass-input w-full rounded-xl px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-500"
            />
          </label>
          <label className="block">
            <span className="mb-1.5 block text-sm font-medium text-slate-300">
              @username yoki Chat ID
            </span>
            <input
              type="text"
              value={newUsername}
              onChange={(e) => setNewUsername(e.target.value)}
              placeholder="@guruh_nomi yoki -100..."
              className="glass-input w-full rounded-xl px-3.5 py-2.5 font-mono text-sm text-slate-100 placeholder:text-slate-500"
            />
          </label>
          <label className="block">
            <span className="mb-1.5 block text-sm font-medium text-slate-300">
              @mention qoidasi
            </span>
            <select
              value={newOverride}
              onChange={(e) =>
                setNewOverride(e.target.value as MentionRule | 'default')
              }
              className="glass-input w-full rounded-xl px-3.5 py-2.5 text-sm text-slate-100"
            >
              <option value="default" className="bg-slate-950">
                Standart qoida
              </option>
              <option value="mention_only" className="bg-slate-950">
                Faqat @mention
              </option>
              <option value="mention_or_reply" className="bg-slate-950">
                @mention va reply
              </option>
              <option value="keywords" className="bg-slate-950">
                Kalit so‘zlar
              </option>
              <option value="all_messages" className="bg-slate-950">
                Barcha xabarlar
              </option>
            </select>
          </label>
          <div className="flex justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={() => navigate('/guruhlar/royxat')}
              className="rounded-xl px-4 py-2.5 text-sm font-medium text-slate-400 hover:text-slate-100"
            >
              Bekor qilish
            </button>
            <button
              type="submit"
              className="btn-neon rounded-xl px-5 py-2.5 text-sm font-semibold text-white"
            >
              Qo‘shish
            </button>
          </div>
        </form>
      </ModalShell>
    </div>
  );
}
