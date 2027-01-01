import React from 'react';
import {
  ArrowRight,
  AudioWaveform,
  BarChart3,
  Bell,
  Building2,
  Calendar,
  Check,
  ClipboardCheck,
  Cloud,
  CloudRain,
  CloudSun,
  Code2,
  History,
  Loader2,
  Maximize2,
  Megaphone,
  MessageSquare,
  Mic,
  MicOff,
  Minimize2,
  Monitor,
  Send,
  Settings,
  Sun,
  Users,
  Volume2,
  X,
} from 'lucide-react';
import type {
  EmployeeActivity,
  EmployeePosture,
  OfficeSettings,
  OfficeTask,
  VirtualEmployee,
} from './types';
import { formatOfficeDate, formatOfficeTime } from './types';

export type DockSection = 'chat' | 'history' | 'tasks' | 'agents' | 'settings';

export interface WeatherInfo {
  tempC: number | null;
  code: number;
  city: string;
}

export interface VirtualOfficeHUDProps {
  now: Date;
  weather: WeatherInfo;
  employees: VirtualEmployee[];
  employeeActivities: Record<string, EmployeeActivity>;
  employeePostures?: Record<string, EmployeePosture>;
  activeEmployeeId: string | null;
  tasks: OfficeTask[];
  unreadNotifications: number;
  settings: OfficeSettings;
  isFullscreen: boolean;
  isListening: boolean;
  isTranscribing: boolean;
  isSpeaking: boolean;
  voicePopupOpen: boolean;
  voiceHeadline: string;
  voiceSubtitle: string;
  audioLevel: number;
  quickDraft: string;
  sendingAi: boolean;
  activeDock: DockSection;
  onQuickDraftChange: (v: string) => void;
  onQuickSend: () => void;
  onToggleMic: () => void;
  onToggleOfficeActive: () => void;
  onSelectEmployee: (id: string) => void;
  onToggleTask: (id: string) => void;
  onOpenTasksModal: () => void;
  onOpenAnalytics: () => void;
  onToggleNotifications: () => void;
  onOpenSettings: () => void;
  onToggleFullscreen: () => void;
  onCloseVoicePopup: () => void;
  onSelectDock: (dock: DockSection) => void;
}

function AgentLogoMark() {
  return (
    <div className="relative flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-blue-500/25 via-indigo-500/20 to-violet-600/30 shadow-[0_0_24px_-4px_rgba(59,130,246,0.85),inset_0_1px_0_rgba(191,219,254,0.45)] ring-1 ring-blue-400/50">
      <svg viewBox="0 0 40 40" className="h-7 w-7 drop-shadow-[0_0_8px_rgba(96,165,250,0.9)]" fill="none">
        <defs>
          <linearGradient id="agentMarkGrad" x1="6" y1="34" x2="34" y2="6" gradientUnits="userSpaceOnUse">
            <stop stopColor="#38bdf8" />
            <stop offset="0.55" stopColor="#3b82f6" />
            <stop offset="1" stopColor="#8b5cf6" />
          </linearGradient>
        </defs>
        <path
          d="M9 32L20 7L31 32M13.5 22.5H26.5"
          stroke="url(#agentMarkGrad)"
          strokeWidth="4.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </div>
  );
}

function WeatherIcon({ code }: { code: number }) {
  if (code >= 51 && code <= 99) {
    return <CloudRain className="h-7 w-7 text-sky-300 drop-shadow-[0_0_8px_rgba(125,211,252,0.5)]" />;
  }
  if (code >= 3) {
    return <Cloud className="h-7 w-7 text-slate-200" />;
  }
  if (code === 0) {
    return <Sun className="h-7 w-7 text-amber-300 drop-shadow-[0_0_10px_rgba(252,211,77,0.65)]" />;
  }
  return <CloudSun className="h-7 w-7 text-amber-200 drop-shadow-[0_0_10px_rgba(253,224,71,0.45)]" />;
}

function EmployeeRightIcon({ kind }: { kind: VirtualEmployee['iconKind'] }) {
  switch (kind) {
    case 'wave':
      return <AudioWaveform className="h-4 w-4 text-sky-300/90" />;
    case 'monitor':
      return <Monitor className="h-4 w-4 text-slate-200/85" />;
    case 'code':
      return <Code2 className="h-4 w-4 text-slate-200/85" />;
    case 'megaphone':
      return <Megaphone className="h-4 w-4 text-slate-200/85" />;
  }
}

function statusPillInfo(
  emp: VirtualEmployee,
  isCalled: boolean,
  isListening: boolean,
  isSpeaking: boolean,
  activity?: EmployeeActivity,
  posture?: EmployeePosture
): { label: string; cls: string } {
  if (isCalled && isSpeaking) {
    return {
      label: 'Gapirmoqda',
      cls: 'bg-blue-500/85 text-white shadow-[0_0_12px_-2px_rgba(59,130,246,0.9)]',
    };
  }
  if (isCalled && isListening) {
    return {
      label: 'Tinglamoqda',
      cls: 'bg-cyan-500/85 text-white shadow-[0_0_12px_-2px_rgba(34,211,238,0.85)]',
    };
  }
  if (posture === 'walking_to_boss') {
    return { label: 'Kelyapti', cls: 'bg-violet-500/80 text-violet-50' };
  }
  if (posture === 'returning') {
    return { label: 'Stolga qaytyapti', cls: 'bg-indigo-500/80 text-indigo-50' };
  }
  if (posture === 'standing') {
    return { label: 'Tik turibdi', cls: 'bg-sky-500/85 text-sky-50' };
  }
  if (emp.telegramActive) {
    return {
      label: 'Telegram faol',
      cls: 'bg-emerald-600/85 text-emerald-50',
    };
  }
  if (activity === 'walking') {
    return {
      label: 'Yurmoqda',
      cls: 'bg-violet-500/75 text-violet-50',
    };
  }
  return {
    label: emp.statusLabel || 'Passiv (ofisda)',
    cls: 'bg-slate-600/70 text-slate-200',
  };
}

const WAVE_SEED = [18, 32, 48, 28, 66, 92, 54, 78, 38, 62, 100, 72, 44, 84, 58, 36, 70, 42, 26, 48, 30, 18];

export const VirtualOfficeHUD: React.FC<VirtualOfficeHUDProps> = ({
  now,
  weather,
  employees,
  employeeActivities,
  employeePostures,
  activeEmployeeId,
  tasks,
  unreadNotifications,
  settings,
  isFullscreen,
  isListening,
  isTranscribing,
  isSpeaking,
  voicePopupOpen,
  voiceHeadline,
  voiceSubtitle,
  audioLevel,
  quickDraft,
  sendingAi,
  activeDock,
  onQuickDraftChange,
  onQuickSend,
  onToggleMic,
  onToggleOfficeActive,
  onSelectEmployee,
  onToggleTask,
  onOpenTasksModal,
  onOpenAnalytics,
  onToggleNotifications,
  onOpenSettings,
  onToggleFullscreen,
  onCloseVoicePopup,
  onSelectDock,
}) => {
  const { dateLine, weekday } = formatOfficeDate(now);
  const timeText = formatOfficeTime(now);
  const maxCapacity = Math.max(8, employees.length);
  const activeEmp =
    employees.find((e) => e.id === activeEmployeeId) ?? employees[0] ?? null;
  const visibleTasks = tasks.slice(0, 3);
  const glassCard =
    'border border-blue-200/20 bg-[#0d1633]/60 backdrop-blur-xl shadow-[0_14px_44px_-12px_rgba(0,0,0,0.72),inset_0_1px_0_rgba(255,255,255,0.14)]';

  return (
    <div className="pointer-events-none absolute inset-0 z-10 flex flex-col justify-between p-3 sm:p-4 lg:p-5">
      {/* === TOP BAR: Left Brand/Time/Weather Card + Right 4 Circular Buttons === */}
      <div className="flex items-start justify-between gap-3">
        {/* Top-left AGENT / Date / Weather Card */}
        <div
          className={`pointer-events-auto flex flex-wrap items-center gap-3 rounded-[22px] px-4 py-2.5 sm:gap-4 sm:px-5 sm:py-3 ${glassCard}`}
        >
          <div className="flex items-center gap-3">
            <AgentLogoMark />
            <div className="leading-tight">
              <p className="font-display text-[20px] font-bold tracking-tight text-white sm:text-[22px]">
                AGENT
              </p>
              <p className="text-[11px] font-medium text-blue-100/75">
                AI Virtual Office
              </p>
            </div>
          </div>

          <span className="hidden h-9 w-px bg-white/15 sm:block" aria-hidden="true" />

          <div className="leading-tight">
            <p className="font-display text-[20px] font-semibold tracking-tight text-white tabular-nums sm:text-[22px]">
              {timeText}
            </p>
            <p className="text-[10.5px] text-slate-200/80">{dateLine}</p>
            <p className="text-[10px] text-slate-300/70">{weekday}</p>
          </div>

          <span className="hidden h-9 w-px bg-white/15 md:block" aria-hidden="true" />

          <div className="hidden items-center gap-2.5 md:flex">
            <WeatherIcon code={weather.code} />
            <div className="leading-tight">
              <p className="font-display text-[17px] font-semibold text-white tabular-nums">
                {weather.tempC !== null
                  ? `${weather.tempC > 0 ? '+' : ''}${Math.round(weather.tempC)}°C`
                  : '—°C'}
              </p>
              <p className="text-[10.5px] text-slate-200/80">{weather.city}</p>
            </div>
          </div>
        </div>

        {/* Top-right 4 Circular Action Buttons */}
        <div className="pointer-events-auto flex items-center gap-2 sm:gap-2.5">
          <button
            type="button"
            onClick={onOpenAnalytics}
            aria-label="Hisobot va tahlil"
            title="Hisobot"
            className={`flex h-10 w-10 items-center justify-center rounded-full text-slate-100 transition hover:border-blue-300/50 hover:bg-blue-500/25 sm:h-11 sm:w-11 ${glassCard}`}
          >
            <BarChart3 className="h-[18px] w-[18px]" />
          </button>

          <button
            type="button"
            onClick={onToggleNotifications}
            aria-label="Bildirishnomalar"
            title="Bildirishnomalar"
            className={`relative flex h-10 w-10 items-center justify-center rounded-full text-slate-100 transition hover:border-blue-300/50 hover:bg-blue-500/25 sm:h-11 sm:w-11 ${glassCard}`}
          >
            <Bell className="h-[18px] w-[18px]" />
            {unreadNotifications > 0 && (
              <span className="absolute -top-0.5 -right-0.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-rose-500 px-1 text-[10px] font-bold text-white shadow-[0_0_10px_rgba(244,63,94,0.8)]">
                {unreadNotifications > 9 ? '9+' : unreadNotifications}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={onOpenSettings}
            aria-label="Sozlamalar"
            title="Sozlamalar"
            className={`flex h-10 w-10 items-center justify-center rounded-full text-slate-100 transition hover:border-blue-300/50 hover:bg-blue-500/25 sm:h-11 sm:w-11 ${glassCard}`}
          >
            <Settings className="h-[18px] w-[18px]" />
          </button>

          <button
            type="button"
            onClick={onToggleFullscreen}
            aria-label={isFullscreen ? 'Kichik oyna' : 'To‘liq ekran'}
            title={isFullscreen ? 'Kichik oyna' : 'To‘liq ekran'}
            className={`flex h-10 w-10 items-center justify-center rounded-full text-slate-100 transition hover:border-blue-300/50 hover:bg-blue-500/25 sm:h-11 sm:w-11 ${glassCard}`}
          >
            {isFullscreen ? (
              <Minimize2 className="h-[18px] w-[18px]" />
            ) : (
              <Maximize2 className="h-[18px] w-[18px]" />
            )}
          </button>
        </div>
      </div>

      {/* === RIGHT SIDE: Agentlar (4 / 8) + Bottom-Right Bugungi vazifalar === */}
      <div className="flex flex-1 items-center justify-end py-2">
        <div className="hidden h-full flex-col items-end justify-between gap-3 md:flex">
          {/* Agentlar Panel */}
          <aside className={`pointer-events-auto w-[258px] rounded-[22px] p-3.5 ${glassCard}`}>
            <div className="mb-3 flex items-center justify-between px-0.5">
              <div className="flex items-center gap-1.5">
                <h2 className="font-display text-[15px] font-semibold text-white">
                  Agentlar
                </h2>
                <span className="text-[12px] text-slate-300/80 tabular-nums">
                  ({employees.length} / {maxCapacity})
                </span>
              </div>
              <div className="flex items-center gap-2">
                <span
                  className={`h-2.5 w-2.5 rounded-full ${
                    settings.officeActive
                      ? 'bg-emerald-400 shadow-[0_0_10px_rgba(52,211,153,0.9)]'
                      : 'bg-amber-400'
                  }`}
                />
                <button
                  type="button"
                  role="switch"
                  aria-checked={settings.officeActive}
                  aria-label="Ofis faolligini yoqish yoki o‘chirish"
                  onClick={onToggleOfficeActive}
                  className={`relative h-5 w-9 rounded-full transition-colors ${
                    settings.officeActive ? 'bg-emerald-500/70' : 'bg-slate-600/70'
                  }`}
                >
                  <span
                    className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform ${
                      settings.officeActive ? 'left-[18px]' : 'left-0.5'
                    }`}
                  />
                </button>
              </div>
            </div>

            <div className="max-h-[290px] space-y-1.5 overflow-y-auto pr-0.5">
              {employees.map((emp) => {
                const isCalled = activeEmployeeId === emp.id;
                const badge = statusPillInfo(
                  emp,
                  isCalled,
                  isListening,
                  isSpeaking,
                  employeeActivities[emp.id],
                  employeePostures?.[emp.id]
                );
                return (
                  <button
                    key={emp.id}
                    type="button"
                    onClick={() => onSelectEmployee(emp.id)}
                    className={`flex w-full items-center gap-2.5 rounded-2xl px-2 py-2 text-left transition ${
                      isCalled
                        ? 'bg-blue-500/25 ring-1 ring-blue-400/60 shadow-[0_0_20px_-6px_rgba(59,130,246,0.7)]'
                        : 'hover:bg-white/[0.08]'
                    }`}
                  >
                    <img
                      src={emp.avatar}
                      alt={emp.name}
                      className={`h-11 w-11 shrink-0 rounded-full object-cover ring-2 ${
                        isCalled ? 'ring-blue-400' : 'ring-white/25'
                      }`}
                    />
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-display text-[13.5px] font-semibold leading-tight text-white">
                        {emp.name}
                      </p>
                      <p className="truncate text-[11px] leading-tight text-slate-300/85">
                        {emp.role}
                      </p>
                      <span
                        className={`mt-1 inline-flex rounded-md px-2 py-0.5 text-[10px] font-semibold leading-none ${badge.cls}`}
                      >
                        {badge.label}
                      </span>
                    </div>
                    <span className="shrink-0 opacity-90">
                      <EmployeeRightIcon kind={emp.iconKind} />
                    </span>
                  </button>
                );
              })}
            </div>
          </aside>

          {/* Bugungi vazifalar Panel */}
          <aside className={`pointer-events-auto w-[258px] rounded-[22px] p-4 ${glassCard}`}>
            <div className="mb-3 flex items-center justify-between">
              <h2 className="font-display text-[14.5px] font-semibold text-white">
                Bugungi vazifalar
              </h2>
              <Calendar className="h-4 w-4 text-slate-200/85" />
            </div>

            <div className="space-y-2.5">
              {visibleTasks.length === 0 ? (
                <p className="py-2 text-xs text-slate-300/80">Hozircha vazifa yo‘q.</p>
              ) : (
                visibleTasks.map((task) => (
                  <button
                    key={task.id}
                    type="button"
                    onClick={() => onToggleTask(task.id)}
                    className="flex w-full items-center gap-2.5 text-left transition hover:opacity-90"
                  >
                    <span
                      className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-[5px] border transition ${
                        task.completed
                          ? 'border-blue-400 bg-blue-500 text-white shadow-[0_0_10px_rgba(59,130,246,0.7)]'
                          : 'border-white/35 bg-white/5'
                      }`}
                    >
                      {task.completed && <Check className="h-3 w-3 stroke-[3]" />}
                    </span>
                    <span
                      className={`truncate text-[12.5px] ${
                        task.completed ? 'text-slate-200' : 'text-slate-100/90'
                      }`}
                    >
                      {task.title}
                    </span>
                  </button>
                ))
              )}
            </div>

            <div className="mt-3.5 flex justify-end">
              <button
                type="button"
                onClick={onOpenTasksModal}
                className="inline-flex items-center gap-1 text-[12px] font-semibold text-sky-300 transition hover:text-white"
              >
                <span>Barchasi</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </aside>
        </div>
      </div>

      {/* === BOTTOM BAR: Left Ofis holati | Center Voice Popup + 5-Icon Dock === */}
      <div className="relative flex flex-col items-center gap-2.5">
        {/* Center-Bottom Active Voice Call Popup ("Labbay, xo'jayin!") */}
        {voicePopupOpen && activeEmp && (
          <div className="pointer-events-auto relative w-full max-w-[430px] rounded-[24px] border border-blue-300/35 bg-[#0e1736]/75 px-4 pb-3.5 pt-3 backdrop-blur-xl shadow-[0_20px_54px_-12px_rgba(0,0,0,0.8),0_0_32px_-8px_rgba(59,130,246,0.45),inset_0_1px_0_rgba(255,255,255,0.18)]">
            {/* Overlapping small avatar top-left + waveform + close X */}
            <div className="mb-2 flex items-center gap-2.5">
              <img
                src={activeEmp.avatar}
                alt={activeEmp.name}
                className="-mt-7 h-12 w-12 shrink-0 rounded-full object-cover ring-2 ring-blue-300/80 shadow-[0_6px_18px_rgba(0,0,0,0.6)]"
              />
              <div className="flex h-6 flex-1 items-center gap-[3px] overflow-hidden" aria-hidden="true">
                {WAVE_SEED.map((base, idx) => {
                  const activeBoost =
                    isListening || isSpeaking
                      ? Math.max(0.28, Math.min(1, audioLevel * 1.15 + Math.sin(idx * 0.9) * 0.25))
                      : 0.35;
                  const hPct = Math.max(14, Math.min(100, Math.round(base * activeBoost)));
                  return (
                    <span
                      key={idx}
                      className="w-[3px] rounded-full bg-gradient-to-t from-blue-500 to-sky-300 transition-all duration-100"
                      style={{ height: `${hPct}%` }}
                    />
                  );
                })}
              </div>
              <button
                type="button"
                onClick={onCloseVoicePopup}
                aria-label="Ovoz oynasini yopish"
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-slate-300 transition hover:bg-white/10 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Agent status header + message text + voice STT control */}
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={onToggleMic}
                disabled={isTranscribing || sendingAi}
                title={
                  isListening
                    ? 'Yozishni to‘xtatish va yuborish'
                    : isTranscribing
                      ? 'Ovoz matnga aylantirilmoqda...'
                      : `${activeEmp.name}ga ovozli gapirish`
                }
                aria-label={
                  isListening
                    ? 'Mikrofonni to‘xtatish'
                    : `${activeEmp.name}ga ovozli xabar yuborish`
                }
                className={`relative flex h-12 w-12 shrink-0 items-center justify-center rounded-full border text-white transition active:scale-95 disabled:opacity-60 ${
                  isListening
                    ? 'border-rose-300/90 bg-gradient-to-br from-rose-500 to-red-600 shadow-[0_0_24px_rgba(244,63,94,0.8)]'
                    : isTranscribing
                      ? 'border-amber-300/80 bg-gradient-to-br from-amber-500 to-orange-600 shadow-[0_0_20px_rgba(245,158,11,0.65)]'
                      : isSpeaking
                        ? 'border-sky-300/80 bg-gradient-to-br from-sky-400 to-blue-600 shadow-[0_0_24px_rgba(56,189,248,0.75)]'
                        : 'border-white/20 bg-blue-500/25 hover:border-blue-300/60 hover:bg-blue-500/40'
                }`}
              >
                {isTranscribing ? (
                  <Loader2 className="h-5 w-5 animate-spin" />
                ) : isListening ? (
                  <MicOff className="h-5 w-5 animate-pulse" />
                ) : isSpeaking ? (
                  <Volume2 className="h-5 w-5 animate-pulse" />
                ) : (
                  <Mic className="h-5 w-5 text-sky-100" />
                )}
              </button>

              <div className="min-w-0 flex-1">
                <p className="font-display text-[17px] font-bold leading-snug text-white">
                  {voiceHeadline}
                </p>
                <p className="line-clamp-3 text-[12.5px] text-slate-200/85">
                  {voiceSubtitle || `${activeEmp.name} bilan ovozli yoki matnli chat`}
                </p>
              </div>
            </div>

            {/* Direct text + voice chat composer */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                onQuickSend();
              }}
              className="mt-3 flex items-center gap-2 border-t border-white/10 pt-2.5"
            >
              <button
                type="button"
                onClick={onToggleMic}
                disabled={isTranscribing || sendingAi}
                title={isListening ? 'To‘xtatish va yuborish' : 'Ovozli xabar (ElevenLabs STT)'}
                aria-label={isListening ? 'Ovoz yozishni to‘xtatish' : 'Ovozli xabar yozish'}
                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border transition disabled:opacity-45 ${
                  isListening
                    ? 'border-rose-400/70 bg-rose-500 text-white shadow-[0_0_16px_rgba(244,63,94,0.6)]'
                    : isTranscribing
                      ? 'border-amber-400/60 bg-amber-500/25 text-amber-200'
                      : 'border-white/15 bg-white/10 text-sky-200 hover:bg-white/20 hover:text-white'
                }`}
              >
                {isTranscribing ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : isListening ? (
                  <MicOff className="h-4 w-4" />
                ) : (
                  <Mic className="h-4 w-4" />
                )}
              </button>
              <input
                type="text"
                value={quickDraft}
                onChange={(e) => onQuickDraftChange(e.target.value)}
                placeholder={
                  isListening
                    ? 'Gapiring... tugatgach mikrofonni qayta bosing'
                    : isTranscribing
                      ? 'Ovoz matnga aylantirilmoqda...'
                      : `${activeEmp.name}ga yozing yoki mikrofonni bosing...`
                }
                className="h-9 flex-1 rounded-xl border border-white/15 bg-black/30 px-3 text-[12.5px] text-white placeholder:text-slate-400 focus:border-blue-400/70 focus:outline-none"
              />
              <button
                type="submit"
                disabled={sendingAi || isTranscribing || !quickDraft.trim()}
                aria-label="Yuborish"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-blue-500 text-white transition hover:bg-blue-400 disabled:opacity-45"
              >
                <Send className="h-4 w-4" />
              </button>
            </form>
          </div>
        )}

        {/* Bottom row: Ofis holati (left) + 5-Icon Navigation Dock (center) */}
        <div className="flex w-full items-end justify-between gap-3">
          {/* Bottom-left Ofis holati Card */}
          <div
            className={`pointer-events-auto hidden items-center gap-3 rounded-[20px] px-4 py-2.5 sm:flex ${glassCard}`}
          >
            <span className="flex h-10 w-10 items-center justify-center rounded-full border border-white/20 bg-white/10 text-white">
              <Building2 className="h-5 w-5" />
            </span>
            <div className="leading-tight">
              <p className="text-[11px] font-medium text-slate-200/80">Ofis holati</p>
              <p
                className={`font-display text-[17px] font-bold ${
                  settings.officeActive ? 'text-emerald-400' : 'text-amber-300'
                }`}
              >
                {settings.officeActive ? 'Faol' : 'Tanaffus'}
              </p>
            </div>
            <div className="ml-1 flex h-6 items-center gap-[2px]" aria-hidden="true">
              {[25, 45, 78, 52, 95, 64, 38, 60, 28].map((h, i) => (
                <span
                  key={i}
                  className={`w-[2px] rounded-full ${
                    settings.officeActive ? 'bg-emerald-400/75' : 'bg-amber-300/60'
                  }`}
                  style={{ height: `${settings.officeActive ? h : 20}%` }}
                />
              ))}
            </div>
          </div>

          {/* Center Horizontal 5-Item Navigation Dock */}
          <nav
            aria-label="Virtual ofis boshqaruv paneli"
            className={`pointer-events-auto mx-auto flex items-center gap-1 rounded-[24px] px-2.5 py-2 sm:mx-0 sm:gap-2 sm:px-3.5 ${glassCard}`}
          >
            {[
              { id: 'chat' as DockSection, label: 'Chat', icon: MessageSquare, onClick: () => onSelectDock('chat') },
              { id: 'history' as DockSection, label: 'Suhbat tarixi', icon: History, onClick: () => onSelectDock('history') },
              { id: 'tasks' as DockSection, label: 'Topshiriq', icon: ClipboardCheck, onClick: () => onSelectDock('tasks') },
              { id: 'agents' as DockSection, label: 'Agentlar', icon: Users, onClick: () => onSelectDock('agents') },
              { id: 'settings' as DockSection, label: 'Sozlamalar', icon: Settings, onClick: () => onSelectDock('settings') },
            ].map((item) => {
              const Icon = item.icon;
              const isActive =
                item.id === 'chat'
                  ? activeDock === 'chat' || voicePopupOpen
                  : activeDock === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={item.onClick}
                  className={`group flex min-w-[66px] flex-col items-center gap-1 rounded-2xl px-2.5 py-1.5 text-[11px] font-medium transition sm:min-w-[82px] sm:px-3 ${
                    isActive
                      ? 'bg-gradient-to-b from-blue-500 to-indigo-600 text-white shadow-[0_0_24px_-2px_rgba(59,130,246,0.9),inset_0_1px_0_rgba(255,255,255,0.35)]'
                      : 'text-slate-200/85 hover:bg-white/10 hover:text-white'
                  }`}
                >
                  <Icon className="h-[19px] w-[19px]" />
                  <span className="whitespace-nowrap">{item.label}</span>
                </button>
              );
            })}
          </nav>

          {/* Right spacer balancing left card so dock stays dead-center on desktop */}
          <div className="hidden w-[180px] sm:block" aria-hidden="true" />
        </div>
      </div>
    </div>
  );
};
