import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { AlertTriangle, RefreshCw, X } from 'lucide-react';
import type { AgentChatSnapshot } from '../types';
import {
  fetchAgentChatContext,
  sendAgentChatMessage,
  streamAgentChatMessage,
} from '../services/api';
import { VirtualOffice3D } from '../components/virtual-office/VirtualOffice3D';
import { PhotorealOfficeStage } from '../components/virtual-office/PhotorealOfficeStage';
import {
  VirtualOfficeHUD,
  type DockSection,
  type WeatherInfo,
} from '../components/virtual-office/VirtualOfficeHUD';
import {
  AgentsAdminModal,
  AnalyticsModal,
  HistoryChatModal,
  NotificationsPopover,
  SettingsModal,
  TasksModal,
} from '../components/virtual-office/OfficeModals';
import {
  getCommandAckReply,
  markUserInteracted,
  parseEmployeeCommand,
  speakEmployeeText,
  unlockAudioPlayback,
  type EmployeePhysicalCommand,
  type TtsErrorInfo,
} from '../components/virtual-office/officeVoice';
import {
  AVATAR_POOL,
  DEFAULT_SETTINGS,
  GREETING_BY_LANG,
  INITIAL_COLLOQUIES,
  INITIAL_EMPLOYEES,
  INITIAL_NOTIFICATIONS,
  INITIAL_TASKS,
  buildLocalGreetingReply,
  formatOfficeTime,
  type ColleagueDialogue,
  type EmployeeActivity,
  type EmployeePosture,
  type OfficeChatMessage,
  type OfficeNotification,
  type OfficeSettings,
  type OfficeTask,
  type VirtualEmployee,
} from '../components/virtual-office/types';

interface AgentChatViewProps {
  onNotify?: (tone: 'success' | 'error' | 'info', message: string) => void;
}

const STORAGE_KEYS = {
  employees: 'agent_vo_employees_v8',
  tasks: 'agent_vo_tasks_v2',
  messages: 'agent_vo_messages_v1',
  colleagueLogs: 'agent_vo_colleagues_v1',
  notifications: 'agent_vo_notifications_v1',
  settings: 'agent_vo_settings_v6',
};

function readJsonStorage<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as T;
    return parsed ?? fallback;
  } catch {
    return fallback;
  }
}

function hydrateEmployees(): VirtualEmployee[] {
  const saved = readJsonStorage<VirtualEmployee[] | null>(STORAGE_KEYS.employees, null);
  if (!Array.isArray(saved) || saved.length === 0) return INITIAL_EMPLOYEES;

  const baseById = new Map(INITIAL_EMPLOYEES.map((e) => [e.id, e]));
  return saved.slice(0, 10).map((emp, idx) => {
    const fresh = baseById.get(emp.id);
    return {
      ...emp,
      avatar:
        fresh?.avatar ||
        (typeof emp.avatar === 'string' &&
        (emp.avatar.startsWith('data:') || emp.avatar.startsWith('/') || emp.avatar.startsWith('http'))
          ? emp.avatar
          : AVATAR_POOL[idx % AVATAR_POOL.length]),
      statusKind: fresh?.statusKind ?? emp.statusKind,
      statusLabel: fresh?.statusLabel ?? emp.statusLabel,
      telegramActive: fresh?.telegramActive ?? false,
      voiceName: fresh?.voiceName ?? emp.voiceName,
      gender: fresh?.gender ?? emp.gender,
      outfitColor: fresh?.outfitColor ?? emp.outfitColor,
      accentColor: fresh?.accentColor ?? emp.accentColor,
      hairColor: fresh?.hairColor ?? emp.hairColor,
      skinColor: fresh?.skinColor ?? emp.skinColor,
      memory: Array.isArray(emp.memory) ? emp.memory : [],
    };
  });
}

function wmoToSafeCode(code: unknown): number {
  const n = Number(code);
  return Number.isFinite(n) ? n : 2;
}

const TEAM_CHECKIN_TEMPLATES: Array<{
  from: string;
  to: string;
  text: (fromName: string, toName: string, openTaskTitle?: string) => string;
  reply: (toName: string, fromName: string) => string;
}> = [
  {
    from: 'javlon',
    to: 'sardor',
    text: (_f, t) => `${t}, backend API va server barqarorligini bir tekshirib ber.`,
    reply: (_t, f) => `${f}, API ishlayapti, javob berish tezligi me’yorda. Autentifikatsiya qismini ham ko‘zdan kechiryapman.`,
  },
  {
    from: 'javlon',
    to: 'madina',
    text: (_f, t, open) =>
      `${t}, ${open ? `"${open}"` : 'bugungi hisobot'} bo‘yicha raqamlar tayyormi?`,
    reply: (_t, f) =>
      `${f}, tahlil deyarli tayyor. Foydalanuvchi faolligi va konversiyada ijobiy o‘sish bor.`,
  },
  {
    from: 'madina',
    to: 'aziz',
    text: (_f, t) => `${t}, oxirgi kampaniya bo‘yicha auditoriya qiziqishi sezilarli oshgan.`,
    reply: (_t, f) => `${f}, ajoyib yangilik! Keyingi kreativ postlarni ham shu yo‘nalishda tayyorlayman.`,
  },
  {
    from: 'javlon',
    to: 'aziz',
    text: (_f, t) => `${t}, marketing kampaniyasi rejasini xo‘jayinga taqdim etishga tayyormi?`,
    reply: (_t, f) => `${f}, ha, asosiy g‘oyalar va byudjet taqsimoti tayyor.`,
  },
];

export function AgentChatView({ onNotify }: AgentChatViewProps) {
  const { agentId: routeAgentId } = useParams<{ agentId?: string }>();
  const navigate = useNavigate();
  const rootRef = useRef<HTMLDivElement | null>(null);

  const [employees, setEmployees] = useState<VirtualEmployee[]>(() => hydrateEmployees());
  const [tasks, setTasks] = useState<OfficeTask[]>(() => {
    const saved = readJsonStorage<OfficeTask[]>(STORAGE_KEYS.tasks, INITIAL_TASKS);
    return Array.isArray(saved) ? saved : INITIAL_TASKS;
  });
  const [messages, setMessages] = useState<OfficeChatMessage[]>(() => {
    const saved = readJsonStorage<OfficeChatMessage[]>(STORAGE_KEYS.messages, []);
    return Array.isArray(saved) ? saved : [];
  });
  const [colleagueLogs, setColleagueLogs] = useState<ColleagueDialogue[]>(() => {
    const saved = readJsonStorage<ColleagueDialogue[]>(
      STORAGE_KEYS.colleagueLogs,
      INITIAL_COLLOQUIES
    );
    return Array.isArray(saved) ? saved : INITIAL_COLLOQUIES;
  });
  const [notifications, setNotifications] = useState<OfficeNotification[]>(() => {
    const saved = readJsonStorage<OfficeNotification[]>(
      STORAGE_KEYS.notifications,
      INITIAL_NOTIFICATIONS
    );
    return Array.isArray(saved) ? saved : INITIAL_NOTIFICATIONS;
  });
  const [settings, setSettings] = useState<OfficeSettings>(() => {
    const saved = readJsonStorage<Partial<OfficeSettings>>(STORAGE_KEYS.settings, {});
    const safeLang =
      saved.language === 'tr' || saved.language === 'ru'
        ? 'uz'
        : saved.language ?? DEFAULT_SETTINGS.language;
    const safeEngine: OfficeSettings['ttsEngine'] =
      saved.ttsEngine === 'off' ? 'off' : 'gemini';
    return {
      ...DEFAULT_SETTINGS,
      ...saved,
      ttsEngine: safeEngine,
      language: safeLang,
      lowQuality:
        typeof saved.lowQuality === 'boolean'
          ? saved.lowQuality
          : DEFAULT_SETTINGS.lowQuality,
      fpsTarget:
        saved.fpsTarget === 30 || saved.fpsTarget === 60
          ? saved.fpsTarget
          : DEFAULT_SETTINGS.fpsTarget,
    };
  });

  // Initial state matches the reference screenshot 1:1 (Javlon facing boss with glowing popup)
  const [activeEmployeeId, setActiveEmployeeId] = useState<string | null>(() => {
    if (routeAgentId && INITIAL_EMPLOYEES.some((e) => e.id === routeAgentId || e.personaId === routeAgentId)) {
      const hit = INITIAL_EMPLOYEES.find((e) => e.id === routeAgentId || e.personaId === routeAgentId);
      return hit?.id ?? 'javlon';
    }
    return 'javlon';
  });
  const [focusedView, setFocusedView] = useState(false);
  const [voicePopupOpen, setVoicePopupOpen] = useState(true);
  const [voiceHeadline, setVoiceHeadline] = useState(GREETING_BY_LANG.uz.title);
  const [voiceSubtitle, setVoiceSubtitle] = useState(GREETING_BY_LANG.uz.subtitle);
  const [quickDraft, setQuickDraft] = useState('');
  const [sendingAi, setSendingAi] = useState(false);

  const [isSpeaking, setIsSpeaking] = useState(false);
  const [audioLevel, setAudioLevel] = useState(0);
  const [speakingLevel, setSpeakingLevel] = useState(0);
  const [ttsError, setTtsError] = useState<TtsErrorInfo | null>(null);

  const [employeeActivities, setEmployeeActivities] = useState<Record<string, EmployeeActivity>>({});
  const [employeePostures, setEmployeePostures] = useState<Record<string, EmployeePosture>>({});
  const [colleaguePair, setColleaguePair] = useState<{ fromId: string; toId: string; at: number } | null>(null);
  const [resetCameraSignal, setResetCameraSignal] = useState(0);
  const [isFullscreen, setIsFullscreen] = useState(false);

  // Modals / Popovers
  const [activeDock, setActiveDock] = useState<DockSection>('chat');
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [tasksOpen, setTasksOpen] = useState(false);
  const [agentsAdminOpen, setAgentsAdminOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [analyticsOpen, setAnalyticsOpen] = useState(false);

  // Live Clock & Weather & Backend Snapshot
  const [now, setNow] = useState(() => new Date());
  const [weather, setWeather] = useState<WeatherInfo>({
    tempC: 8,
    code: 2,
    city: settings.city || 'Toshkent',
  });
  const [snapshot, setSnapshot] = useState<AgentChatSnapshot | null>(null);

  // Imperative refs for speech cleanup & fresh async callbacks
  const chatAbortRef = useRef<AbortController | null>(null);
  const ttsAbortRef = useRef<AbortController | null>(null);
  const ttsStopRef = useRef<(() => void) | null>(null);
  const lastTtsRef = useRef<{ employee: VirtualEmployee; text: string } | null>(null);
  const employeesRef = useRef(employees);
  const settingsRef = useRef(settings);
  const messagesRef = useRef(messages);
  const tasksRef = useRef(tasks);

  employeesRef.current = employees;
  settingsRef.current = settings;
  messagesRef.current = messages;
  tasksRef.current = tasks;

  // Unlock Web Audio playback cleanly on the user's first interaction for Gemini TTS (uz-UZ)
  useEffect(() => {
    const unlockOnce = () => {
      markUserInteracted();
    };
    window.addEventListener('pointerdown', unlockOnce, { once: true, passive: true });
    window.addEventListener('keydown', unlockOnce, { once: true, passive: true });
    return () => {
      window.removeEventListener('pointerdown', unlockOnce);
      window.removeEventListener('keydown', unlockOnce);
    };
  }, []);

  // Persist changes to localStorage
  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEYS.employees, JSON.stringify(employees));
    } catch {
      // ignore quota errors
    }
  }, [employees]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEYS.tasks, JSON.stringify(tasks));
    } catch {
      // ignore quota errors
    }
  }, [tasks]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEYS.messages, JSON.stringify(messages.slice(-200)));
    } catch {
      // ignore quota errors
    }
  }, [messages]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEYS.colleagueLogs, JSON.stringify(colleagueLogs.slice(-80)));
    } catch {
      // ignore quota errors
    }
  }, [colleagueLogs]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEYS.notifications, JSON.stringify(notifications.slice(-40)));
    } catch {
      // ignore quota errors
    }
  }, [notifications]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEYS.settings, JSON.stringify(settings));
    } catch {
      // ignore quota errors
    }
  }, [settings]);

  // Sync route param -> selected employee
  useEffect(() => {
    if (!routeAgentId) return;
    const hit = employees.find((e) => e.id === routeAgentId || e.personaId === routeAgentId);
    if (hit && hit.id !== activeEmployeeId) {
      setActiveEmployeeId(hit.id);
      setVoicePopupOpen(true);
    }
  }, [routeAgentId, employees, activeEmployeeId]);

  // Live clock
  useEffect(() => {
    const t = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(t);
  }, []);

  // Silent backend snapshot for AnalyticsModal
  useEffect(() => {
    let active = true;
    void fetchAgentChatContext().then((res) => {
      if (active && res.ok && res.data?.snapshot) {
        setSnapshot(res.data.snapshot);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  // Live weather from Open-Meteo (free, no API key)
  useEffect(() => {
    const city = (settings.city || 'Toshkent').trim();
    if (!city) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const geoRes = await fetch(
          `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(city)}&count=1&language=en`,
          { signal: controller.signal }
        );
        if (!geoRes.ok) return;
        const geoJson = (await geoRes.json()) as {
          results?: Array<{ latitude: number; longitude: number; name: string }>;
        };
        const hit = geoJson.results?.[0];
        if (!hit) return;

        const wxRes = await fetch(
          `https://api.open-meteo.com/v1/forecast?latitude=${hit.latitude}&longitude=${hit.longitude}&current=temperature_2m,weather_code`,
          { signal: controller.signal }
        );
        if (!wxRes.ok) return;
        const wxJson = (await wxRes.json()) as {
          current?: { temperature_2m?: number; weather_code?: number };
        };
        if (typeof wxJson.current?.temperature_2m === 'number') {
          setWeather({
            tempC: wxJson.current.temperature_2m,
            code: wmoToSafeCode(wxJson.current.weather_code),
            city: hit.name || city,
          });
        }
      } catch {
        // Keep last valid weather quietly
      }
    }, 350);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [settings.city]);

  // Fullscreen state tracking
  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const pushNotification = useCallback(
    (title: string, detail: string, tone: OfficeNotification['tone'] = 'info') => {
      const item: OfficeNotification = {
        id: `notif-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        title,
        detail,
        timestamp: formatOfficeTime(new Date()),
        read: false,
        tone,
      };
      setNotifications((prev) => [item, ...prev.slice(0, 39)]);
    },
    []
  );

  const stopSpeaking = useCallback(() => {
    ttsAbortRef.current?.abort();
    ttsAbortRef.current = null;
    ttsStopRef.current?.();
    ttsStopRef.current = null;
    setIsSpeaking(false);
    setSpeakingLevel(0);
    setAudioLevel(0);
  }, []);

  const speakForEmployee = useCallback(
    async (employee: VirtualEmployee, text: string) => {
      stopSpeaking();
      if (settingsRef.current.ttsEngine === 'off') return;
      lastTtsRef.current = { employee, text };
      setTtsError(null);
      const ctrl = new AbortController();
      ttsAbortRef.current = ctrl;
      setIsSpeaking(false);

      const handle = await speakEmployeeText({
        text,
        employee,
        lang: settingsRef.current.language,
        engine: settingsRef.current.ttsEngine,
        signal: ctrl.signal,
        onStart: () => {
          setTtsError(null);
          setIsSpeaking(true);
        },
        onAudioLevel: (lvl) => {
          setSpeakingLevel(lvl);
          setAudioLevel(lvl);
        },
        onError: (errInfo) => {
          if (ttsAbortRef.current !== ctrl) return;
          setIsSpeaking(false);
          setSpeakingLevel(0);
          setAudioLevel(0);
          setTtsError(errInfo);
          onNotify?.(
            'error',
            `${errInfo.title}${errInfo.apiMessage ? ` — ${errInfo.apiMessage}` : ''}`
          );
          pushNotification('Ovoz (TTS) xatoligi', `${errInfo.title}${errInfo.status ? ` [HTTP ${errInfo.status}]` : ''}`, 'warning');
        },
        onEnd: () => {
          if (ttsAbortRef.current === ctrl) {
            setIsSpeaking(false);
            setSpeakingLevel(0);
            setAudioLevel(0);
          }
        },
      });
      ttsStopRef.current = handle.stop;
    },
    [onNotify, pushNotification, stopSpeaking]
  );

  // Cleanup chat & speech streams on unmount
  useEffect(() => {
    return () => {
      chatAbortRef.current?.abort();
      stopSpeaking();
    };
  }, [stopSpeaking]);

  const callEmployee = useCallback(
    (empId: string, speakGreeting = true, zoomFocus = true) => {
      const emp = employeesRef.current.find((e) => e.id === empId);
      if (!emp) return;
      const greet = GREETING_BY_LANG[settingsRef.current.language] ?? GREETING_BY_LANG.uz;
      setActiveEmployeeId(emp.id);
      setVoicePopupOpen(true);
      if (zoomFocus) setFocusedView(true);
      setVoiceHeadline(greet.title);
      setVoiceSubtitle(greet.subtitle);
      setActiveDock('chat');

      if (routeAgentId && routeAgentId !== emp.id) {
        navigate(`/agent-chat/${emp.id}`, { replace: true });
      }

      if (speakGreeting && settingsRef.current.autoSpeakReply) {
        void speakForEmployee(emp, greet.spoken);
      }
    },
    [navigate, routeAgentId, speakForEmployee]
  );

  const handlePostureChange = useCallback((empId: string, posture: EmployeePosture) => {
    setEmployeePostures((prev) => (prev[empId] === posture ? prev : { ...prev, [empId]: posture }));
  }, []);

  const executePhysicalCommand = useCallback(
    (emp: VirtualEmployee, cmd: EmployeePhysicalCommand, rawText: string, source: 'voice' | 'text') => {
      const nextPosture: EmployeePosture =
        cmd === 'stand' ? 'standing' : cmd === 'walk' ? 'walking_to_boss' : 'returning';
      handlePostureChange(emp.id, nextPosture);

      const ack = getCommandAckReply(emp, cmd);
      const ts = formatOfficeTime(new Date());
      setActiveEmployeeId(emp.id);
      setVoicePopupOpen(true);
      setVoiceHeadline(`${emp.name}:`);
      setVoiceSubtitle(ack);
      setMessages((prev) => [
        ...prev,
        {
          id: `m-u-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          employeeId: emp.id,
          role: 'user',
          text: rawText,
          timestamp: ts,
          source,
        },
        {
          id: `m-a-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          employeeId: emp.id,
          role: 'assistant',
          text: ack,
          timestamp: ts,
          source,
        },
      ]);

      if (settingsRef.current.autoSpeakReply) {
        void speakForEmployee(emp, ack);
      }
    },
    [handlePostureChange, speakForEmployee]
  );

  const handleSendToEmployee = useCallback(
    async (empId: string, rawText: string, source: 'voice' | 'text' = 'text') => {
      const text = rawText.trim();
      if (!text) return;
      const emp = employeesRef.current.find((e) => e.id === empId);
      if (!emp) return;

      // 1) Execute physical commands (stand / walk / return) immediately at 0ms synced with voice!
      const cmd = parseEmployeeCommand(text);
      if (cmd) {
        executePhysicalCommand(emp, cmd, text, source);
        return;
      }

      // 2) Only Javlon is active for Telegram + AI text chat; others remain passive in the office
      if (emp.id !== 'javlon' && !emp.telegramActive) {
        const tsPassive = formatOfficeTime(new Date());
        const passiveReply =
          'Hozircha men passiv (ofisda) holatdaman. Telegram va faol chat uchun Javlonga murojaat qiling.';
        setActiveEmployeeId(emp.id);
        setVoicePopupOpen(true);
        setVoiceHeadline(`${emp.name}:`);
        setVoiceSubtitle(passiveReply);
        setMessages((prev) => [
          ...prev,
          {
            id: `m-u-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
            employeeId: emp.id,
            role: 'user',
            text,
            timestamp: tsPassive,
            source,
          },
          {
            id: `m-a-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
            employeeId: emp.id,
            role: 'assistant',
            text: passiveReply,
            timestamp: tsPassive,
            source,
          },
        ]);
        if (settingsRef.current.autoSpeakReply) {
          void speakForEmployee(emp, passiveReply);
        }
        return;
      }

      chatAbortRef.current?.abort();
      const requestCtrl = new AbortController();
      chatAbortRef.current = requestCtrl;

      const ts = formatOfficeTime(new Date());
      const userMsg: OfficeChatMessage = {
        id: `m-u-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        employeeId: emp.id,
        role: 'user',
        text,
        timestamp: ts,
        source,
      };
      const aiMsgId = `m-a-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;

      setActiveEmployeeId(emp.id);
      setVoicePopupOpen(true);
      setVoiceHeadline(`${emp.name}:`);
      setVoiceSubtitle('');
      setMessages((prev) => [
        ...prev,
        userMsg,
        {
          id: aiMsgId,
          employeeId: emp.id,
          role: 'assistant',
          text: '',
          timestamp: ts,
          source,
        },
      ]);
      setSendingAi(true);

      const empHistory = messagesRef.current
        .filter((m) => m.employeeId === emp.id && !m.isError && m.text.trim())
        .slice(-10)
        .map((m) => ({ role: m.role, text: m.text, time: m.timestamp }));

      const currentTasks = tasksRef.current;
      const tasksSummary = currentTasks
        .filter((t) => emp.telegramActive || t.assigneeId === emp.id)
        .map((t) => `- ${t.title} [${t.completed ? 'bajarilgan' : 'faol'}]`)
        .join('\n');

      const requestPayload = {
        message: text,
        agentMode: emp.personaId,
        history: empHistory,
        customEmployee: {
          name: emp.name,
          role: emp.role,
          systemPrompt: emp.systemPrompt,
          tasksSummary,
          language: settingsRef.current.language,
        },
      };

      const sleep = (ms: number) => new Promise((r) => window.setTimeout(r, ms));
      const isRetryableStatus = (status?: number) =>
        status === undefined || status === 0 || status === 502 || status === 503 || status === 504;

      try {
        let finalReply = '';
        let lastErrMessage = '';
        let serverBusy = false;

        // 2) Try streaming endpoint up to 2 attempts with quick backoff on 502/503/network error
        for (let attempt = 0; attempt < 2; attempt++) {
          if (requestCtrl.signal.aborted) return;
          if (attempt > 0) {
            setVoiceSubtitle('Server band, qayta urinilmoqda...');
            await sleep(380);
            if (requestCtrl.signal.aborted) return;
          }

          const streamRes = await streamAgentChatMessage(
            requestPayload,
            {
              onDelta: (_chunk, accumulated) => {
                if (requestCtrl.signal.aborted) return;
                setVoiceSubtitle(accumulated);
                setMessages((prev) =>
                  prev.map((m) => (m.id === aiMsgId ? { ...m, text: accumulated } : m))
                );
              },
            },
            requestCtrl.signal
          );

          if (streamRes.reply.trim()) {
            finalReply = streamRes.reply.trim();
            break;
          }
          lastErrMessage = streamRes.message || lastErrMessage;
          if (isRetryableStatus(streamRes.status)) {
            serverBusy = streamRes.status === 502 || streamRes.status === 503 || streamRes.status === 504;
          } else {
            break;
          }
        }

        // 3) Unary fallback if SSE stream returned empty or failed
        if (!finalReply && !requestCtrl.signal.aborted) {
          const unaryRes = await sendAgentChatMessage(requestPayload);
          if (unaryRes.ok && unaryRes.data?.reply?.trim()) {
            finalReply = unaryRes.data.reply.trim();
          } else {
            lastErrMessage = unaryRes.message || lastErrMessage;
            if (unaryRes.status === 502 || unaryRes.status === 503 || unaryRes.status === 504) {
              serverBusy = true;
            }
          }
        }

        if (requestCtrl.signal.aborted) return;

        let usedFallback = false;
        if (!finalReply) {
          usedFallback = true;
          finalReply = buildLocalGreetingReply(
            emp,
            currentTasks,
            employeesRef.current,
            settingsRef.current.language
          );
          const busyNote = serverBusy
            ? 'Server band — qisqa ofis holati bilan javob berildi.'
            : lastErrMessage || 'Server vaqtincha javob bermadi — qisqa ofis javobi berildi.';
          pushNotification(`${emp.name} — server holati`, busyNote, 'warning');
          onNotify?.(serverBusy ? 'error' : 'info', busyNote);
        }

        setMessages((prev) =>
          prev.map((m) =>
            m.id === aiMsgId
              ? { ...m, text: finalReply, timestamp: formatOfficeTime(new Date()) }
              : m
          )
        );
        setVoiceHeadline(`${emp.name}:`);
        setVoiceSubtitle(finalReply);

        setEmployees((prev) =>
          prev.map((item) =>
            item.id === emp.id
              ? {
                  ...item,
                  memory: [...item.memory.slice(-6), `${ts}: ${text.slice(0, 72)}`],
                }
              : item
          )
        );

        if (usedFallback && !serverBusy) {
          // Notification already sent above
        }

        if (settingsRef.current.autoSpeakReply) {
          void speakForEmployee(emp, finalReply);
        }
      } catch {
        if (requestCtrl.signal.aborted) return;
        const fallback = buildLocalGreetingReply(
          emp,
          currentTasks,
          employeesRef.current,
          settingsRef.current.language
        );
        setMessages((prev) =>
          prev.map((m) => (m.id === aiMsgId ? { ...m, text: fallback } : m))
        );
        setVoiceHeadline(`${emp.name}:`);
        setVoiceSubtitle(fallback);
        onNotify?.('error', 'Server band — qisqa ofis javobi berildi.');
        if (settingsRef.current.autoSpeakReply) {
          void speakForEmployee(emp, fallback);
        }
      } finally {
        if (chatAbortRef.current === requestCtrl) {
          chatAbortRef.current = null;
          setSendingAi(false);
        }
      }
    },
    [executePhysicalCommand, onNotify, pushNotification, speakForEmployee]
  );


  const handleQuickSend = useCallback(() => {
    unlockAudioPlayback();
    const text = quickDraft.trim();
    if (!text || sendingAi) return;
    setQuickDraft('');
    const targetId = activeEmployeeId ?? employees[0]?.id;
    if (!targetId) return;
    void handleSendToEmployee(targetId, text, 'text');
  }, [activeEmployeeId, employees, handleSendToEmployee, quickDraft, sendingAi]);

  const handleToggleTask = useCallback(
    (taskId: string) => {
      setTasks((prev) =>
        prev.map((t) => {
          if (t.id !== taskId) return t;
          const nextDone = !t.completed;
          if (nextDone) {
            pushNotification('Vazifa bajarildi', `"${t.title}" yakunlandi.`, 'success');
          }
          return { ...t, completed: nextDone };
        })
      );
    },
    [pushNotification]
  );

  const handleAddTask = useCallback(
    (title: string, assigneeId: string, priority: OfficeTask['priority']) => {
      const next: OfficeTask = {
        id: `task-${Date.now()}`,
        title,
        completed: false,
        assigneeId,
        priority,
        dueLabel: 'Bugun',
        createdAt: formatOfficeTime(new Date()),
      };
      setTasks((prev) => [next, ...prev]);
      const owner = employees.find((e) => e.id === assigneeId)?.name ?? 'Jamoa';
      pushNotification('Yangi vazifa qo‘shildi', `${title} → ${owner}`, 'info');
      onNotify?.('success', `Vazifa ${owner}ga biriktirildi.`);
    },
    [employees, onNotify, pushNotification]
  );

  const handleDeleteTask = useCallback((taskId: string) => {
    setTasks((prev) => prev.filter((t) => t.id !== taskId));
  }, []);

  const handleTriggerTeamChat = useCallback(() => {
    const openTask = tasks.find((t) => !t.completed)?.title;
    const tpl = TEAM_CHECKIN_TEMPLATES[colleagueLogs.length % TEAM_CHECKIN_TEMPLATES.length];
    const fromEmp = employees.find((e) => e.id === tpl.from) ?? employees[0];
    const toEmp = employees.find((e) => e.id === tpl.to) ?? employees[1] ?? employees[0];
    if (!fromEmp || !toEmp || fromEmp.id === toEmp.id) return;

    const ts = formatOfficeTime(new Date());
    setColleaguePair({ fromId: fromEmp.id, toId: toEmp.id, at: Date.now() });
    setColleagueLogs((prev) => [
      {
        id: `col-${Date.now()}-1`,
        fromId: fromEmp.id,
        toId: toEmp.id,
        text: tpl.text(fromEmp.name, toEmp.name, openTask),
        timestamp: ts,
      },
      ...prev.slice(0, 78),
    ]);
    pushNotification(
      'Jamoa muloqoti',
      `${fromEmp.name} ${toEmp.name}dan vazifa holatini so‘radi.`,
      'info'
    );

    window.setTimeout(() => {
      setColleagueLogs((prev) => [
        {
          id: `col-${Date.now()}-2`,
          fromId: toEmp.id,
          toId: fromEmp.id,
          text: tpl.reply(toEmp.name, fromEmp.name),
          timestamp: formatOfficeTime(new Date()),
        },
        ...prev.slice(0, 78),
      ]);
    }, 1800);
  }, [colleagueLogs.length, employees, pushNotification, tasks]);


  const handleToggleFullscreen = useCallback(async () => {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else if (rootRef.current?.requestFullscreen) {
        await rootRef.current.requestFullscreen();
      }
    } catch {
      onNotify?.('info', 'To‘liq ekran rejimini brauzer ruxsat bermadi.');
    }
  }, [onNotify]);

  const handleSelectDock = useCallback(
    (dock: DockSection) => {
      setActiveDock(dock);
      setNotificationsOpen(false);
      if (dock === 'chat') {
        setVoicePopupOpen(true);
        if (!activeEmployeeId && employees[0]) setActiveEmployeeId(employees[0].id);
      } else if (dock === 'history') {
        setHistoryOpen(true);
      } else if (dock === 'tasks') {
        setTasksOpen(true);
      } else if (dock === 'agents') {
        setAgentsAdminOpen(true);
      } else if (dock === 'settings') {
        setSettingsOpen(true);
      }
    },
    [activeEmployeeId, employees]
  );

  const handleActivityChange = useCallback((empId: string, activity: EmployeeActivity) => {
    setEmployeeActivities((prev) => (prev[empId] === activity ? prev : { ...prev, [empId]: activity }));
  }, []);

  const unreadNotifications = useMemo(
    () => notifications.filter((n) => !n.read).length,
    [notifications]
  );

  return (
    <div
      ref={rootRef}
      className="relative h-full min-h-[600px] w-full overflow-hidden bg-[#060b18]"
    >
      {/* Default Photorealistic UE5 / MetaHuman AR Stage OR Optional Free-Orbit 3D Mode */}
      {settings.visualMode === 'threejs' ? (
        <VirtualOffice3D
          employees={employees}
          activeEmployeeId={voicePopupOpen ? activeEmployeeId : null}
          employeePostures={employeePostures}
          isListening={false}
          isSpeaking={isSpeaking}
          speakingLevel={speakingLevel}
          officeActive={settings.officeActive}
          fpsTarget={settings.fpsTarget}
          lowQuality={settings.lowQuality}
          resetCameraSignal={resetCameraSignal}
          colleaguePair={colleaguePair}
          onSelectEmployee={(id) => callEmployee(id, true, false)}
          onActivityChange={handleActivityChange}
          onPostureChange={handlePostureChange}
        />
      ) : (
        <PhotorealOfficeStage
          employees={employees}
          activeEmployeeId={activeEmployeeId}
          focusedView={focusedView}
          isListening={false}
          isSpeaking={isSpeaking}
          speakingLevel={speakingLevel}
          officeActive={settings.officeActive}
          resetCameraSignal={resetCameraSignal}
          colleaguePair={colleaguePair}
          onSelectEmployee={(id) => callEmployee(id, true, true)}
          onReturnToHub={() => setFocusedView(false)}
        />
      )}

      {/* Subtle radial edge vignette matching atmospheric reference */}
      <div
        className="pointer-events-none absolute inset-0 z-[2] bg-[radial-gradient(ellipse_at_center,transparent_58%,rgba(5,9,22,0.55)_100%)]"
        aria-hidden="true"
      />

      {/* Explicit Gemini TTS Error Banner (no silent fallback, no Turkish TTS) */}
      {ttsError ? (
        <div
          role="alert"
          className="absolute top-16 left-1/2 z-[60] flex w-[min(92vw,620px)] -translate-x-1/2 items-start gap-3 rounded-2xl border border-rose-400/50 bg-[#1a0b14]/95 px-4 py-3 text-rose-50 shadow-[0_14px_40px_rgba(0,0,0,0.65)] backdrop-blur-xl"
        >
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-rose-400" />
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-sm font-semibold text-rose-100">{ttsError.title}</p>
              {typeof ttsError.status === 'number' && ttsError.status > 0 ? (
                <span className="rounded-md bg-rose-500/25 px-2 py-0.5 font-mono text-[11px] font-semibold text-rose-200 ring-1 ring-rose-400/40">
                  HTTP {ttsError.status}
                </span>
              ) : null}
            </div>
            {ttsError.apiMessage ? (
              <p className="break-words font-mono text-[11.5px] leading-relaxed text-rose-200/85">
                {ttsError.apiMessage}
              </p>
            ) : null}
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {lastTtsRef.current ? (
              <button
                type="button"
                onClick={() => {
                  const last = lastTtsRef.current;
                  if (last) {
                    unlockAudioPlayback();
                    void speakForEmployee(last.employee, last.text);
                  }
                }}
                className="inline-flex items-center gap-1 rounded-lg bg-rose-500/25 px-2.5 py-1.5 text-xs font-semibold text-rose-100 ring-1 ring-rose-400/35 hover:bg-rose-500/40"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>Qayta</span>
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => setTtsError(null)}
              aria-label="Xatolikni yopish"
              className="rounded-lg p-1.5 text-rose-300 hover:bg-white/10 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      ) : null}

      {/* 1:1 Dark Glassmorphism HUD Overlay */}
      <VirtualOfficeHUD
        now={now}
        weather={weather}
        employees={employees}
        employeeActivities={employeeActivities}
        employeePostures={employeePostures}
        activeEmployeeId={activeEmployeeId}
        tasks={tasks}
        unreadNotifications={unreadNotifications}
        settings={settings}
        isFullscreen={isFullscreen}
        isListening={false}
        isSpeaking={isSpeaking}
        voicePopupOpen={voicePopupOpen}
        voiceHeadline={voiceHeadline}
        voiceSubtitle={voiceSubtitle}
        audioLevel={audioLevel}
        quickDraft={quickDraft}
        sendingAi={sendingAi}
        activeDock={activeDock}
        onQuickDraftChange={setQuickDraft}
        onQuickSend={handleQuickSend}
        onToggleOfficeActive={() =>
          setSettings((prev) => ({ ...prev, officeActive: !prev.officeActive }))
        }
        onSelectEmployee={(id) => callEmployee(id, true)}
        onToggleTask={handleToggleTask}
        onOpenTasksModal={() => {
          setActiveDock('tasks');
          setTasksOpen(true);
        }}
        onOpenAnalytics={() => setAnalyticsOpen(true)}
        onToggleNotifications={() => setNotificationsOpen((v) => !v)}
        onOpenSettings={() => {
          setActiveDock('settings');
          setSettingsOpen(true);
        }}
        onToggleFullscreen={() => {
          void handleToggleFullscreen();
        }}
        onCloseVoicePopup={() => {
          stopSpeaking();
          setVoicePopupOpen(false);
          setFocusedView(false);
        }}
        onSelectDock={handleSelectDock}
      />

      {/* Modals & Popovers */}
      <NotificationsPopover
        open={notificationsOpen}
        notifications={notifications}
        onMarkAllRead={() =>
          setNotifications((prev) => prev.map((n) => ({ ...n, read: true })))
        }
        onClose={() => setNotificationsOpen(false)}
      />

      <HistoryChatModal
        open={historyOpen}
        employees={employees}
        activeEmployeeId={activeEmployeeId ?? employees[0]?.id ?? 'javlon'}
        messages={messages}
        colleagueLogs={colleagueLogs}
        sending={sendingAi}
        onSelectEmployee={(id) => setActiveEmployeeId(id)}
        onSendMessage={(empId, text) => {
          void handleSendToEmployee(empId, text, 'text');
        }}
        onSpeakMessage={(empId, text) => {
          const emp = employees.find((e) => e.id === empId);
          if (emp) void speakForEmployee(emp, text);
        }}
        onTriggerTeamChat={handleTriggerTeamChat}
        onClearEmployeeHistory={(empId) => {
          setMessages((prev) => prev.filter((m) => m.employeeId !== empId));
          onNotify?.('info', 'Suhbat tarixi tozalandi.');
        }}
        onClose={() => {
          setHistoryOpen(false);
          setActiveDock('chat');
        }}
      />

      <TasksModal
        open={tasksOpen}
        tasks={tasks}
        employees={employees}
        onToggleTask={handleToggleTask}
        onAddTask={handleAddTask}
        onDeleteTask={handleDeleteTask}
        onClose={() => {
          setTasksOpen(false);
          setActiveDock('chat');
        }}
      />

      <AgentsAdminModal
        open={agentsAdminOpen}
        employees={employees}
        onSaveEmployee={(updated) => {
          setEmployees((prev) => prev.map((e) => (e.id === updated.id ? updated : e)));
          onNotify?.('success', `${updated.name} ma’lumotlari saqlandi.`);
        }}
        onAddEmployee={(created) => {
          setEmployees((prev) => [...prev.slice(0, 9), created]);
          pushNotification('Yangi xodim qo‘shildi', `${created.name} — ${created.role}`, 'success');
          onNotify?.('success', `${created.name} ofisga qo‘shildi.`);
        }}
        onDeleteEmployee={(id) => {
          setEmployees((prev) => prev.filter((e) => e.id !== id));
          if (activeEmployeeId === id) {
            setActiveEmployeeId(employees.find((e) => e.id !== id)?.id ?? null);
          }
          onNotify?.('info', 'Xodim ro‘yxatdan o‘chirildi.');
        }}
        onCallEmployee={(id) => callEmployee(id, true)}
        onClose={() => {
          setAgentsAdminOpen(false);
          setActiveDock('chat');
        }}
      />

      <SettingsModal
        open={settingsOpen}
        settings={settings}
        onChange={(patch) => setSettings((prev) => ({ ...prev, ...patch }))}
        onResetCamera={() => setResetCameraSignal((n) => n + 1)}
        onClose={() => {
          setSettingsOpen(false);
          setActiveDock('chat');
        }}
      />

      <AnalyticsModal
        open={analyticsOpen}
        employees={employees}
        tasks={tasks}
        messages={messages}
        colleagueLogs={colleagueLogs}
        snapshot={snapshot}
        onClose={() => setAnalyticsOpen(false)}
      />
    </div>
  );
}
