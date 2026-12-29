import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  ClipboardCheck,
  Filter,
  Plus,
  Trash2,
} from 'lucide-react';
import {
  INITIAL_EMPLOYEES,
  INITIAL_TASKS,
  type OfficeTask,
} from '../components/virtual-office/types';

const TASKS_STORAGE_KEY = 'agent_vo_tasks_v2';

function loadTasks(): OfficeTask[] {
  try {
    const raw = window.localStorage.getItem(TASKS_STORAGE_KEY);
    if (!raw) return INITIAL_TASKS;
    const parsed = JSON.parse(raw) as unknown;
    if (Array.isArray(parsed) && parsed.length > 0) {
      return parsed as OfficeTask[];
    }
    return INITIAL_TASKS;
  } catch {
    return INITIAL_TASKS;
  }
}

function saveTasks(tasks: OfficeTask[]): void {
  try {
    window.localStorage.setItem(TASKS_STORAGE_KEY, JSON.stringify(tasks));
  } catch {
    // ignore storage errors
  }
}

export function TasksView({
  onNotify,
}: {
  onNotify?: (tone: 'success' | 'info' | 'error', message: string) => void;
}) {
  const [tasks, setTasks] = useState<OfficeTask[]>(() => loadTasks());
  const [title, setTitle] = useState('');
  const [assigneeId, setAssigneeId] = useState(INITIAL_EMPLOYEES[0]?.id ?? 'javlon');
  const [priority, setPriority] = useState<OfficeTask['priority']>('medium');
  const [filter, setFilter] = useState<'all' | 'open' | 'done'>('all');

  useEffect(() => {
    saveTasks(tasks);
  }, [tasks]);

  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === TASKS_STORAGE_KEY) {
        setTasks(loadTasks());
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const filteredTasks = useMemo(() => {
    if (filter === 'open') return tasks.filter((t) => !t.completed);
    if (filter === 'done') return tasks.filter((t) => t.completed);
    return tasks;
  }, [tasks, filter]);

  const completedCount = tasks.filter((t) => t.completed).length;

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = title.trim();
    if (!trimmed) return;
    const now = new Date().toLocaleTimeString('uz-UZ', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
    const next: OfficeTask = {
      id: `task-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      title: trimmed,
      completed: false,
      assigneeId,
      priority,
      dueLabel: 'Bugun',
      createdAt: now,
    };
    setTasks((prev) => [next, ...prev]);
    setTitle('');
    onNotify?.('success', 'Yangi vazifa qo‘shildi.');
  };

  const handleToggle = (id: string) => {
    setTasks((prev) =>
      prev.map((t) => (t.id === id ? { ...t, completed: !t.completed } : t))
    );
  };

  const handleDelete = (id: string) => {
    setTasks((prev) => prev.filter((t) => t.id !== id));
    onNotify?.('info', 'Vazifa o‘chirildi.');
  };

  const priorityLabel = (p: OfficeTask['priority']) =>
    p === 'high' ? 'Yuqori' : p === 'medium' ? 'O‘rta' : 'Past';

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-white sm:text-3xl">
            Vazifalar
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            3D ofisdagi agentlar uchun topshiriqlar ro‘yxati ({completedCount}/{tasks.length} bajarilgan).
          </p>
        </div>

        <div className="inline-flex items-center gap-1 rounded-xl border border-white/10 bg-white/[0.04] p-1">
          <Filter className="mx-2 h-3.5 w-3.5 text-slate-400" />
          {(
            [
              { id: 'all', label: 'Barchasi' },
              { id: 'open', label: 'Faol' },
              { id: 'done', label: 'Bajarilgan' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setFilter(item.id)}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                filter === item.id
                  ? 'bg-cyan-500/20 text-cyan-200 ring-1 ring-cyan-400/35'
                  : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      <form
        onSubmit={handleAdd}
        className="glass-panel grid grid-cols-1 gap-3 rounded-2xl border border-white/10 p-4 sm:grid-cols-12"
      >
        <input
          type="text"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Yangi vazifa nomi..."
          className="h-11 rounded-xl border border-white/12 bg-slate-950/60 px-3.5 text-sm text-white placeholder:text-slate-500 focus:border-cyan-400/70 focus:outline-none sm:col-span-6"
        />
        <select
          value={assigneeId}
          onChange={(e) => setAssigneeId(e.target.value)}
          className="h-11 rounded-xl border border-white/12 bg-slate-950/80 px-3 text-sm text-white focus:border-cyan-400/70 focus:outline-none sm:col-span-3"
        >
          {INITIAL_EMPLOYEES.map((emp) => (
            <option key={emp.id} value={emp.id}>
              {emp.name} — {emp.role}
            </option>
          ))}
        </select>
        <select
          value={priority}
          onChange={(e) => setPriority(e.target.value as OfficeTask['priority'])}
          className="h-11 rounded-xl border border-white/12 bg-slate-950/80 px-3 text-sm text-white focus:border-cyan-400/70 focus:outline-none sm:col-span-2"
        >
          <option value="high">Yuqori</option>
          <option value="medium">O‘rta</option>
          <option value="low">Past</option>
        </select>
        <button
          type="submit"
          disabled={!title.trim()}
          className="flex h-11 items-center justify-center gap-1.5 rounded-xl bg-cyan-500 px-4 text-sm font-semibold text-slate-950 transition hover:bg-cyan-400 disabled:opacity-45 sm:col-span-1"
          aria-label="Vazifa qo‘shish"
        >
          <Plus className="h-4 w-4" />
          <span className="sm:hidden">Qo‘shish</span>
        </button>
      </form>

      <div className="space-y-2.5">
        {filteredTasks.length === 0 ? (
          <div className="glass-panel flex flex-col items-center justify-center rounded-2xl border border-white/10 py-14 text-center">
            <ClipboardCheck className="h-8 w-8 text-slate-500" />
            <p className="mt-3 text-sm font-medium text-slate-300">
              Hozircha vazifalar yo‘q.
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Yuqoridagi maydon orqali yangi vazifa qo‘shing.
            </p>
          </div>
        ) : (
          filteredTasks.map((task) => {
            const emp = INITIAL_EMPLOYEES.find((e) => e.id === task.assigneeId);
            return (
              <div
                key={task.id}
                className="glass-panel flex items-center gap-3.5 rounded-2xl border border-white/10 px-4 py-3.5 transition hover:border-cyan-400/25"
              >
                <button
                  type="button"
                  onClick={() => handleToggle(task.id)}
                  aria-label={task.completed ? 'Qayta ochish' : 'Bajarilgan deb belgilash'}
                  className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition ${
                    task.completed
                      ? 'border-cyan-400 bg-cyan-500 text-slate-950'
                      : 'border-white/30 bg-white/5 hover:border-cyan-400/70'
                  }`}
                >
                  {task.completed && <Check className="h-3.5 w-3.5 stroke-[3]" />}
                </button>
                <div className="min-w-0 flex-1">
                  <p
                    className={`truncate text-sm font-medium ${
                      task.completed ? 'text-slate-400 line-through' : 'text-slate-100'
                    }`}
                  >
                    {task.title}
                  </p>
                  <p className="mt-0.5 text-xs text-slate-400">
                    Mas’ul: <span className="text-slate-300">{emp?.name ?? 'Javlon'}</span> ·{' '}
                    {priorityLabel(task.priority)} · {task.createdAt}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => handleDelete(task.id)}
                  aria-label="Vazifani o‘chirish"
                  className="rounded-lg p-2 text-slate-400 transition hover:bg-rose-500/15 hover:text-rose-300"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
