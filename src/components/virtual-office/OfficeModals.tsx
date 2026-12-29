import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  Activity,
  BarChart3,
  Check,
  CheckCircle2,
  ChevronUp,
  ClipboardCheck,
  Loader2,
  MessageSquare,
  Plus,
  RotateCcw,
  Send,
  Settings,
  Trash2,
  Users,
  Volume2,
  X,
} from 'lucide-react';
import type { AgentChatSnapshot } from '../../types';
import {
  AVATAR_POOL,
  EXTRA_SEAT_SLOTS,
  type ColleagueDialogue,
  type OfficeChatMessage,
  type OfficeNotification,
  type OfficeSettings,
  type OfficeTask,
  type SupportedLang,
  type VirtualEmployee,
} from './types';

const MODAL_BACKDROP =
  'fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-3 backdrop-blur-md sm:p-5';
const MODAL_CARD =
  'flex max-h-[86vh] w-full max-w-2xl flex-col overflow-hidden rounded-[24px] border border-blue-200/25 bg-[#0c142e]/92 text-slate-100 shadow-[0_24px_80px_-16px_rgba(0,0,0,0.9),inset_0_1px_0_rgba(255,255,255,0.14)]';

export function NotificationsPopover({
  open,
  notifications,
  onMarkAllRead,
  onClose,
}: {
  open: boolean;
  notifications: OfficeNotification[];
  onMarkAllRead: () => void;
  onClose: () => void;
}) {
  if (!open) return null;
  return (
    <div className="fixed top-20 right-5 z-40 w-[320px] max-w-[92vw] overflow-hidden rounded-[20px] border border-blue-200/25 bg-[#0d1633]/92 shadow-2xl backdrop-blur-xl">
      <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
        <p className="font-display text-sm font-semibold text-white">Bildirishnomalar</p>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onMarkAllRead}
            className="text-[11px] font-medium text-sky-300 hover:text-white"
          >
            O‘qildi
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>
      <div className="max-h-80 space-y-1.5 overflow-y-auto p-3">
        {notifications.length === 0 ? (
          <p className="py-6 text-center text-xs text-slate-400">Hozircha bildirishnoma yo‘q.</p>
        ) : (
          notifications.map((n) => (
            <div
              key={n.id}
              className={`rounded-xl border p-2.5 ${
                n.read
                  ? 'border-white/5 bg-white/[0.03]'
                  : 'border-blue-400/25 bg-blue-500/10'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold text-white">{n.title}</p>
                <span className="text-[10px] text-slate-400 tabular-nums">{n.timestamp}</span>
              </div>
              <p className="mt-1 text-[11px] text-slate-300">{n.detail}</p>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

export function HistoryChatModal({
  open,
  employees,
  activeEmployeeId,
  messages,
  colleagueLogs,
  sending,
  hasMore = false,
  loadingMore = false,
  onLoadEarlier,
  onSelectEmployee,
  onSendMessage,
  onSpeakMessage,
  onTriggerTeamChat,
  onClearEmployeeHistory,
  onClose,
}: {
  open: boolean;
  employees: VirtualEmployee[];
  activeEmployeeId: string;
  messages: OfficeChatMessage[];
  colleagueLogs: ColleagueDialogue[];
  sending: boolean;
  hasMore?: boolean;
  loadingMore?: boolean;
  onLoadEarlier?: (empId: string) => void;
  onSelectEmployee: (id: string) => void;
  onSendMessage: (empId: string, text: string) => void;
  onSpeakMessage: (empId: string, text: string) => void;
  onTriggerTeamChat: () => void;
  onClearEmployeeHistory: (empId: string) => void;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<'chat' | 'team'>('chat');
  const [draft, setDraft] = useState('');
  const listRef = useRef<HTMLDivElement | null>(null);
  const prependScrollRef = useRef<{ prevHeight: number; prevTop: number } | null>(null);
  const wasLoadingRef = useRef(false);

  const activeEmp = employees.find((e) => e.id === activeEmployeeId) ?? employees[0];
  const empMsgs = messages.filter((m) => m.employeeId === activeEmp?.id);

  // Restore scroll position cleanly when older messages are prepended
  useLayoutEffect(() => {
    const el = listRef.current;
    if (wasLoadingRef.current && !loadingMore && el && prependScrollRef.current) {
      const diff = el.scrollHeight - prependScrollRef.current.prevHeight;
      if (diff > 0) {
        el.scrollTop = prependScrollRef.current.prevTop + diff;
      }
      prependScrollRef.current = null;
    }
    wasLoadingRef.current = loadingMore;
  }, [loadingMore, empMsgs.length]);

  // Scroll to bottom once when opening modal or changing selected employee
  useEffect(() => {
    if (!open || tab !== 'chat') return;
    const el = listRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [open, tab, activeEmp?.id]);

  if (!open) return null;

  const triggerLoadEarlier = () => {
    if (!activeEmp || !hasMore || loadingMore || !onLoadEarlier) return;
    const el = listRef.current;
    if (el) {
      prependScrollRef.current = { prevHeight: el.scrollHeight, prevTop: el.scrollTop };
    }
    onLoadEarlier(activeEmp.id);
  };

  return (
    <div className={MODAL_BACKDROP} onClick={onClose}>
      <div className={MODAL_CARD} onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <MessageSquare className="h-5 w-5 text-sky-400" />
            <h2 className="font-display text-base font-bold text-white">Suhbat tarixi</h2>
          </div>
          <div className="flex items-center gap-1 rounded-xl bg-white/5 p-1">
            <button
              type="button"
              onClick={() => setTab('chat')}
              className={`rounded-lg px-3 py-1 text-xs font-semibold transition ${
                tab === 'chat' ? 'bg-blue-500 text-white' : 'text-slate-300 hover:text-white'
              }`}
            >
              Xodim bilan
            </button>
            <button
              type="button"
              onClick={() => setTab('team')}
              className={`rounded-lg px-3 py-1 text-xs font-semibold transition ${
                tab === 'team' ? 'bg-blue-500 text-white' : 'text-slate-300 hover:text-white'
              }`}
            >
              Jamoa muloqoti
            </button>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-300 hover:bg-white/10 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {tab === 'chat' && activeEmp ? (
          <>
            <div className="flex items-center gap-2 overflow-x-auto border-b border-white/10 px-5 py-2.5">
              {employees.map((e) => (
                <button
                  key={e.id}
                  type="button"
                  onClick={() => onSelectEmployee(e.id)}
                  className={`flex shrink-0 items-center gap-2 rounded-xl border px-2.5 py-1.5 text-xs font-medium transition ${
                    e.id === activeEmp.id
                      ? 'border-blue-400/60 bg-blue-500/20 text-white'
                      : 'border-white/10 bg-white/[0.03] text-slate-300 hover:text-white'
                  }`}
                >
                  <img src={e.avatar} alt={e.name} className="h-6 w-6 rounded-full object-cover" />
                  <span>{e.name}</span>
                </button>
              ))}
              <button
                type="button"
                onClick={() => onClearEmployeeHistory(activeEmp.id)}
                className="ml-auto shrink-0 rounded-lg px-2 py-1 text-[11px] text-rose-300 hover:bg-rose-500/15"
              >
                Tozalash
              </button>
            </div>

            <div
              ref={listRef}
              onScroll={(e) => {
                const el = e.currentTarget;
                if (el.scrollTop <= 48 && hasMore && !loadingMore && onLoadEarlier) {
                  triggerLoadEarlier();
                }
              }}
              className="flex-1 space-y-3 overflow-y-auto px-5 py-4"
            >
              {hasMore && onLoadEarlier && (
                <div className="flex justify-center pb-1">
                  <button
                    type="button"
                    disabled={loadingMore}
                    onClick={triggerLoadEarlier}
                    className="inline-flex items-center gap-1.5 rounded-full border border-blue-400/35 bg-blue-500/15 px-3.5 py-1.5 text-[11.5px] font-medium text-sky-200 transition hover:bg-blue-500/25 disabled:opacity-60"
                  >
                    {loadingMore ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        <span>Yuklanmoqda...</span>
                      </>
                    ) : (
                      <>
                        <ChevronUp className="h-3.5 w-3.5" />
                        <span>Oldingi xabarlarni yuklash</span>
                      </>
                    )}
                  </button>
                </div>
              )}
              {empMsgs.length === 0 ? (
                <p className="py-10 text-center text-xs text-slate-400">
                  {activeEmp.name} bilan hali suhbat boshlanmagan. Pastdan savol yozing yoki mikrofon orqali chaqiring.
                </p>
              ) : (
                empMsgs.map((m) => (
                  <div
                    key={m.id}
                    className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}
                  >
                    <div
                      className={`max-w-[82%] rounded-2xl px-3.5 py-2.5 text-[13px] leading-relaxed ${
                        m.role === 'user'
                          ? 'bg-blue-600/85 text-white'
                          : m.isError
                            ? 'border border-rose-400/40 bg-rose-500/15 text-rose-100'
                            : 'border border-white/10 bg-white/[0.07] text-slate-100'
                      }`}
                    >
                      <p className="whitespace-pre-wrap">{m.text}</p>
                      <div className="mt-1.5 flex items-center justify-between gap-3 text-[10px] text-slate-300/80">
                        <span className="tabular-nums">{m.timestamp}</span>
                        {m.role === 'assistant' && !m.isError && (
                          <button
                            type="button"
                            onClick={() => onSpeakMessage(activeEmp.id, m.text)}
                            className="inline-flex items-center gap-1 text-sky-300 hover:text-white"
                          >
                            <Volume2 className="h-3 w-3" />
                            <span>Eshitish</span>
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                const text = draft.trim();
                if (!text || sending) return;
                setDraft('');
                onSendMessage(activeEmp.id, text);
              }}
              className="flex items-center gap-2 border-t border-white/10 px-5 py-3"
            >
              <input
                type="text"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder={`${activeEmp.name}ga xabar yozing...`}
                className="h-10 flex-1 rounded-xl border border-white/15 bg-black/30 px-3.5 text-sm text-white placeholder:text-slate-400 focus:border-blue-400/70 focus:outline-none"
              />
              <button
                type="submit"
                disabled={sending || !draft.trim()}
                className="flex h-10 items-center gap-1.5 rounded-xl bg-blue-500 px-4 text-sm font-semibold text-white transition hover:bg-blue-400 disabled:opacity-45"
              >
                <Send className="h-4 w-4" />
                <span>Yuborish</span>
              </button>
            </form>
          </>
        ) : (
          <div className="flex flex-1 flex-col overflow-hidden">
            <div className="flex items-center justify-between border-b border-white/10 px-5 py-2.5">
              <p className="text-xs text-slate-300">
                Xodimlar o‘rtasidagi ichki muloqot va vazifa almashinuvlari
              </p>
              <button
                type="button"
                onClick={onTriggerTeamChat}
                className="rounded-xl bg-blue-500/20 px-3 py-1.5 text-xs font-semibold text-sky-200 ring-1 ring-blue-400/40 hover:bg-blue-500/35"
              >
                Muloqotni boshlash
              </button>
            </div>
            <div className="flex-1 space-y-2.5 overflow-y-auto px-5 py-4">
              {colleagueLogs.map((log) => {
                const from = employees.find((e) => e.id === log.fromId);
                const to = employees.find((e) => e.id === log.toId);
                return (
                  <div
                    key={log.id}
                    className="flex items-start gap-3 rounded-2xl border border-white/10 bg-white/[0.04] p-3"
                  >
                    {from && (
                      <img src={from.avatar} alt={from.name} className="h-9 w-9 rounded-full object-cover" />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-white">
                          {from?.name ?? log.fromId}{' '}
                          <span className="font-normal text-sky-300">→ {to?.name ?? log.toId}</span>
                        </span>
                        <span className="text-[10px] text-slate-400 tabular-nums">{log.timestamp}</span>
                      </div>
                      <p className="mt-1 text-[13px] text-slate-200">{log.text}</p>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export function TasksModal({
  open,
  tasks,
  employees,
  onToggleTask,
  onAddTask,
  onDeleteTask,
  onClose,
}: {
  open: boolean;
  tasks: OfficeTask[];
  employees: VirtualEmployee[];
  onToggleTask: (id: string) => void;
  onAddTask: (title: string, assigneeId: string, priority: OfficeTask['priority']) => void;
  onDeleteTask: (id: string) => void;
  onClose: () => void;
}) {
  const [title, setTitle] = useState('');
  const [assigneeId, setAssigneeId] = useState(employees[0]?.id ?? 'javlon');
  const [priority, setPriority] = useState<OfficeTask['priority']>('medium');

  if (!open) return null;

  return (
    <div className={MODAL_BACKDROP} onClick={onClose}>
      <div className={MODAL_CARD} onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <ClipboardCheck className="h-5 w-5 text-sky-400" />
            <h2 className="font-display text-base font-bold text-white">Bugungi vazifalar</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-300 hover:bg-white/10 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!title.trim()) return;
            onAddTask(title.trim(), assigneeId, priority);
            setTitle('');
          }}
          className="grid grid-cols-1 gap-2 border-b border-white/10 px-5 py-3.5 sm:grid-cols-12"
        >
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Yangi vazifa nomi..."
            className="h-10 rounded-xl border border-white/15 bg-black/30 px-3 text-sm text-white placeholder:text-slate-400 focus:border-blue-400/70 focus:outline-none sm:col-span-6"
          />
          <select
            value={assigneeId}
            onChange={(e) => setAssigneeId(e.target.value)}
            className="h-10 rounded-xl border border-white/15 bg-[#0a1228] px-2.5 text-xs text-white focus:border-blue-400/70 focus:outline-none sm:col-span-3"
          >
            {employees.map((e) => (
              <option key={e.id} value={e.id}>
                {e.name}
              </option>
            ))}
          </select>
          <select
            value={priority}
            onChange={(e) => setPriority(e.target.value as OfficeTask['priority'])}
            className="h-10 rounded-xl border border-white/15 bg-[#0a1228] px-2 text-xs text-white focus:border-blue-400/70 focus:outline-none sm:col-span-2"
          >
            <option value="high">Yuqori</option>
            <option value="medium">O‘rta</option>
            <option value="low">Past</option>
          </select>
          <button
            type="submit"
            className="flex h-10 items-center justify-center rounded-xl bg-blue-500 text-white hover:bg-blue-400 sm:col-span-1"
            aria-label="Qo‘shish"
          >
            <Plus className="h-4 w-4" />
          </button>
        </form>

        <div className="flex-1 space-y-2 overflow-y-auto px-5 py-4">
          {tasks.map((task) => {
            const emp = employees.find((e) => e.id === task.assigneeId);
            return (
              <div
                key={task.id}
                className="flex items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.04] px-3.5 py-2.5"
              >
                <button
                  type="button"
                  onClick={() => onToggleTask(task.id)}
                  className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition ${
                    task.completed
                      ? 'border-blue-400 bg-blue-500 text-white'
                      : 'border-white/35 bg-white/5'
                  }`}
                >
                  {task.completed && <Check className="h-3.5 w-3.5 stroke-[3]" />}
                </button>
                <div className="min-w-0 flex-1">
                  <p
                    className={`truncate text-sm font-medium ${
                      task.completed ? 'text-slate-400 line-through' : 'text-white'
                    }`}
                  >
                    {task.title}
                  </p>
                  <p className="text-[11px] text-slate-400">
                    Mas’ul: {emp?.name ?? '—'} ·{' '}
                    {task.priority === 'high'
                      ? 'Yuqori'
                      : task.priority === 'medium'
                        ? 'O‘rta'
                        : 'Past'}{' '}
                    · {task.createdAt}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onDeleteTask(task.id)}
                  className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-500/15 hover:text-rose-300"
                  aria-label="Vazifani o‘chirish"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

export function AgentsAdminModal({
  open,
  employees,
  onSaveEmployee,
  onAddEmployee,
  onDeleteEmployee,
  onCallEmployee,
  onClose,
}: {
  open: boolean;
  employees: VirtualEmployee[];
  onSaveEmployee: (emp: VirtualEmployee) => void;
  onAddEmployee: (emp: VirtualEmployee) => void;
  onDeleteEmployee: (id: string) => void;
  onCallEmployee: (id: string) => void;
  onClose: () => void;
}) {
  const [editing, setEditing] = useState<VirtualEmployee | null>(null);
  if (!open) return null;

  const canAdd = employees.length < 10;

  const startAdd = () => {
    const idx = employees.length;
    const slot = EXTRA_SEAT_SLOTS[(idx - 4) % EXTRA_SEAT_SLOTS.length] ?? {
      pos: [4.2, 0, 1.5] as [number, number, number],
      yaw: 0.25,
    };
    const nextEmp: VirtualEmployee = {
      id: `emp-${Date.now()}`,
      personaId: idx % 2 === 0 ? 'commander' : 'analyst',
      name: `Xodim ${idx + 1}`,
      role: 'Mutaxassis',
      statusKind: 'waiting',
      statusLabel: 'Kutmoqda',
      iconKind: 'monitor',
      avatar: AVATAR_POOL[idx % AVATAR_POOL.length],
      personality: 'Professional va tezkor AI yordamchi.',
      systemPrompt: `Sen AGENT kompaniyasining AI xodimisan. Foydalanuvchiga "Xo‘jayin" deb murojaat qilib, o‘zbek tilida qisqa va aniq javob ber.`,
      voiceName: idx % 2 === 0 ? 'Charon' : 'Kore',
      voicePitch: 1.0,
      voiceRate: 1.0,
      gender: idx % 2 === 0 ? 'male' : 'female',
      outfit: idx % 2 === 0 ? 'shirt' : 'blouse',
      outfitColor: idx % 2 === 0 ? '#1e3a5f' : '#cbd5e1',
      accentColor: '#38bdf8',
      hairColor: '#1b1817',
      skinColor: '#e2b595',
      screenTheme: idx % 2 === 0 ? 'code' : 'analytics',
      seatPos: slot.pos,
      deskYaw: slot.yaw,
      memory: [],
    };
    setEditing(nextEmp);
  };

  return (
    <div className={MODAL_BACKDROP} onClick={onClose}>
      <div className={MODAL_CARD} onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <Users className="h-5 w-5 text-sky-400" />
            <h2 className="font-display text-base font-bold text-white">
              Agentlar boshqaruvi ({employees.length} / 10)
            </h2>
          </div>
          <div className="flex items-center gap-2">
            {canAdd && !editing && (
              <button
                type="button"
                onClick={startAdd}
                className="inline-flex items-center gap-1 rounded-xl bg-blue-500 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-400"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Xodim qo‘shish</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-slate-300 hover:bg-white/10 hover:text-white"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4">
          {editing ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (employees.some((x) => x.id === editing.id)) {
                  onSaveEmployee(editing);
                } else {
                  onAddEmployee(editing);
                }
                setEditing(null);
              }}
              className="space-y-3"
            >
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="text-xs text-slate-300">
                  Ismi
                  <input
                    value={editing.name}
                    onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                    className="mt-1 h-9 w-full rounded-xl border border-white/15 bg-black/30 px-3 text-sm text-white focus:border-blue-400 focus:outline-none"
                  />
                </label>
                <label className="text-xs text-slate-300">
                  Lavozimi
                  <input
                    value={editing.role}
                    onChange={(e) => setEditing({ ...editing, role: e.target.value })}
                    className="mt-1 h-9 w-full rounded-xl border border-white/15 bg-black/30 px-3 text-sm text-white focus:border-blue-400 focus:outline-none"
                  />
                </label>
                <label className="text-xs text-slate-300">
                  Ovoz turi
                  <select
                    value={editing.voiceName}
                    onChange={(e) =>
                      setEditing({
                        ...editing,
                        voiceName: e.target.value as VirtualEmployee['voiceName'],
                      })
                    }
                    className="mt-1 h-9 w-full rounded-xl border border-white/15 bg-[#0a1228] px-3 text-sm text-white focus:border-blue-400 focus:outline-none"
                  >
                    <option value="Charon">Charon (Erkak — vazmin)</option>
                    <option value="Fenrir">Fenrir (Erkak — chuqur)</option>
                    <option value="Puck">Puck (Erkak — faol)</option>
                    <option value="Kore">Kore (Ayol — muloyim)</option>
                    <option value="Zephyr">Zephyr (Ayol — 20 yoshli, yengil va jonli)</option>
                  </select>
                </label>
                <label className="text-xs text-slate-300">
                  Holati
                  <select
                    value={editing.statusKind}
                    onChange={(e) => {
                      const k = e.target.value as VirtualEmployee['statusKind'];
                      const labels = { working: 'Ishlamoqda', computer: 'Kompyuterda', waiting: 'Kutmoqda' };
                      setEditing({ ...editing, statusKind: k, statusLabel: labels[k] });
                    }}
                    className="mt-1 h-9 w-full rounded-xl border border-white/15 bg-[#0a1228] px-3 text-sm text-white focus:border-blue-400 focus:outline-none"
                  >
                    <option value="working">Ishlamoqda</option>
                    <option value="computer">Kompyuterda</option>
                    <option value="waiting">Kutmoqda</option>
                  </select>
                </label>
              </div>
              <label className="block text-xs text-slate-300">
                3D Avatar GLB URL (ixtiyoriy — Ready Player Me / Draco .glb)
                <input
                  type="url"
                  value={editing.glbUrl ?? ''}
                  onChange={(e) => setEditing({ ...editing, glbUrl: e.target.value })}
                  placeholder="https://models.readyplayer.me/....glb"
                  className="mt-1 h-9 w-full rounded-xl border border-white/15 bg-black/30 px-3 text-xs text-white placeholder:text-slate-500 focus:border-blue-400 focus:outline-none"
                />
              </label>
              <label className="block text-xs text-slate-300">
                AI tizim ko‘rsatmasi (System prompt)
                <textarea
                  rows={3}
                  value={editing.systemPrompt}
                  onChange={(e) => setEditing({ ...editing, systemPrompt: e.target.value })}
                  className="mt-1 w-full rounded-xl border border-white/15 bg-black/30 p-3 text-xs text-white focus:border-blue-400 focus:outline-none"
                />
              </label>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditing(null)}
                  className="rounded-xl bg-white/10 px-4 py-2 text-xs font-semibold text-slate-200 hover:bg-white/20"
                >
                  Bekor qilish
                </button>
                <button
                  type="submit"
                  className="rounded-xl bg-blue-500 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-400"
                >
                  Saqlash
                </button>
              </div>
            </form>
          ) : (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {employees.map((emp) => (
                <div
                  key={emp.id}
                  className="flex flex-col gap-2.5 rounded-2xl border border-white/10 bg-white/[0.04] p-3.5"
                >
                  <div className="flex items-center gap-3">
                    <img
                      src={emp.avatar}
                      alt={emp.name}
                      className="h-12 w-12 rounded-full object-cover ring-2 ring-blue-400/40"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-display text-sm font-bold text-white">
                        {emp.name}
                      </p>
                      <p className="truncate text-xs text-slate-300">{emp.role}</p>
                      <p className="text-[10.5px] text-sky-300">Ovoz: {emp.voiceName}</p>
                    </div>
                  </div>
                  <p className="line-clamp-2 text-[11.5px] text-slate-300/90">
                    {emp.personality}
                  </p>
                  <div className="mt-auto flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        onCallEmployee(emp.id);
                        onClose();
                      }}
                      className="flex-1 rounded-xl bg-blue-500/20 py-1.5 text-xs font-semibold text-sky-200 ring-1 ring-blue-400/35 hover:bg-blue-500/35"
                    >
                      Chaqirish
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditing(emp)}
                      className="rounded-xl bg-white/10 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-white/20"
                    >
                      Tahrirlash
                    </button>
                    {employees.length > 4 && (
                      <button
                        type="button"
                        onClick={() => onDeleteEmployee(emp.id)}
                        className="rounded-xl p-1.5 text-rose-300 hover:bg-rose-500/15"
                        aria-label="O‘chirish"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export function SettingsModal({
  open,
  settings,
  onChange,
  onResetCamera,
  onClose,
}: {
  open: boolean;
  settings: OfficeSettings;
  onChange: (patch: Partial<OfficeSettings>) => void;
  onResetCamera: () => void;
  onClose: () => void;
}) {
  if (!open) return null;

  return (
    <div className={MODAL_BACKDROP} onClick={onClose}>
      <div className={MODAL_CARD} onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <Settings className="h-5 w-5 text-sky-400" />
            <h2 className="font-display text-base font-bold text-white">Ofis sozlamalari</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-300 hover:bg-white/10 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-4 overflow-y-auto px-5 py-5 text-sm">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <label className="block text-xs text-slate-300">
              Til (Voice & UI)
              <select
                value={settings.language}
                onChange={(e) => onChange({ language: e.target.value as SupportedLang })}
                className="mt-1.5 h-10 w-full rounded-xl border border-white/15 bg-[#0a1228] px-3 text-sm text-white focus:border-blue-400 focus:outline-none"
              >
                <option value="uz">O‘zbek (Lotin, uz-UZ)</option>
                <option value="en">English</option>
              </select>
            </label>

            <label className="block text-xs text-slate-300">
              Shahar (Ob-havo)
              <input
                type="text"
                value={settings.city}
                onChange={(e) => onChange({ city: e.target.value })}
                placeholder="Toshkent"
                className="mt-1.5 h-10 w-full rounded-xl border border-white/15 bg-black/30 px-3 text-sm text-white focus:border-blue-400 focus:outline-none"
              />
            </label>

            <label className="block text-xs text-slate-300 sm:col-span-2">
              Ko‘rinish rejimi
              <select
                value={settings.visualMode}
                onChange={(e) =>
                  onChange({
                    visualMode: e.target.value === 'threejs' ? 'threejs' : 'photoreal',
                  })
                }
                className="mt-1.5 h-10 w-full rounded-xl border border-white/15 bg-[#0a1228] px-3 text-sm text-white focus:border-blue-400 focus:outline-none"
              >
                <option value="threejs">Erkin 3D Ofis — WASD + Sichqoncha (Tavsiya)</option>
                <option value="photoreal">Fotorealistik AR Ko‘rinish (Sahnalar)</option>
              </select>
            </label>

            <label className="block text-xs text-slate-300">
              3D Kadr tezligi (FPS)
              <select
                value={settings.fpsTarget}
                onChange={(e) =>
                  onChange({ fpsTarget: Number(e.target.value) === 60 ? 60 : 30 })
                }
                className="mt-1.5 h-10 w-full rounded-xl border border-white/15 bg-[#0a1228] px-3 text-sm text-white focus:border-blue-400 focus:outline-none"
              >
                <option value={30}>30 FPS (Barqaror, tavsiya)</option>
                <option value={60}>60 FPS (Kuchli qurilmalar uchun)</option>
              </select>
            </label>
          </div>

          <div className="flex items-center justify-between rounded-2xl border border-white/10 bg-white/[0.04] px-4 py-3">
            <div>
              <p className="text-sm font-medium text-white">Past sifat rejimi (Low Quality)</p>
              <p className="text-xs text-slate-400">
                Telefon va past quvvatli qurilmalar uchun soyalar va reflekslarni o‘chirib tezlashtiradi
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={settings.lowQuality}
              onClick={() => onChange({ lowQuality: !settings.lowQuality })}
              className={`relative h-6 w-11 rounded-full transition-colors ${
                settings.lowQuality ? 'bg-blue-500' : 'bg-slate-600'
              }`}
            >
              <span
                className={`absolute top-1 h-4 w-4 rounded-full bg-white transition-transform ${
                  settings.lowQuality ? 'left-6' : 'left-1'
                }`}
              />
            </button>
          </div>

          <div className="flex items-center justify-between rounded-2xl border border-white/10 bg-white/[0.04] px-4 py-3">
            <div>
              <p className="text-sm font-medium text-white">Javoblarni ovozli o‘qib berish</p>
              <p className="text-xs text-slate-400">
                Agent javoblarini ovozli eshitishni yoqish yoki o‘chirish
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={settings.autoSpeakReply}
              onClick={() => onChange({ autoSpeakReply: !settings.autoSpeakReply })}
              className={`relative h-6 w-11 rounded-full transition-colors ${
                settings.autoSpeakReply ? 'bg-blue-500' : 'bg-slate-600'
              }`}
            >
              <span
                className={`absolute top-1 h-4 w-4 rounded-full bg-white transition-transform ${
                  settings.autoSpeakReply ? 'left-6' : 'left-1'
                }`}
              />
            </button>
          </div>

          <div className="flex items-center justify-between pt-2">
            <button
              type="button"
              onClick={() => {
                onResetCamera();
                onClose();
              }}
              className="inline-flex items-center gap-2 rounded-xl bg-white/10 px-4 py-2 text-xs font-semibold text-white hover:bg-white/20"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Kamerani bosh holatga qaytarish</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl bg-blue-500 px-5 py-2 text-xs font-semibold text-white hover:bg-blue-400"
            >
              Tayyor
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export function AnalyticsModal({
  open,
  employees,
  tasks,
  messages,
  colleagueLogs,
  snapshot,
  onClose,
}: {
  open: boolean;
  employees: VirtualEmployee[];
  tasks: OfficeTask[];
  messages: OfficeChatMessage[];
  colleagueLogs: ColleagueDialogue[];
  snapshot: AgentChatSnapshot | null;
  onClose: () => void;
}) {
  if (!open) return null;
  const done = tasks.filter((t) => t.completed).length;
  const pct = tasks.length > 0 ? Math.round((done / tasks.length) * 100) : 0;

  return (
    <div className={MODAL_BACKDROP} onClick={onClose}>
      <div className={MODAL_CARD} onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <BarChart3 className="h-5 w-5 text-sky-400" />
            <h2 className="font-display text-base font-bold text-white">Ofis tahlili va hisobot</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-300 hover:bg-white/10 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-4 overflow-y-auto px-5 py-5">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-3.5">
              <Users className="h-4 w-4 text-sky-400" />
              <p className="mt-2 font-display text-2xl font-bold text-white tabular-nums">
                {employees.length}
              </p>
              <p className="text-[11px] text-slate-400">Faol xodimlar</p>
            </div>
            <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-3.5">
              <CheckCircle2 className="h-4 w-4 text-emerald-400" />
              <p className="mt-2 font-display text-2xl font-bold text-white tabular-nums">
                {pct}%
              </p>
              <p className="text-[11px] text-slate-400">
                Vazifalar ({done}/{tasks.length})
              </p>
            </div>
            <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-3.5">
              <MessageSquare className="h-4 w-4 text-violet-400" />
              <p className="mt-2 font-display text-2xl font-bold text-white tabular-nums">
                {messages.length}
              </p>
              <p className="text-[11px] text-slate-400">Suhbat xabarlari</p>
            </div>
            <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-3.5">
              <Activity className="h-4 w-4 text-amber-400" />
              <p className="mt-2 font-display text-2xl font-bold text-white tabular-nums">
                {colleagueLogs.length}
              </p>
              <p className="text-[11px] text-slate-400">Jamoa muloqoti</p>
            </div>
          </div>

          <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-4">
            <p className="mb-2 text-xs font-semibold text-slate-200">
              Vazifalar bajarilish ko‘rsatkichi
            </p>
            <div className="h-2.5 w-full overflow-hidden rounded-full bg-white/10">
              <div
                className="h-full rounded-full bg-gradient-to-r from-blue-500 to-emerald-400 transition-all duration-500"
                style={{ width: `${pct}%` }}
              />
            </div>
          </div>

          {snapshot && (
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
                <p className="text-slate-400">Telegram xabarlar</p>
                <p className="mt-1 font-display text-lg font-bold text-white tabular-nums">
                  {snapshot.messagesTotal}
                </p>
              </div>
              <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
                <p className="text-slate-400">Faol guruhlar</p>
                <p className="mt-1 font-display text-lg font-bold text-white tabular-nums">
                  {snapshot.activeGroups}/{snapshot.totalGroups}
                </p>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
