import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { AlertTriangle, RefreshCw, X } from 'lucide-react';
import type { AgentChatSnapshot, AgentPersonaId } from '../types';
import {
  clearAgentChatMessages,
  createOfficeTask,
  deleteOfficeTask,
  fetchAgentChatContext,
  fetchAgentChatMessages,
  fetchVirtualOfficeBootstrap,
  sendAgentChatMessage,
  streamAgentChatMessage,
  transcribeAgentSpeech,
  updateOfficeTask,
  updateVirtualOfficeAgent,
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
  isRouteActive?: boolean;
  routeAgentId?: string;
}

const PERSONA_TO_EMP_ID: Record<AgentPersonaId, string> = {
  commander: 'javlon',
  analyst: 'madina',
  sentinel: 'sardor',
  scout: 'aziz',
};

const SETTINGS_STORAGE_KEY = 'agent_vo_ui_prefs_v7';
const CHAT_PAGE_LIMIT = 40;
const MAX_MESSAGES_IN_STATE = 160;

function trimMessagesBound(list: OfficeChatMessage[]): OfficeChatMessage[] {
  return list.length > MAX_MESSAGES_IN_STATE
    ? list.slice(list.length - MAX_MESSAGES_IN_STATE)
    : list;
}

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

function hydrateDefaultEmployees(): VirtualEmployee[] {
  return INITIAL_EMPLOYEES.map((emp) => ({
    ...emp,
    telegramActive: emp.id === 'javlon',
    memory: [],
  }));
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

export function AgentChatView({
  onNotify,
  isRouteActive = true,
  routeAgentId: propRouteAgentId,
}: AgentChatViewProps) {
  const params = useParams<{ agentId?: string }>();
  const routeAgentId = propRouteAgentId ?? params.agentId;
  const navigate = useNavigate();
  const rootRef = useRef<HTMLDivElement | null>(null);

  const [employees, setEmployees] = useState<VirtualEmployee[]>(() => hydrateDefaultEmployees());
  const [tasks, setTasks] = useState<OfficeTask[]>([]);
  const [messages, setMessages] = useState<OfficeChatMessage[]>([]);
  const [messagesHasMore, setMessagesHasMore] = useState(false);
  const [messagesNextCursor, setMessagesNextCursor] = useState<number | null>(null);
  const [loadingEarlierMessages, setLoadingEarlierMessages] = useState(false);
  const [colleagueLogs, setColleagueLogs] = useState<ColleagueDialogue[]>(INITIAL_COLLOQUIES);
  const [notifications, setNotifications] = useState<OfficeNotification[]>(INITIAL_NOTIFICATIONS);
  const [settings, setSettings] = useState<OfficeSettings>(() => {
    const saved = readJsonStorage<Partial<OfficeSettings>>(SETTINGS_STORAGE_KEY, {});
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

  const [isListening, setIsListening] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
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

  // Imperative refs for speech cleanup, single-channel guards & fresh async callbacks
  const chatAbortRef = useRef<AbortController | null>(null);
  const historyLoadAbortRef = useRef<AbortController | null>(null);
  const streamRafRef = useRef<number>(0);
  const pendingStreamTextRef = useRef<string>('');
  const ttsAbortRef = useRef<AbortController | null>(null);
  const ttsStopRef = useRef<(() => void) | null>(null);
  const lastTtsRef = useRef<{ employee: VirtualEmployee; text: string } | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const micAudioCtxRef = useRef<AudioContext | null>(null);
  const micLevelRafRef = useRef<number>(0);
  const micAutoStopTimerRef = useRef<number | null>(null);
  const micChunksRef = useRef<Blob[]>([]);
  const micShouldTranscribeRef = useRef<boolean>(false);
  const micTargetEmpIdRef = useRef<string>('javlon');
  const handleSendRef = useRef<((empId: string, rawText: string, source?: 'voice' | 'text') => Promise<void>) | null>(null);
  const employeesRef = useRef(employees);
  const settingsRef = useRef(settings);
  const messagesRef = useRef(messages);
  const tasksRef = useRef(tasks);
  const messagesNextCursorRef = useRef<number | null>(messagesNextCursor);
  const loadingEarlierRef = useRef(loadingEarlierMessages);
  messagesNextCursorRef.current = messagesNextCursor;
  loadingEarlierRef.current = loadingEarlierMessages;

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

  // Hydrate authenticated user's isolated 4 agents, chat history, memories, and tasks from DB
  useEffect(() => {
    let active = true;
    void fetchVirtualOfficeBootstrap().then((res) => {
      if (!active || !res.ok || !res.data) return;
      const { agents, messages: dbMessages, memory, tasks: dbTasks } = res.data;

      if (Array.isArray(agents) && agents.length > 0) {
        const memByEmp = new Map<string, string[]>();
        for (const m of memory || []) {
          const list = memByEmp.get(m.employeeId) || [];
          list.push(`${m.key}: ${m.value}`);
          memByEmp.set(m.employeeId, list);
        }
        const byId = new Map(INITIAL_EMPLOYEES.map((e) => [e.id, e]));
        const hydrated = agents.map((ag, idx) => {
          const base = byId.get(ag.employeeId) || INITIAL_EMPLOYEES[idx % INITIAL_EMPLOYEES.length];
          return {
            ...base,
            id: ag.employeeId,
            personaId: ag.agentId,
            name: ag.name || base.name,
            role: ag.role || base.role,
            systemPrompt: ag.systemPrompt || base.systemPrompt,
            avatar: base.avatar || AVATAR_POOL[idx % AVATAR_POOL.length],
            statusKind: base.statusKind,
            statusLabel: ag.statusLabel || base.statusLabel,
            telegramActive: ag.employeeId === 'javlon',
            memory: (memByEmp.get(ag.employeeId) || []).slice(0, 12),
          };
        });
        setEmployees(hydrated);
        const postureMap: Record<string, EmployeePosture> = {};
        for (const ag of agents) {
          postureMap[ag.employeeId] = ag.posture === 'stand' ? 'standing' : 'seated';
        }
        setEmployeePostures((prev) => ({ ...prev, ...postureMap }));
      }

      if (Array.isArray(dbMessages)) {
        setMessages(
          trimMessagesBound(
            dbMessages.map((m) => ({
              id: m.id,
              cursorId: m.cursorId,
              employeeId: m.agentId ? (PERSONA_TO_EMP_ID[m.agentId] || 'javlon') : 'javlon',
              role: m.role,
              text: m.text,
              timestamp: m.timestamp,
              source: 'text',
              isError: m.isError,
            }))
          )
        );
        setMessagesHasMore(Boolean(res.data.messagesHasMore));
        setMessagesNextCursor(
          typeof res.data.messagesNextCursor === 'number' ? res.data.messagesNextCursor : null
        );
      }

      if (Array.isArray(dbTasks)) {
        setTasks(
          dbTasks.map((t) => ({
            id: t.id,
            title: t.title,
            completed: t.status === 'done',
            assigneeId: t.employeeId || 'javlon',
            priority: t.priority === 'high' ? 'high' : t.priority === 'low' ? 'low' : 'medium',
            dueLabel: t.dueLabel || 'Bugun',
            createdAt: t.dueLabel || 'Bugun',
          }))
        );
      }
    });
    return () => {
      active = false;
    };
  }, []);

  // Persist only non-sensitive UI visual/voice preferences locally
  useEffect(() => {
    try {
      window.localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
    } catch {
      // ignore quota errors
    }
  }, [settings]);

  // Sync route param -> selected employee
  useEffect(() => {
    if (!isRouteActive || !routeAgentId) return;
    const hit = employees.find((e) => e.id === routeAgentId || e.personaId === routeAgentId);
    if (hit && hit.id !== activeEmployeeId) {
      setActiveEmployeeId(hit.id);
      setVoicePopupOpen(true);
    }
  }, [isRouteActive, routeAgentId, employees, activeEmployeeId]);

  // Live clock synced to minute changes (paused while route is hidden)
  useEffect(() => {
    if (!isRouteActive) return;
    setNow(new Date());
    const t = window.setInterval(() => {
      setNow((prev) => {
        const next = new Date();
        return prev.getMinutes() === next.getMinutes() && prev.getHours() === next.getHours()
          ? prev
          : next;
      });
    }, 15_000);
    return () => window.clearInterval(t);
  }, [isRouteActive]);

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

  const cleanupMicResources = useCallback(() => {
    if (micAutoStopTimerRef.current !== null) {
      window.clearTimeout(micAutoStopTimerRef.current);
      micAutoStopTimerRef.current = null;
    }
    if (micLevelRafRef.current) {
      cancelAnimationFrame(micLevelRafRef.current);
      micLevelRafRef.current = 0;
    }
    if (micAudioCtxRef.current) {
      void micAudioCtxRef.current.close().catch(() => {});
      micAudioCtxRef.current = null;
    }
    if (mediaStreamRef.current) {
      for (const track of mediaStreamRef.current.getTracks()) {
        track.stop();
      }
      mediaStreamRef.current = null;
    }
    setAudioLevel(0);
  }, []);

  const stopMicRecording = useCallback(
    (shouldTranscribe: boolean) => {
      micShouldTranscribeRef.current = shouldTranscribe;
      const recorder = mediaRecorderRef.current;
      if (recorder && recorder.state !== 'inactive') {
        try {
          recorder.stop();
        } catch {
          cleanupMicResources();
          setIsListening(false);
        }
      } else {
        cleanupMicResources();
        setIsListening(false);
      }
    },
    [cleanupMicResources]
  );

  const handleToggleMic = useCallback(async () => {
    markUserInteracted();
    unlockAudioPlayback();

    if (isListening) {
      stopMicRecording(true);
      return;
    }
    if (isTranscribing || sendingAi) return;

    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      onNotify?.('error', 'Brauzeringiz mikrofon yozishni qo‘llab-quvvatlamaydi.');
      return;
    }

    stopSpeaking();
    const targetEmp =
      employeesRef.current.find((e) => e.id === activeEmployeeId) ?? employeesRef.current[0];
    if (!targetEmp) return;
    micTargetEmpIdRef.current = targetEmp.id;

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      mediaStreamRef.current = stream;

      const preferredTypes = [
        'audio/webm;codecs=opus',
        'audio/webm',
        'audio/mp4',
        'audio/ogg;codecs=opus',
      ];
      const chosenMime = preferredTypes.find((t) => MediaRecorder.isTypeSupported(t)) || '';
      const recorder = chosenMime
        ? new MediaRecorder(stream, { mimeType: chosenMime })
        : new MediaRecorder(stream);

      micChunksRef.current = [];
      micShouldTranscribeRef.current = true;
      mediaRecorderRef.current = recorder;

      // Live audio level meter for HUD waveform animation
      try {
        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        const ctx = new AudioCtx();
        micAudioCtxRef.current = ctx;
        const source = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        source.connect(analyser);
        const freq = new Uint8Array(analyser.frequencyBinCount);
        const pumpLevel = () => {
          analyser.getByteFrequencyData(freq);
          let sum = 0;
          for (let i = 0; i < freq.length; i++) sum += freq[i];
          const norm = Math.min(1, sum / (freq.length * 90));
          setAudioLevel(norm);
          micLevelRafRef.current = requestAnimationFrame(pumpLevel);
        };
        micLevelRafRef.current = requestAnimationFrame(pumpLevel);
      } catch {
        // Waveform animation is optional if AudioContext is unavailable
      }

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          micChunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = async () => {
        const shouldTranscribe = micShouldTranscribeRef.current;
        const chunks = micChunksRef.current.slice();
        const empId = micTargetEmpIdRef.current;
        const recMime = recorder.mimeType || chosenMime || 'audio/webm';
        micChunksRef.current = [];
        mediaRecorderRef.current = null;
        cleanupMicResources();
        setIsListening(false);

        if (!shouldTranscribe || chunks.length === 0) return;

        const emp = employeesRef.current.find((e) => e.id === empId) ?? employeesRef.current[0];
        if (!emp) return;

        const blob = new Blob(chunks, { type: recMime });
        if (blob.size < 250) {
          setVoiceSubtitle('Ovoz juda qisqa — qayta urinib ko‘ring.');
          return;
        }

        setIsTranscribing(true);
        setVoiceHeadline(`${emp.name}:`);
        setVoiceSubtitle('Ovoz matnga aylantirilmoqda...');

        try {
          const base64 = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onloadend = () => {
              const result = typeof reader.result === 'string' ? reader.result : '';
              const commaIdx = result.indexOf(',');
              resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
            };
            reader.onerror = () => reject(new Error('Audio o‘qishda xatolik'));
            reader.readAsDataURL(blob);
          });

          const ext = recMime.includes('mp4') ? 'm4a' : recMime.includes('ogg') ? 'ogg' : 'webm';
          const sttRes = await transcribeAgentSpeech({
            audioBase64: base64,
            mimeType: recMime.split(';')[0] || 'audio/webm',
            fileName: `voice.${ext}`,
            language: settingsRef.current.language || 'uz',
            agentId: emp.personaId,
          });

          if (!sttRes.ok || !sttRes.text.trim()) {
            const errMsg = sttRes.message || 'Ovozni tanib bo‘lmadi. Qayta gapiring.';
            setVoiceSubtitle(errMsg);
            onNotify?.('error', errMsg);
            return;
          }

          const transcript = sttRes.text.trim();
          setVoiceSubtitle(transcript);
          if (handleSendRef.current) {
            await handleSendRef.current(emp.id, transcript, 'voice');
          }
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Ovozni tanishda xatolik yuz berdi.';
          setVoiceSubtitle(msg);
          onNotify?.('error', msg);
        } finally {
          setIsTranscribing(false);
        }
      };

      recorder.start(200);
      setIsListening(true);
      setVoicePopupOpen(true);
      setVoiceHeadline(`${targetEmp.name} tinglamoqda...`);
      setVoiceSubtitle('Gapiring — tugatgach mikrofon tugmasini qayta bosing.');

      // Safety auto-stop after 45s so a forgotten recording doesn't run indefinitely
      micAutoStopTimerRef.current = window.setTimeout(() => {
        stopMicRecording(true);
      }, 45_000);
    } catch (err) {
      cleanupMicResources();
      setIsListening(false);
      const msg =
        err instanceof Error && err.name === 'NotAllowedError'
          ? 'Mikrofonga ruxsat berilmadi. Brauzer sozlamasidan ruxsat bering.'
          : 'Mikrofonni ishga tushirib bo‘lmadi.';
      onNotify?.('error', msg);
    }
  }, [
    activeEmployeeId,
    cleanupMicResources,
    isListening,
    isTranscribing,
    onNotify,
    sendingAi,
    stopMicRecording,
    stopSpeaking,
  ]);

  // Stop audio playback and microphone immediately when switching away from 3D Ofis
  useEffect(() => {
    if (!isRouteActive) {
      stopSpeaking();
      stopMicRecording(false);
    }
  }, [isRouteActive, stopMicRecording, stopSpeaking]);

  // Cleanup chat, history pagination, rAF, mic & speech streams on unmount
  useEffect(() => {
    return () => {
      chatAbortRef.current?.abort();
      chatAbortRef.current = null;
      historyLoadAbortRef.current?.abort();
      historyLoadAbortRef.current = null;
      if (streamRafRef.current) {
        cancelAnimationFrame(streamRafRef.current);
        streamRafRef.current = 0;
      }
      stopSpeaking();
      stopMicRecording(false);
    };
  }, [stopMicRecording, stopSpeaking]);

  const handleLoadEarlierMessages = useCallback(async (empId: string) => {
    if (loadingEarlierRef.current) return;
    const cursor = messagesNextCursorRef.current;
    if (cursor === null) {
      setMessagesHasMore(false);
      return;
    }

    historyLoadAbortRef.current?.abort();
    const ctrl = new AbortController();
    historyLoadAbortRef.current = ctrl;
    setLoadingEarlierMessages(true);

    try {
      const emp = employeesRef.current.find((e) => e.id === empId);
      const res = await fetchAgentChatMessages({
        limit: CHAT_PAGE_LIMIT,
        beforeId: cursor,
        signal: ctrl.signal,
        ...(emp?.personaId && messagesRef.current.length === 0 ? { agentId: emp.personaId } : {}),
      });
      if (ctrl.signal.aborted || !res.ok) return;

      const olderMapped: OfficeChatMessage[] = res.messages.map((m) => ({
        id: m.id,
        cursorId: m.cursorId,
        employeeId: m.agentId ? (PERSONA_TO_EMP_ID[m.agentId] || 'javlon') : 'javlon',
        role: m.role,
        text: m.text,
        timestamp: m.timestamp,
        source: 'text',
        isError: m.isError,
      }));

      setMessages((prev) => {
        const seen = new Set(prev.map((p) => p.id));
        const uniqueOlder = olderMapped.filter((m) => !seen.has(m.id));
        if (uniqueOlder.length === 0) return prev;
        const merged = [...uniqueOlder, ...prev];
        return merged.length > MAX_MESSAGES_IN_STATE
          ? merged.slice(0, MAX_MESSAGES_IN_STATE)
          : merged;
      });
      setMessagesHasMore(res.hasMore);
      setMessagesNextCursor(res.nextCursor);
    } finally {
      if (historyLoadAbortRef.current === ctrl) {
        historyLoadAbortRef.current = null;
        setLoadingEarlierMessages(false);
      }
    }
  }, []);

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
    if (posture === 'standing' || posture === 'seated') {
      void updateVirtualOfficeAgent(empId, {
        posture: posture === 'standing' ? 'stand' : 'sit',
      });
    }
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

      // 2) All 4 per-user agents (Javlon, Madina, Sardor, Aziz) respond using their own isolated DB context & rotated Gemini key pool.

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
      setMessages((prev) =>
        trimMessagesBound([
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
        ])
      );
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

          pendingStreamTextRef.current = '';
          const flushStreamText = () => {
            streamRafRef.current = 0;
            if (requestCtrl.signal.aborted) return;
            const latest = pendingStreamTextRef.current;
            setVoiceSubtitle(latest);
            setMessages((prev) =>
              prev.map((m) => (m.id === aiMsgId ? { ...m, text: latest } : m))
            );
          };

          const streamRes = await streamAgentChatMessage(
            requestPayload,
            {
              onDelta: (_chunk, accumulated) => {
                if (requestCtrl.signal.aborted) return;
                pendingStreamTextRef.current = accumulated;
                if (!streamRafRef.current) {
                  streamRafRef.current = requestAnimationFrame(flushStreamText);
                }
              },
            },
            requestCtrl.signal
          );
          if (streamRafRef.current) {
            cancelAnimationFrame(streamRafRef.current);
            streamRafRef.current = 0;
          }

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
          finalReply = serverBusy
            ? 'Server band, birozdan keyin urinib ko‘ring.'
            : lastErrMessage ||
              buildLocalGreetingReply(
                emp,
                currentTasks,
                employeesRef.current,
                settingsRef.current.language
              );
          const busyNote = serverBusy
            ? 'Server band, birozdan keyin urinib ko‘ring.'
            : lastErrMessage || 'Server vaqtincha javob bermadi.';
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
      const target = tasks.find((t) => t.id === taskId);
      if (!target) return;
      const nextDone = !target.completed;
      setTasks((prev) =>
        prev.map((t) => (t.id === taskId ? { ...t, completed: nextDone } : t))
      );
      if (nextDone) {
        pushNotification('Vazifa bajarildi', `"${target.title}" yakunlandi.`, 'success');
      }
      void updateOfficeTask(taskId, { status: nextDone ? 'done' : 'pending' });
    },
    [pushNotification, tasks]
  );

  const handleAddTask = useCallback(
    (title: string, assigneeId: string, priority: OfficeTask['priority']) => {
      const owner = employees.find((e) => e.id === assigneeId)?.name ?? 'Jamoa';
      void createOfficeTask({
        employeeId: assigneeId,
        title,
        status: 'pending',
        priority: priority === 'high' ? 'high' : priority === 'low' ? 'low' : 'normal',
        dueLabel: 'Bugun',
      }).then((res) => {
        if (res.ok && res.data) {
          const next: OfficeTask = {
            id: res.data.id,
            title: res.data.title,
            completed: res.data.status === 'done',
            assigneeId: res.data.employeeId,
            priority,
            dueLabel: res.data.dueLabel || 'Bugun',
            createdAt: formatOfficeTime(new Date()),
          };
          setTasks((prev) => [next, ...prev]);
          pushNotification('Yangi vazifa qo‘shildi', `${title} → ${owner}`, 'info');
          onNotify?.('success', `Vazifa ${owner}ga biriktirildi.`);
        } else {
          onNotify?.('error', res.message || 'Vazifani saqlab bo‘lmadi.');
        }
      });
    },
    [employees, onNotify, pushNotification]
  );

  const handleDeleteTask = useCallback((taskId: string) => {
    setTasks((prev) => prev.filter((t) => t.id !== taskId));
    void deleteOfficeTask(taskId);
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

  handleSendRef.current = handleSendToEmployee;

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
          isListening={isListening}
          isSpeaking={isSpeaking}
          speakingLevel={speakingLevel}
          officeActive={settings.officeActive}
          fpsTarget={settings.fpsTarget}
          lowQuality={settings.lowQuality}
          resetCameraSignal={resetCameraSignal}
          colleaguePair={colleaguePair}
          paused={!isRouteActive || historyOpen || tasksOpen || agentsAdminOpen || settingsOpen || analyticsOpen}
          onSelectEmployee={(id) => callEmployee(id, true, false)}
          onActivityChange={handleActivityChange}
          onPostureChange={handlePostureChange}
        />
      ) : (
        <PhotorealOfficeStage
          employees={employees}
          activeEmployeeId={activeEmployeeId}
          focusedView={focusedView}
          isListening={isListening}
          isSpeaking={isSpeaking}
          speakingLevel={speakingLevel}
          officeActive={settings.officeActive}
          resetCameraSignal={resetCameraSignal}
          colleaguePair={colleaguePair}
          onSelectEmployee={(id) => callEmployee(id, true, true)}
          onReturnToHub={() => setFocusedView(false)}
        />
      )}

      {isRouteActive ? (
        <>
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
        isListening={isListening}
        isTranscribing={isTranscribing}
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
        onToggleMic={() => {
          void handleToggleMic();
        }}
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
          stopMicRecording(false);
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
        hasMore={messagesHasMore}
        loadingMore={loadingEarlierMessages}
        onLoadEarlier={(empId) => {
          void handleLoadEarlierMessages(empId);
        }}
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
          const emp = employees.find((e) => e.id === empId);
          setMessages((prev) => prev.filter((m) => m.employeeId !== empId));
          if (emp?.personaId) {
            void clearAgentChatMessages(emp.personaId);
          }
          onNotify?.('info', 'Suhbat tarixi tozalandi.');
        }}
        onClose={() => {
          historyLoadAbortRef.current?.abort();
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
          void updateVirtualOfficeAgent(updated.personaId || updated.id, {
            name: updated.name,
            role: updated.role,
            systemPrompt: updated.systemPrompt,
            statusLabel: updated.statusLabel,
          });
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
        </>
      ) : null}
    </div>
  );
}
