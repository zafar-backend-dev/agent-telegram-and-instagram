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
  type OfficeTask,
} from '../components/virtual-office/types';
import {
  createOfficeTask,
  deleteOfficeTask,
  fetchOfficeTasks,
  updateOfficeTask,
} from '../services/api';
import type { UserTaskPriority, UserTaskRecord } from '../types';

function mapRecordToOfficeTask(rec: UserTaskRecord): OfficeTask {
  const priority: OfficeTask['priority'] =
    rec.priority === 'high' ? 'high' : rec.priority === 'low' ? 'low' : 'medium';
  let createdLabel = rec.dueLabel || 'Bugun';
  try {
    const dt = new Date(rec.createdAt);
    if (!Number.isNaN(dt.getTime())) {
      createdLabel = dt.toLocaleTimeString('uz-UZ', {
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      });
    }
  } catch {
    // keep dueLabel
  }
  return {
    id: rec.id,
    title: rec.title,
    completed: rec.status === 'done',
    assigneeId: rec.employeeId || 'javlon',
    priority,
    dueLabel: rec.dueLabel || 'Bugun',
    createdAt: createdLabel,
  };
}

function toApiPriority(priority: OfficeTask['priority']): UserTaskPriority {
  if (priority === 'high') return 'high';
  if (priority === 'low') return 'low';
  return 'normal';
}

export function TasksView({
  onNotify,
}: {
  onNotify?: (tone: 'success' | 'info' | 'error', message: string) => void;
}) {
  const [tasks, setTasks] = useState<OfficeTask[]>([]);
  const [loading, setLoading] = useState(true);
  const [title, setTitle] = useState('');
  const [assigneeId, setAssigneeId] = useState(INITIAL_EMPLOYEES[0]?.id ?? 'javlon');
  const [priority, setPriority] = useState<OfficeTask['priority']>('medium');
  const [filter, setFilter] = useState<'all' | 'open' | 'done'>('all');

  useEffect(() => {
    let active = true;
    setLoading(true);
    void fetchOfficeTasks().then((res) => {
      if (!active) return;
      if (res.ok) {
        setTasks(res.tasks.map(mapRecordToOfficeTask));
      } else {
        onNotify?.('error', 'Vazifalarni bazadan yuklab bo‘lmadi.');
      }
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [onNotify]);

  const filteredTasks = useMemo(() => {
    if (filter === 'open') return tasks.filter((t) => !t.completed);
    if (filter === 'done') return tasks.filter((t) => t.completed);
    return tasks;
  }, [tasks, filter]);

  const completedCount = tasks.filter((t) => t.completed).length;

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = title.trim();
    if (!trimmed) return;
    setTitle('');
    const res = await createOfficeTask({
      employeeId: assigneeId,
      title: trimmed,
      status: 'pending',
      priority: toApiPriority(priority),
      dueLabel: 'Bugun',
    });
    if (res.ok && res.data) {
      setTasks((prev) => [mapRecordToOfficeTask(res.data!), ...prev]);
      onNotify?.('success', 'Yangi vazifa bazaga saqlandi.');
    } else {
      onNotify?.('error', res.message || 'Vazifani saqlab bo‘lmadi.');
    }
  };

  const handleToggle = async (id: string) => {
    const target = tasks.find((t) => t.id === id);
    if (!target) return;
    const nextDone = !target.completed;
    setTasks((prev) =>
      prev.map((t) => (t.id === id ? { ...t, completed: nextDone } : t))
    );
    const res = await updateOfficeTask(id, {
      status: nextDone ? 'done' : 'pending',
    });
    if (!res.ok) {
      setTasks((prev) =>
        prev.map((t) => (t.id === id ? { ...t, completed: !nextDone } : t))
      );
      onNotify?.('error', 'Vazifa holatini yangilab bo‘lmadi.');
    }
  };

  const handleDelete = async (id: string) => {
    const prevTasks = tasks;
    setTasks((prev) => prev.filter((t) => t.id !== id));
    const ok = await deleteOfficeTask(id);
    if (ok) {
      onNotify?.('info', 'Vazifa o‘chirildi.');
    } else {
      setTasks(prevTasks);
      onNotify?.('error', 'Vazifani o‘chirib bo‘lmadi.');
    }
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
        {loading ? (
          <div className="glass-panel flex flex-col items-center justify-center rounded-2xl border border-white/10 py-14 text-center">
            <p className="text-sm text-slate-400">Vazifalar yuklanmoqda...</p>
          </div>
        ) : filteredTasks.length === 0 ? (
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
