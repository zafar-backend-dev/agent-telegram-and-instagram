import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { NavLink } from 'react-router-dom';
import {
  Sparkles,
  Send,
  RefreshCw,
  Trash2,
  Copy,
  Check,
  KeyRound,
  ArrowRight,
  Loader2,
  AlertTriangle,
  MessageSquare,
  HeartHandshake,
  Users,
  Terminal,
  Activity,
  BarChart3,
  ArrowUpRight,
  RotateCw,
  Download,
  FileText,
  Volume2,
  Square,
  Calendar,
  TrendingUp,
  Shield,
  Film,
  X,
} from 'lucide-react';
import farhodImg from '../assets/images/op_farhod_commander_v2_1798502464196.jpg';
import shaxnozaImg from '../assets/images/op_shaxnoza_analyst_1798502446060.jpg';
import diyorbekImg from '../assets/images/op_diyorbek_scout_1798502447423.jpg';
import madinaImg from '../assets/images/op_madina_sentinel_1798502446987.jpg';
import type {
  AgentChatMessage,
  AgentChatRequestMode,
  AgentChatSnapshot,
  AgentPersonaId,
  GeminiKeyItem,
  LogLevel,
} from '../types';
import { useAuth } from '../context/AuthContext';
import {
  clearAgentChatMessages,
  copyToClipboard,
  fetchAgentChatContext,
  fetchAgentChatMessages,
  formatUptime,
  nowTimeString,
  sendAgentChatMessage,
} from '../services/api';
import type { ToastItem } from '../components/ui/Controls';

interface AgentMeta {
  id: AgentPersonaId;
  fullName: string;
  shortName: string;
  role: string;
  shortDesc: string;
  avatar: string;
  panClass: string;
  badgeColor: string;
  badgeDot: string;
  waveColor: string;
  ringActive: string;
  ringIdle: string;
  glowClass: string;
  accentText: string;
  dotColor: string;
  badgeBg: string;
  suggestedPrompt: string;
}

const AGENTS: AgentMeta[] = [
  {
    id: 'commander',
    fullName: 'Farhod Karimov',
    shortName: 'Commander',
    role: 'Bosh Hisobotchi',
    shortDesc: 'Barcha jarayonlar tahlili, strategik xulosa va integratsiya',
    avatar: farhodImg,
    panClass: 'soc-pan-a',
    badgeColor: 'bg-rose-950/75 text-rose-100 ring-1 ring-rose-400/45',
    badgeDot: 'bg-rose-400',
    waveColor: '#22d3ee',
    ringActive: 'ring-2 ring-cyan-400/80 border-cyan-400/55',
    ringIdle: 'ring-1 ring-slate-800/90 border-slate-800/80 hover:border-cyan-400/40',
    glowClass: 'shadow-[0_0_32px_-10px_rgba(34,211,238,0.65)]',
    accentText: 'text-cyan-200',
    dotColor: 'bg-cyan-400',
    badgeBg: 'bg-cyan-500/12 text-cyan-200 ring-1 ring-cyan-400/30',
    suggestedPrompt: 'Bugun va oxirgi davrda botda nimalar bo‘ldi? Eng muhim voqealar bilan umumiy hisobot ber.',
  },
  {
    id: 'analyst',
    fullName: 'Shaxnoza Rahimova',
    shortName: 'Analyst',
    role: 'Suhbat Tahlilchisi',
    shortDesc: 'Guruhlar, chatlar va matnli yozishmalar semantik tahlili',
    avatar: shaxnozaImg,
    panClass: 'soc-pan-b',
    badgeColor: 'bg-sky-950/75 text-sky-100 ring-1 ring-sky-400/45',
    badgeDot: 'bg-sky-400',
    waveColor: '#38bdf8',
    ringActive: 'ring-2 ring-sky-400/80 border-sky-400/55',
    ringIdle: 'ring-1 ring-slate-800/90 border-slate-800/80 hover:border-sky-400/40',
    glowClass: 'shadow-[0_0_32px_-10px_rgba(56,189,248,0.65)]',
    accentText: 'text-sky-200',
    dotColor: 'bg-sky-400',
    badgeBg: 'bg-sky-500/12 text-sky-200 ring-1 ring-sky-400/30',
    suggestedPrompt: 'Eng faol chatlar va guruhlar qaysilar? Oxirgi yozishmalarda nimalar muhokama qilingan?',
  },
  {
    id: 'scout',
    fullName: 'Diyorbek Aliev',
    shortName: 'Scout',
    role: 'Reaksiya & Media Skauti',
    shortDesc: 'Emoji reaksiyalar, stikerlar, rasm va media monitoringi',
    avatar: diyorbekImg,
    panClass: 'soc-pan-c',
    badgeColor: 'bg-purple-950/75 text-purple-100 ring-1 ring-purple-400/45',
    badgeDot: 'bg-fuchsia-400',
    waveColor: '#c084fc',
    ringActive: 'ring-2 ring-purple-400/80 border-purple-400/55',
    ringIdle: 'ring-1 ring-slate-800/90 border-slate-800/80 hover:border-purple-400/40',
    glowClass: 'shadow-[0_0_32px_-10px_rgba(192,132,252,0.65)]',
    accentText: 'text-purple-200',
    dotColor: 'bg-purple-400',
    badgeBg: 'bg-purple-500/12 text-purple-200 ring-1 ring-purple-400/30',
    suggestedPrompt: 'Reaksiyalar va media (rasm, GIF, stiker, ovoz, video) bo‘yicha to‘liq statistika ber.',
  },
  {
    id: 'sentinel',
    fullName: 'Madina Umarova',
    shortName: 'Sentinel',
    role: 'Tizim & Kalitlar Qo‘riqchisi',
    shortDesc: 'Telegram API, Gemini rotatsiya, xatoliklar va xavfsizlik',
    avatar: madinaImg,
    panClass: 'soc-pan-d',
    badgeColor: 'bg-amber-950/75 text-amber-100 ring-1 ring-amber-400/45',
    badgeDot: 'bg-amber-400',
    waveColor: '#f59e0b',
    ringActive: 'ring-2 ring-amber-400/80 border-amber-400/55',
    ringIdle: 'ring-1 ring-slate-800/90 border-slate-800/80 hover:border-amber-400/40',
    glowClass: 'shadow-[0_0_32px_-10px_rgba(245,158,11,0.55)]',
    accentText: 'text-amber-200',
    dotColor: 'bg-amber-400',
    badgeBg: 'bg-amber-500/12 text-amber-200 ring-1 ring-amber-400/30',
    suggestedPrompt: 'Tizimda xatolik yoki ogohlantirishlar bormi? Gemini kalitlar va Telegram ulanishi qanday holatda?',
  },
];

const AGENT_MAP: Record<AgentPersonaId, AgentMeta> = {
  commander: AGENTS[0],
  analyst: AGENTS[1],
  scout: AGENTS[2],
  sentinel: AGENTS[3],
};

const WAVE_HEIGHTS = [
  16, 26, 42, 22, 58, 76, 36, 90, 52, 30, 68, 96, 48, 82, 34, 62, 100, 44, 72,
  28, 86, 54, 40, 92, 60, 26, 74, 46, 80, 32, 56, 24, 38, 18,
];

const QUICK_PROMPTS: Array<{
  label: string;
  prompt: string;
  agent: AgentPersonaId;
}> = [
  {
    label: 'Bugun nimalar bo‘ldi?',
    prompt: 'Bugun va oxirgi davrda botda nimalar bo‘ldi? Eng muhim voqealar bilan umumiy hisobot ber.',
    agent: 'commander',
  },
  {
    label: 'Eng faol chatlar',
    prompt: 'Qaysi shaxsiy chatlar, guruhlar va kanallarda eng ko‘p xabar bo‘lgan? Qisqa ro‘yxat qil.',
    agent: 'analyst',
  },
  {
    label: 'Reaksiya va media',
    prompt: 'Eng ko‘p ishlatilgan emoji reaksiyalari va media turlari bo‘yicha xulosa ber.',
    agent: 'scout',
  },
  {
    label: 'Xatolik va Gemini kalitlar',
    prompt: 'So‘nggi loglarda xatolik bormi va Gemini kalitlar pooli qanday ishlayapti?',
    agent: 'sentinel',
  },
];

const KEY_STATUS_META: Record<
  GeminiKeyItem['status'],
  { label: string; dot: string }
> = {
  active: { label: 'Faol', dot: 'bg-emerald-400' },
  cooldown: { label: 'Kutishda', dot: 'bg-amber-400' },
  invalid: { label: 'Yaroqsiz', dot: 'bg-rose-400' },
};

const LEVEL_DOT_CLASS: Record<LogLevel, string> = {
  SUCCESS: 'bg-emerald-400/20 text-emerald-300 ring-1 ring-emerald-400/40',
  INFO: 'bg-cyan-400/20 text-cyan-300 ring-1 ring-cyan-400/40',
  WARNING: 'bg-amber-400/20 text-amber-300 ring-1 ring-amber-400/40',
  ERROR: 'bg-rose-400/20 text-rose-300 ring-1 ring-rose-400/40',
};

function predictAgentId(mode: AgentChatRequestMode, text: string): AgentPersonaId {
  if (mode !== 'auto') return mode;
  const q = text.toLowerCase();
  if (
    /xato|error|ogohlantirish|warning|log|kalit|key|limit|429|quota|cooldown|telegram|online|ulan|ishlayapti|nosoz|status|holat|tizim|server|api/.test(
      q
    )
  ) {
    return 'sentinel';
  }
  if (
    /reaksiya|emoji|stiker|sticker|gif|rasm|image|foto|video|ovoz|voice|audio|media|kulgi|yurak|olov/.test(
      q
    )
  ) {
    return 'scout';
  }
  if (
    /chat|suhbat|xabar|message|guruh|group|kanal|channel|kim|yozdi|gaplash|mazmun|mavzu|eng ko‘p|eng kop|top/.test(
      q
    )
  ) {
    return 'analyst';
  }
  return 'commander';
}

function renderInlineFormatted(text: string): React.ReactNode[] {
  const parts: React.ReactNode[] = [];
  const tokenRegex = /(\*\*[^*]+\*\*|`[^`]+`)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let idx = 0;

  while ((match = tokenRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    if (token.startsWith('**') && token.endsWith('**')) {
      parts.push(
        <strong key={`b-${idx++}`} className="font-semibold text-slate-50">
          {token.slice(2, -2)}
        </strong>
      );
    } else if (token.startsWith('`') && token.endsWith('`')) {
      parts.push(
        <code
          key={`c-${idx++}`}
          className="rounded-md bg-slate-900/90 px-1.5 py-0.5 font-mono text-[12px] text-cyan-200 ring-1 ring-slate-700/80"
        >
          {token.slice(1, -1)}
        </code>
      );
    }
    lastIndex = match.index + token.length;
  }

  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex));
  }
  return parts;
}

function SafeAgentMarkdown({ text }: { text: string }) {
  const lines = text.split(/\r?\n/);
  const blocks: React.ReactNode[] = [];
  let listItems: Array<{ ordered: boolean; content: string }> = [];
  let blockKey = 0;

  const flushList = () => {
    if (listItems.length === 0) return;
    const isOrdered = listItems[0].ordered;
    const items = listItems;
    listItems = [];
    if (isOrdered) {
      blocks.push(
        <ol
          key={`ol-${blockKey++}`}
          className="my-2 list-decimal space-y-1.5 pl-5 text-sm leading-relaxed text-slate-200"
        >
          {items.map((it, i) => (
            <li key={i} className="marker:text-cyan-400">
              {renderInlineFormatted(it.content)}
            </li>
          ))}
        </ol>
      );
    } else {
      blocks.push(
        <ul
          key={`ul-${blockKey++}`}
          className="my-2 space-y-1.5 text-sm leading-relaxed text-slate-200"
        >
          {items.map((it, i) => (
            <li key={i} className="flex items-start gap-2">
              <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-cyan-400/80" />
              <span className="min-w-0 flex-1">{renderInlineFormatted(it.content)}</span>
            </li>
          ))}
        </ul>
      );
    }
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      flushList();
      continue;
    }

    const headingMatch = line.match(/^#{1,4}\s+(.+)$/);
    if (headingMatch) {
      flushList();
      blocks.push(
        <h4
          key={`h-${blockKey++}`}
          className="mt-3 mb-1 font-display text-sm font-bold tracking-tight text-cyan-200 first:mt-0"
        >
          {renderInlineFormatted(headingMatch[1])}
        </h4>
      );
      continue;
    }

    const bulletMatch = line.match(/^[-*•]\s+(.+)$/);
    if (bulletMatch) {
      if (listItems.length > 0 && listItems[0].ordered) flushList();
      listItems.push({ ordered: false, content: bulletMatch[1] });
      continue;
    }

    const orderedMatch = line.match(/^\d+[.)]\s+(.+)$/);
    if (orderedMatch) {
      if (listItems.length > 0 && !listItems[0].ordered) flushList();
      listItems.push({ ordered: true, content: orderedMatch[1] });
      continue;
    }

    flushList();
    blocks.push(
      <p
        key={`p-${blockKey++}`}
        className="my-1.5 text-sm leading-relaxed text-slate-200 first:mt-0 last:mb-0"
      >
        {renderInlineFormatted(line)}
      </p>
    );
  }

  flushList();
  return <div className="space-y-0.5">{blocks}</div>;
}

function LiveWaveform({
  color,
  seed = 0,
  boost = false,
}: {
  color: string;
  seed?: number;
  boost?: boolean;
}) {
  return (
    <div
      aria-hidden="true"
      className="flex h-6 w-full items-center justify-between gap-[2px] px-1"
    >
      {WAVE_HEIGHTS.map((h, i) => {
        const delay = ((i * 73 + seed * 190) % 1200) / 1000;
        const duration = boost ? 0.65 + ((i % 5) * 0.12) : 1.05 + ((i % 6) * 0.18);
        return (
          <span
            key={i}
            className="soc-wave-bar block flex-1 rounded-full"
            style={{
              height: `${Math.max(18, Math.min(100, h))}%`,
              backgroundColor: color,
              opacity: boost ? 0.95 : 0.72,
              animationDelay: `${delay}s`,
              animationDuration: `${duration}s`,
            }}
          />
        );
      })}
    </div>
  );
}

function buildSvgLinePath(values: number[], width: number, height: number): { line: string; area: string } {
  const safe = values.length >= 2 ? values : [0, 0, 0, 0, 0, 0];
  const max = Math.max(1, ...safe);
  const stepX = width / (safe.length - 1);
  const pts = safe.map((v, i) => ({
    x: Number((i * stepX).toFixed(1)),
    y: Number((height - (v / max) * (height - 8) - 4).toFixed(1)),
  }));
  let d = `M ${pts[0].x} ${pts[0].y}`;
  for (let i = 1; i < pts.length; i++) {
    const prev = pts[i - 1];
    const curr = pts[i];
    const cx = Number(((prev.x + curr.x) / 2).toFixed(1));
    d += ` C ${cx} ${prev.y}, ${cx} ${curr.y}, ${curr.x} ${curr.y}`;
  }
  const area = `${d} L ${width} ${height} L 0 ${height} Z`;
  return { line: d, area };
}

function DualSparkline({
  hourly,
  height = 88,
}: {
  hourly: Array<{ hour: string; messages: number; reactions: number }>;
  height?: number;
}) {
  const width = 260;
  const msgSeries =
    hourly.length >= 2 ? hourly.map((h) => h.messages) : [0, 1, 0, 2, 1, 3, 2, 4];
  const rxSeries =
    hourly.length >= 2 ? hourly.map((h) => h.reactions) : [0, 0, 1, 1, 2, 1, 2, 2];

  const msgPaths = buildSvgLinePath(msgSeries, width, height);
  const rxPaths = buildSvgLinePath(rxSeries, width, height);

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className="w-full overflow-visible"
      style={{ height }}
      preserveAspectRatio="none"
    >
      <defs>
        <linearGradient id="socMsgFill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#22d3ee" stopOpacity="0.34" />
          <stop offset="100%" stopColor="#22d3ee" stopOpacity="0" />
        </linearGradient>
        <linearGradient id="socRxFill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#a855f7" stopOpacity="0.32" />
          <stop offset="100%" stopColor="#a855f7" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={rxPaths.area} fill="url(#socRxFill)" />
      <path d={msgPaths.area} fill="url(#socMsgFill)" />
      <path
        d={rxPaths.line}
        fill="none"
        stroke="#a855f7"
        strokeWidth="2"
        strokeLinecap="round"
        opacity="0.9"
      />
      <path
        d={msgPaths.line}
        fill="none"
        stroke="#38bdf8"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function AgentChatView({
  onNotify,
}: {
  onNotify: (tone: ToastItem['tone'], message: string) => void;
}) {
  const { user } = useAuth();
  const storageKey = useMemo(
    () => `agent-chat-history-${user?.id || 'default'}`,
    [user?.id]
  );

  const [agentMode, setAgentMode] = useState<AgentChatRequestMode>('auto');
  const [messages, setMessages] = useState<AgentChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [pendingAgentId, setPendingAgentId] = useState<AgentPersonaId>('commander');
  const [loadingContext, setLoadingContext] = useState(true);
  const [refreshingContext, setRefreshingContext] = useState(false);
  const [keys, setKeys] = useState<GeminiKeyItem[]>([]);
  const [snapshot, setSnapshot] = useState<AgentChatSnapshot | null>(null);
  const [lastUsedKeyLabel, setLastUsedKeyLabel] = useState<string>('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [showVisualModal, setShowVisualModal] = useState(false);
  const [showExportMenu, setShowExportMenu] = useState(false);
  const [isSpeakingBriefing, setIsSpeakingBriefing] = useState(false);

  const scrollEndRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const exportMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let active = true;
    void fetchAgentChatMessages().then((res) => {
      if (!active) return;
      if (res.ok) {
        setMessages(res.messages);
        const lastAssistant = [...res.messages]
          .reverse()
          .find((m) => m && m.role === 'assistant' && m.keyLabel);
        if (lastAssistant?.keyLabel) {
          setLastUsedKeyLabel(lastAssistant.keyLabel);
        } else {
          setLastUsedKeyLabel('');
        }
      }
    });
    return () => {
      active = false;
    };
  }, [storageKey]);

  useEffect(() => {
    const closeExport = (e: MouseEvent) => {
      if (
        exportMenuRef.current &&
        !exportMenuRef.current.contains(e.target as Node)
      ) {
        setShowExportMenu(false);
      }
    };
    document.addEventListener('mousedown', closeExport);
    return () => document.removeEventListener('mousedown', closeExport);
  }, []);

  useEffect(() => {
    return () => {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  const loadContext = useCallback(
    async (isManual = false) => {
      if (isManual) setRefreshingContext(true);
      else setLoadingContext(true);
      try {
        const res = await fetchAgentChatContext();
        if (res.ok && res.data) {
          setKeys(res.data.keys);
          setSnapshot(res.data.snapshot);
          if (isManual) {
            onNotify('success', 'Jonli telemetriya va kalitlar holati yangilandi.');
          }
        } else if (isManual) {
          onNotify('error', res.message || 'Ma’lumotlarni yangilab bo‘lmadi.');
        }
      } finally {
        setLoadingContext(false);
        setRefreshingContext(false);
      }
    },
    [onNotify]
  );

  useEffect(() => {
    void loadContext(false);
  }, [loadContext]);

  useEffect(() => {
    if (messages.length > 0 || sending) {
      scrollEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [messages.length, sending]);

  const handleSend = useCallback(
    async (overrideText?: string, overrideMode?: AgentChatRequestMode) => {
      const text = (overrideText ?? input).trim();
      if (!text || sending) return;

      const modeToUse = overrideMode ?? agentMode;
      const targetAgent = predictAgentId(modeToUse, text);

      const userMsg: AgentChatMessage = {
        id: `u-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        role: 'user',
        text,
        timestamp: nowTimeString(),
      };

      const historyPayload = messages
        .filter((m) => !m.isError)
        .slice(-14)
        .map((m) => ({ role: m.role, text: m.text, time: m.timestamp }));

      setMessages((prev) => [...prev, userMsg]);
      if (!overrideText) setInput('');
      setPendingAgentId(targetAgent);
      setSending(true);

      try {
        const res = await sendAgentChatMessage({
          message: text,
          agentMode: modeToUse,
          history: historyPayload,
        });

        if (res.ok && res.data) {
          const data = res.data;
          setKeys(data.keys);
          setSnapshot(data.snapshot);
          if (data.keyLabel) setLastUsedKeyLabel(data.keyLabel);

          const assistantMsg: AgentChatMessage = {
            id: `a-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            role: 'assistant',
            text: data.reply,
            timestamp: nowTimeString(),
            agentId: data.agentId,
            provider: data.provider,
            model: data.model,
            keyLabel: data.keyLabel,
            latencyMs: data.latencyMs,
            skippedAttempts: data.skippedAttempts,
          };
          setMessages((prev) => [...prev, assistantMsg]);

          if (data.skippedAttempts && data.skippedAttempts.length > 0) {
            onNotify(
              'info',
              `Limit sababli ${data.skippedAttempts.length} ta kalitdan keyingi Gemini kalitga o‘tildi.`
            );
          }
        } else {
          if (res.keys) setKeys(res.keys);
          if (res.snapshot) setSnapshot(res.snapshot);

          const errMsg: AgentChatMessage = {
            id: `e-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            role: 'assistant',
            text: res.message || 'Agent javob bera olmadi. Gemini kalitlarni tekshiring.',
            timestamp: nowTimeString(),
            agentId: res.agentId || targetAgent,
            skippedAttempts: res.skippedAttempts,
            isError: true,
          };
          setMessages((prev) => [...prev, errMsg]);
          onNotify('error', res.message || 'Javob olib bo‘lmadi.');
        }
      } finally {
        setSending(false);
        textareaRef.current?.focus();
      }
    },
    [agentMode, input, messages, onNotify, sending]
  );

  const handleCopyMessage = async (msg: AgentChatMessage) => {
    const ok = await copyToClipboard(msg.text);
    if (ok) {
      setCopiedId(msg.id);
      onNotify('success', 'Javob nusxalandi.');
      window.setTimeout(() => setCopiedId((prev) => (prev === msg.id ? null : prev)), 1800);
    }
  };

  const handleClearChat = async () => {
    const ok = await clearAgentChatMessages();
    if (!ok) {
      onNotify('error', 'Chat tarixini tozalab bo‘lmadi.');
      return;
    }
    setMessages([]);
    setLastUsedKeyLabel('');
    onNotify('info', 'Agent chat tarixi bazadan tozalandi.');
  };

  const handleExportJson = () => {
    setShowExportMenu(false);
    const payload = {
      exportedAt: new Date().toISOString(),
      snapshot,
      keysSummary: keys.map((k) => ({
        label: k.label,
        keyMask: k.keyMask,
        status: k.status,
        enabled: k.enabled,
        successCount: k.successCount,
        errorCount: k.errorCount,
      })),
      transcript: messages,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `agent-operativ-hisobot-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    onNotify('success', 'JSON hisobot yuklab olindi.');
  };

  const handleExportPdf = () => {
    setShowExportMenu(false);
    onNotify('info', 'PDF eksport oynasi ochilmoqda...');
    window.setTimeout(() => window.print(), 180);
  };

  const handleToggleBriefing = () => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      onNotify('info', 'Brauzeringiz ovozli briefingni qo‘llab-quvvatlamaydi.');
      return;
    }
    if (isSpeakingBriefing) {
      window.speechSynthesis.cancel();
      setIsSpeakingBriefing(false);
      return;
    }

    const latestReply = [...messages].reverse().find((m) => m.role === 'assistant' && !m.isError);
    const speechText = latestReply
      ? latestReply.text.replace(/[*`#]/g, '').slice(0, 900)
      : `Salom! Hozirda tizimda jami ${snapshot?.chatsTotal ?? 0} ta chat, ${snapshot?.messagesTotal ?? 0} ta xabar, ${snapshot?.reactionsTotal ?? 0} ta reaksiya va ${snapshot?.activeGroups ?? 0} ta faol guruh qayd etilgan. Xatoliklar soni ${snapshot?.errorLogsCount ?? 0} ta. Bot holati: ${snapshot?.running ? 'ishlamoqda' : 'to‘xtatilgan'}.`;

    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(speechText);
    utterance.lang = 'uz-UZ';
    utterance.rate = 0.98;
    utterance.onend = () => setIsSpeakingBriefing(false);
    utterance.onerror = () => setIsSpeakingBriefing(false);
    setIsSpeakingBriefing(true);
    window.speechSynthesis.speak(utterance);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void handleSend();
    }
  };

  const activeKeysCount = keys.filter((k) => k.enabled && k.status === 'active').length;
  const cooldownKeysCount = keys.filter((k) => k.enabled && k.status === 'cooldown').length;
  const showKeyWarning = !loadingContext && (activeKeysCount === 0 || cooldownKeysCount > 0);

  const latestLatency = useMemo(() => {
    const last = [...messages].reverse().find((m) => m.role === 'assistant' && m.latencyMs);
    return last?.latencyMs ?? snapshot?.avgResponseMs ?? 0;
  }, [messages, snapshot?.avgResponseMs]);

  const uptimeLabel = useMemo(() => {
    if (!snapshot) return '—';
    return snapshot.running
      ? snapshot.uptimeSeconds > 0
        ? formatUptime(snapshot.uptimeSeconds)
        : 'Faol'
      : 'To‘xtatilgan';
  }, [snapshot]);

  const healthSparkPath = useMemo(() => {
    const vals =
      snapshot && snapshot.hourlyActivity.length >= 2
        ? snapshot.hourlyActivity.slice(-8).map((h) => h.messages + h.reactions)
        : [2, 3, 2, 4, 3, 5, 4, 5];
    return buildSvgLinePath(vals, 110, 32).line;
  }, [snapshot]);

  const miniBars = useMemo(() => {
    const source =
      snapshot && snapshot.hourlyActivity.length > 0
        ? snapshot.hourlyActivity.slice(-7).map((h) => h.messages)
        : [2, 4, 3, 5, 7, 6, 8];
    const max = Math.max(1, ...source);
    return source.map((v) => Math.max(18, Math.round((v / max) * 100)));
  }, [snapshot]);

  const timelineItems = useMemo(() => {
    if (!snapshot?.recentTimeline?.length) return [];
    return snapshot.recentTimeline.slice(0, 4);
  }, [snapshot?.recentTimeline]);

  const operatorBadgeText = (id: AgentPersonaId): string => {
    if (id === 'commander') return 'LIVE STREAMING · ON DUTY';
    if (id === 'analyst') return `ANALYZING LIVE · ${snapshot?.chatsTotal ?? 0} suhbat`;
    if (id === 'scout') return `SCANNING · ${snapshot?.mediaTotal ?? 0} media`;
    return activeKeysCount > 0 ? `MONITORING · ${activeKeysCount} kalit faol` : 'MONITORING · Kalit rotatsiyasi';
  };

  const todayDisplay = useMemo(() => {
    const d = new Date();
    const dd = String(d.getDate()).padStart(2, '0');
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const yyyy = d.getFullYear();
    return `${dd}/${mm}/${yyyy}`;
  }, []);

  const maxMediaCount = useMemo(() => {
    const list = snapshot?.mediaBreakdown ?? [];
    return Math.max(1, ...list.map((m) => m.count));
  }, [snapshot?.mediaBreakdown]);

  return (
    <div className="view-enter space-y-5">
      {/* Top SOC Header Bar */}
      <div className="flex flex-col gap-3.5 xl:flex-row xl:items-center xl:justify-between">
        <div className="flex flex-wrap items-center gap-2.5">
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-50 sm:text-[26px]">
            AI Agent Jamoasi &amp; Operativ Hisobot
          </h1>

          <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/35 bg-emerald-500/12 px-2.5 py-1 text-[11px] font-semibold text-emerald-300">
            <span className="relative flex h-2 w-2">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
              <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-400" />
            </span>
            <span>LIVE · 4 Agent Faol</span>
          </span>

          <span className="inline-flex items-center gap-1 rounded-full border border-slate-700/80 bg-slate-900/70 px-2.5 py-1 text-[11px] text-slate-300 tabular-nums">
            <span className="text-slate-500">Holat</span>
            <strong className="font-semibold text-slate-100">{uptimeLabel}</strong>
          </span>

          <span className="inline-flex items-center gap-1 rounded-full border border-slate-700/80 bg-slate-900/70 px-2.5 py-1 text-[11px] text-slate-300 tabular-nums">
            <span className="text-slate-500">Latency</span>
            <strong className="font-mono font-semibold text-cyan-200">
              {latestLatency > 0 ? `${latestLatency}ms` : '—'}
            </strong>
          </span>
        </div>

        {/* Action Buttons */}
        <div className="no-print flex flex-wrap items-center gap-2">
          <NavLink
            to="/hisobot"
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700/80 bg-slate-900/70 px-3 py-2 text-xs font-medium text-slate-200 transition-colors hover:border-cyan-400/40 hover:text-cyan-200 whitespace-nowrap"
          >
            <Calendar className="h-3.5 w-3.5" />
            <span>Jadval hisobot</span>
          </NavLink>

          <button
            type="button"
            onClick={() => {
              void loadContext(true);
            }}
            disabled={refreshingContext}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700/80 bg-slate-900/70 px-3 py-2 text-xs font-medium text-slate-200 transition-colors hover:border-cyan-400/40 hover:text-cyan-200 disabled:opacity-60 whitespace-nowrap"
          >
            {refreshingContext ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <RefreshCw className="h-3.5 w-3.5" />
            )}
            <span>Jonli yangilash</span>
          </button>

          {messages.length > 0 ? (
            <button
              type="button"
              onClick={handleClearChat}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700/80 bg-slate-900/70 px-3 py-2 text-xs font-medium text-slate-300 transition-colors hover:border-rose-400/40 hover:text-rose-200 whitespace-nowrap"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Tozalash</span>
            </button>
          ) : null}

          <button
            type="button"
            onClick={() => setShowVisualModal(true)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700/80 bg-slate-900/70 px-3 py-2 text-xs font-medium text-slate-200 transition-colors hover:border-purple-400/45 hover:text-purple-200 whitespace-nowrap"
          >
            <BarChart3 className="h-3.5 w-3.5" />
            <span>Dinamik visual tahlil</span>
          </button>

          <div ref={exportMenuRef} className="relative">
            <button
              type="button"
              onClick={() => setShowExportMenu((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-cyan-400/35 bg-cyan-500/12 px-3 py-2 text-xs font-medium text-cyan-100 transition-colors hover:bg-cyan-500/20 whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Eksport (PDF/JSON)</span>
            </button>
            {showExportMenu ? (
              <div className="glass-panel view-enter absolute right-0 z-30 mt-2 w-48 overflow-hidden rounded-xl p-1.5 shadow-2xl">
                <button
                  type="button"
                  onClick={handleExportPdf}
                  className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs text-slate-200 transition-colors hover:bg-white/5 hover:text-cyan-200"
                >
                  <FileText className="h-3.5 w-3.5 text-cyan-300" />
                  <span>PDF hisobot (Chop etish)</span>
                </button>
                <button
                  type="button"
                  onClick={handleExportJson}
                  className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs text-slate-200 transition-colors hover:bg-white/5 hover:text-cyan-200"
                >
                  <Download className="h-3.5 w-3.5 text-purple-300" />
                  <span>JSON eksport</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowExportMenu(false);
                    handleToggleBriefing();
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs text-slate-200 transition-colors hover:bg-white/5 hover:text-cyan-200"
                >
                  <Volume2 className="h-3.5 w-3.5 text-emerald-300" />
                  <span>Ovozli briefing</span>
                </button>
              </div>
            ) : null}
          </div>
        </div>
      </div>

      {/* AGENTLAR JAMOASI — 4 Live-Camera SOC Operator Cards */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <h2 className="text-[11px] font-semibold tracking-[0.16em] text-slate-400 uppercase">
              Agentlar Jamoasi
            </h2>
            {agentMode !== 'auto' ? (
              <span className="font-mono text-[11px] text-cyan-300">
                · {AGENT_MAP[agentMode].fullName} tanlangan
              </span>
            ) : null}
          </div>

          <button
            type="button"
            onClick={() => setAgentMode('auto')}
            className={`no-print inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px] font-semibold transition-all whitespace-nowrap ${
              agentMode === 'auto'
                ? 'bg-cyan-500/18 text-cyan-200 ring-1 ring-cyan-400/40'
                : 'text-slate-400 hover:bg-white/5 hover:text-slate-200'
            }`}
          >
            <Sparkles className="h-3 w-3" />
            <span>Avto (Jamoa)</span>
          </button>
        </div>

        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
          {AGENTS.map((agent, idx) => {
            const isSelected = agentMode === agent.id;
            const isSpeaking =
              (sending && pendingAgentId === agent.id) ||
              (isSpeakingBriefing && agent.id === 'commander');

            return (
              <button
                key={agent.id}
                type="button"
                onClick={() => setAgentMode(agent.id === agentMode ? 'auto' : agent.id)}
                className={`group relative flex flex-col overflow-hidden rounded-2xl border bg-[#0a0f1d]/90 text-left transition-all duration-200 ${
                  isSelected || isSpeaking ? `${agent.ringActive} ${agent.glowClass}` : agent.ringIdle
                }`}
              >
                {/* Live Camera Motion Feed */}
                <div className="relative aspect-[16/9] w-full overflow-hidden bg-slate-950">
                  <img
                    src={agent.avatar}
                    alt={`${agent.fullName} — ${agent.shortName}`}
                    className={`h-full w-full object-cover object-top ${agent.panClass}`}
                  />

                  {/* Subtle dark vignette + scanning line */}
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#0a0f1d] via-[#0a0f1d]/15 to-transparent"
                  />
                  <div
                    aria-hidden="true"
                    className="soc-scan-sweep pointer-events-none absolute inset-y-0 w-1/3 bg-gradient-to-r from-transparent via-cyan-300/12 to-transparent"
                    style={{ animationDelay: `${idx * 1.1}s` }}
                  />

                  {/* Top-left live status badge */}
                  <span
                    className={`absolute top-2.5 left-2.5 inline-flex items-center gap-1.5 rounded-md px-2 py-1 font-mono text-[10px] font-semibold tracking-tight backdrop-blur-md ${agent.badgeColor}`}
                  >
                    <span className="relative flex h-1.5 w-1.5">
                      <span
                        className={`absolute inline-flex h-full w-full animate-ping rounded-full opacity-80 ${agent.badgeDot}`}
                      />
                      <span className={`relative inline-flex h-1.5 w-1.5 rounded-full ${agent.badgeDot}`} />
                    </span>
                    <span className="truncate">{operatorBadgeText(agent.id)}</span>
                  </span>

                  {/* Bottom animated audio waveform overlay */}
                  <div className="absolute inset-x-2 bottom-1.5">
                    <LiveWaveform color={agent.waveColor} seed={idx + 1} boost={isSpeaking} />
                  </div>
                </div>

                {/* Operator Identity */}
                <div className="flex flex-1 flex-col justify-center px-3.5 py-3">
                  <p className="truncate text-[13px] font-semibold text-slate-50">
                    {agent.fullName}{' '}
                    <span className="font-normal text-slate-400">
                      / {agent.shortName} ({agent.role})
                    </span>
                  </p>
                  <p className="mt-0.5 truncate text-[11px] text-slate-400">
                    {agent.shortDesc}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Gemini Key Auto-Rotation Bar */}
      <div className="glass-panel flex flex-col gap-2.5 rounded-2xl px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1.5 text-xs">
          <RotateCw className="h-4 w-4 shrink-0 text-cyan-300" />
          <span className="font-semibold text-slate-100">
            Gemini kalitlar avto-rotatsiyasi
          </span>
          <span className="text-slate-600">|</span>
          <span className="font-mono text-slate-300">
            model: {snapshot?.geminiModel || 'gemini-helium'}
          </span>
          {snapshot?.accountEmail || user?.email ? (
            <>
              <span className="text-slate-600">|</span>
              <span className="truncate text-slate-400">
                {snapshot?.accountEmail || user?.email}
              </span>
            </>
          ) : null}

          {keys.length > 0 ? (
            <div className="flex flex-wrap items-center gap-1.5 pl-1">
              {keys.map((k) => {
                const statusMeta = KEY_STATUS_META[k.status];
                const fullLabel = `${k.label} (${k.keyMask})`;
                const isUsed = lastUsedKeyLabel === fullLabel;
                return (
                  <span
                    key={k.id}
                    className={`inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 font-mono text-[10px] ${
                      isUsed
                        ? 'bg-cyan-500/15 text-cyan-200 ring-1 ring-cyan-400/45'
                        : 'bg-slate-900/80 text-slate-300 ring-1 ring-slate-800'
                    }`}
                  >
                    <span className={`h-1.5 w-1.5 rounded-full ${k.enabled ? statusMeta.dot : 'bg-slate-600'}`} />
                    <span>{k.label}</span>
                    <span className="text-emerald-300/90">{k.successCount}✓</span>
                  </span>
                );
              })}
            </div>
          ) : null}
        </div>

        <NavLink
          to="/sozlamalar/omniroute"
          className="no-print inline-flex shrink-0 items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium text-cyan-300 transition-colors hover:bg-cyan-500/12 whitespace-nowrap"
        >
          <span>Kalitlarni boshqarish</span>
          <ArrowUpRight className="h-3.5 w-3.5" />
        </NavLink>
      </div>

      {/* Amber Warning Banner (real state: when no active Gemini keys or cooldown hit) */}
      {showKeyWarning ? (
        <div className="flex flex-col gap-2.5 rounded-2xl border border-amber-400/35 bg-amber-500/10 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-2.5 text-xs text-amber-200 sm:items-center">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-300 sm:mt-0" />
            <span>
              {activeKeysCount === 0
                ? 'Faol Gemini API kaliti topilmadi. Sozlamalar → AI va Kalitlar bo‘limida kamida 1 ta qo‘shimcha zaxira kalit qo‘shing.'
                : `${cooldownKeysCount} ta Gemini kalit limit kutishida (cooldown). Uzilishsiz ishlash uchun qo‘shimcha kalit qo‘shing.`}
            </span>
          </div>
          <NavLink
            to="/sozlamalar/omniroute"
            className="no-print inline-flex shrink-0 items-center gap-1 rounded-lg border border-amber-400/40 bg-amber-500/15 px-3 py-1.5 text-xs font-semibold text-amber-200 transition-colors hover:bg-amber-500/25 whitespace-nowrap"
          >
            <span>Kalitlarni tekshirish</span>
            <ArrowUpRight className="h-3.5 w-3.5" />
          </NavLink>
        </div>
      ) : null}

      {/* Main 2-Column Workspace: Left Report & Agent Chat | Right Jonli Tizim Konteksti */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        {/* Left Main Column */}
        <div className="space-y-4 xl:col-span-9">
          {/* Commander Structured Operative Report Card */}
          <div className="glass-panel rounded-3xl p-4 sm:p-5">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
              {/* Circular Live Commander Avatar */}
              <div className="relative shrink-0 self-start">
                <div className="h-16 w-16 overflow-hidden rounded-full p-0.5 ring-2 ring-cyan-400/70 shadow-[0_0_28px_-4px_rgba(34,211,238,0.65)] sm:h-20 sm:w-20">
                  <img
                    src={farhodImg}
                    alt="Farhod Karimov — Commander"
                    className="h-full w-full rounded-full object-cover object-top"
                  />
                </div>
                <span className="soc-radar-dot absolute right-0.5 bottom-0.5 h-3.5 w-3.5 rounded-full border-2 border-[#0a0f1d] bg-emerald-400" />
              </div>

              <div className="min-w-0 flex-1 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-display text-base font-bold text-slate-50">
                        Commander
                      </span>
                      <span className="text-xs text-slate-400">
                        · Bosh Hisobotchi ·{' '}
                        <span className="font-mono tabular-nums">
                          {snapshot?.generatedAt || '—'}
                        </span>
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs text-slate-300 sm:text-sm">
                      Assalomu alaykum!{' '}
                      <span className="font-semibold text-slate-100">{todayDisplay}</span>{' '}
                      holatiga ko‘ra tizimdagi umumiy vaziyat bo‘yicha qisqa va aniq operativ hisobot:
                    </p>
                  </div>

                  <span className="inline-flex items-center rounded-lg border border-emerald-400/35 bg-emerald-500/12 px-2.5 py-1 text-[11px] font-semibold text-emerald-300 whitespace-nowrap">
                    Hisobot tayyorlandi
                  </span>
                </div>

                {/* 4 Mini Telemetry Tiles */}
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  {/* Bot Holati */}
                  <div className="flex flex-col justify-between rounded-2xl border border-slate-800/90 bg-[#070c19]/85 p-3.5">
                    <div>
                      <p className="text-xs font-semibold text-slate-100">Bot Holati</p>
                      <p
                        className={`mt-1.5 text-xs font-bold ${
                          snapshot?.running ? 'text-emerald-300' : 'text-amber-300'
                        }`}
                      >
                        {snapshot?.running ? 'ISHLAMOQDA' : 'TO‘XTATILGAN'}
                        {snapshot?.telegramOnline ? ' · Online' : ''}
                      </p>
                      <div className="mt-1 space-y-0.5 text-[11px] text-slate-400 tabular-nums">
                        <p>
                          Ping:{' '}
                          <span className="font-mono text-slate-200">
                            {latestLatency > 0 ? `${latestLatency} ms` : '—'}
                          </span>
                        </p>
                        <p className="truncate font-mono text-[10px] text-slate-500">
                          {snapshot?.accountHandle || 'Telegram Agent'}
                        </p>
                      </div>
                    </div>
                    <svg viewBox="0 0 110 32" className="mt-2 h-8 w-full overflow-visible">
                      <path
                        d={healthSparkPath}
                        fill="none"
                        stroke="#34d399"
                        strokeWidth="2"
                        strokeLinecap="round"
                      />
                    </svg>
                  </div>

                  {/* Faollik & Trafik */}
                  <div className="flex flex-col justify-between rounded-2xl border border-slate-800/90 bg-[#070c19]/85 p-3.5">
                    <div>
                      <p className="text-xs font-semibold text-slate-100">Faollik &amp; Trafik</p>
                      <div className="mt-1.5 space-y-0.5 text-[11px] text-slate-300 tabular-nums">
                        <p>
                          <strong className="text-slate-50">
                            {snapshot?.messagesTotal ?? 0}
                          </strong>{' '}
                          Xabar{' '}
                          <span className="text-emerald-300">
                            (+{snapshot?.messagesToday ?? 0})
                          </span>
                        </p>
                        <p>
                          {snapshot?.activeGroups ?? 0} Guruh faol
                        </p>
                        <p>
                          {snapshot?.reactionsTotal ?? 0} Reaksiyalar
                        </p>
                      </div>
                    </div>
                    <div className="mt-2 flex h-8 items-end gap-1">
                      {miniBars.map((pct, i) => (
                        <div
                          key={i}
                          className="flex-1 rounded-t-sm bg-gradient-to-t from-cyan-500/80 to-purple-400/90 transition-all duration-500"
                          style={{ height: `${pct}%` }}
                        />
                      ))}
                    </div>
                  </div>

                  {/* Tizim Salomatligi */}
                  <div className="flex flex-col justify-between rounded-2xl border border-slate-800/90 bg-[#070c19]/85 p-3.5">
                    <div>
                      <p className="text-xs font-semibold text-slate-100">Tizim Salomatligi</p>
                      <div className="mt-1.5 space-y-0.5 text-[11px] text-slate-300 tabular-nums">
                        <p>
                          {snapshot?.telegramOnline ? '100% Runtime' : 'Standby rejim'}
                        </p>
                        <p>
                          <strong
                            className={
                              (snapshot?.errorLogsCount ?? 0) > 0
                                ? 'text-rose-300'
                                : 'text-emerald-300'
                            }
                          >
                            {snapshot?.errorLogsCount ?? 0}
                          </strong>{' '}
                          og‘ir xato
                        </p>
                        <p>
                          API:{' '}
                          <span className={activeKeysCount > 0 ? 'text-emerald-300' : 'text-amber-300'}>
                            {activeKeysCount > 0 ? 'Barqaror' : 'Zaxira rejim'}
                          </span>
                        </p>
                      </div>
                    </div>
                    <div className="relative mt-2 flex h-8 items-center justify-center">
                      <div className="h-[1px] w-full bg-gradient-to-r from-transparent via-emerald-400/60 to-transparent" />
                      <span className="soc-radar-dot absolute h-2.5 w-2.5 rounded-full bg-emerald-400 shadow-[0_0_16px_4px_rgba(52,211,153,0.65)]" />
                    </div>
                  </div>

                  {/* Agentlar Faolligi */}
                  <div className="flex flex-col justify-between rounded-2xl border border-slate-800/90 bg-[#070c19]/85 p-3.5">
                    <div>
                      <p className="text-xs font-semibold text-slate-100">Agentlar Faolligi</p>
                      <div className="mt-1.5 space-y-0.5 text-[11px] text-slate-300 tabular-nums">
                        <p>
                          Commander: <span className="text-cyan-200">{snapshot?.successCallsTotal ?? 0}</span> · Analyst:{' '}
                          <span className="text-sky-200">{snapshot?.chatsTotal ?? 0}</span>
                        </p>
                        <p>
                          Scout: <span className="text-purple-200">{snapshot?.mediaTotal ?? 0}</span>
                        </p>
                        <p>
                          Sentinel: <span className="text-amber-200">{snapshot?.logsTotal ?? 0}</span>
                        </p>
                      </div>
                    </div>
                    <div className="mt-2 flex h-8 items-center justify-end gap-1.5">
                      <span className="h-2.5 w-2.5 rounded-full bg-cyan-400" />
                      <span className="h-2.5 w-2.5 rounded-full bg-sky-400" />
                      <span className="h-2.5 w-2.5 rounded-full bg-purple-400" />
                      <span className="h-2.5 w-2.5 rounded-full bg-amber-400" />
                    </div>
                  </div>
                </div>

                {/* Real Event Timeline */}
                {timelineItems.length > 0 ? (
                  <div className="space-y-2 border-t border-slate-800/70 pt-3.5">
                    {timelineItems.map((entry, idx) => (
                      <div key={entry.id} className="relative flex items-start gap-3">
                        <span className="w-12 shrink-0 pt-0.5 font-mono text-[11px] text-slate-500 tabular-nums">
                          {entry.timestamp.slice(0, 5)}
                        </span>
                        <div className="relative flex flex-col items-center">
                          <span
                            className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full ${LEVEL_DOT_CLASS[entry.level]}`}
                          >
                            {entry.level === 'ERROR' || entry.level === 'WARNING' ? (
                              <AlertTriangle className="h-2.5 w-2.5" />
                            ) : entry.module === 'ai' ? (
                              <RotateCw className="h-2.5 w-2.5" />
                            ) : (
                              <Shield className="h-2.5 w-2.5" />
                            )}
                          </span>
                          {idx < timelineItems.length - 1 ? (
                            <span className="mt-1 h-4 w-px bg-slate-800" />
                          ) : null}
                        </div>
                        <p className="min-w-0 flex-1 pt-0.5 text-xs leading-relaxed text-slate-300">
                          <span className="font-mono text-[10px] text-slate-500">
                            {entry.module}:
                          </span>{' '}
                          {entry.message}
                        </p>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="rounded-xl border border-slate-800/80 bg-[#060a14]/70 px-3.5 py-2.5 text-xs text-slate-400">
                    Hozircha tizim hodisalari qayd etilmagan. Telegram ulangandan so‘ng jonli timeline shu yerda ko‘rinadi.
                  </div>
                )}

                {/* Action Chips */}
                <div className="no-print flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={handleExportPdf}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700/80 bg-slate-900/75 px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:border-cyan-400/40 hover:text-cyan-200"
                  >
                    <FileText className="h-3.5 w-3.5" />
                    <span>PDF Hisobot</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setShowVisualModal(true)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700/80 bg-slate-900/75 px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:border-purple-400/40 hover:text-purple-200"
                  >
                    <BarChart3 className="h-3.5 w-3.5" />
                    <span>Grafik tahlil</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      void handleSend(
                        'Bugun va oxirgi davrda botda nimalar bo‘ldi? Eng muhim voqealar bilan qisqa xulosa ber.',
                        'commander'
                      );
                    }}
                    disabled={sending}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700/80 bg-slate-900/75 px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:border-cyan-400/40 hover:text-cyan-200 disabled:opacity-50"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    <span>Qaytadan tahlil qilish</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => textareaRef.current?.focus()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700/80 bg-slate-900/75 px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:border-sky-400/40 hover:text-sky-200"
                  >
                    <MessageSquare className="h-3.5 w-3.5" />
                    <span>Agentdan so‘rash</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleToggleBriefing}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                      isSpeakingBriefing
                        ? 'border-cyan-400/60 bg-cyan-500/18 text-cyan-200'
                        : 'border-slate-700/80 bg-slate-900/75 text-slate-200 hover:border-emerald-400/40 hover:text-emerald-200'
                    }`}
                  >
                    {isSpeakingBriefing ? (
                      <Square className="h-3 w-3 fill-current" />
                    ) : (
                      <Volume2 className="h-3.5 w-3.5" />
                    )}
                    <span>
                      {isSpeakingBriefing ? 'To‘xtatish' : 'Video-briefing tinglash'}
                    </span>
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Interactive Chat Thread & Composer */}
          <div className="glass-panel flex min-h-[360px] flex-col overflow-hidden rounded-3xl">
            <div className="flex-1 space-y-4 overflow-y-auto px-4 py-5 sm:px-5">
              {messages.length === 0 ? (
                <div className="flex flex-col items-center justify-center gap-4 py-6 text-center">
                  <p className="max-w-md text-xs text-slate-400 sm:text-sm">
                    Tezkor savolni bosing yoki pastdagi oynaga yozing — Gemini kalitlar pooli avtomatik almashib javob beradi.
                  </p>
                  <div className="grid w-full max-w-3xl grid-cols-1 gap-2.5 sm:grid-cols-2">
                    {QUICK_PROMPTS.map((item) => {
                      const ag = AGENT_MAP[item.agent];
                      return (
                        <button
                          key={item.label}
                          type="button"
                          onClick={() => {
                            void handleSend(item.prompt, agentMode);
                          }}
                          className="group flex items-center justify-between gap-3 rounded-xl border border-slate-800/90 bg-[#070c19]/80 px-3.5 py-2.5 text-left transition-colors hover:border-cyan-400/40 hover:bg-white/[0.03]"
                        >
                          <div className="flex min-w-0 items-center gap-2.5">
                            <img
                              src={ag.avatar}
                              alt={ag.fullName}
                              className="h-7 w-7 shrink-0 rounded-full object-cover object-top ring-1 ring-white/20"
                            />
                            <div className="min-w-0">
                              <p className="truncate text-xs font-semibold text-slate-100">
                                {item.label}
                              </p>
                              <p className={`truncate text-[10px] ${ag.accentText}`}>
                                {ag.shortName} · {ag.role}
                              </p>
                            </div>
                          </div>
                          <ArrowRight className="h-3.5 w-3.5 shrink-0 text-slate-500 transition-transform group-hover:translate-x-0.5 group-hover:text-cyan-300" />
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : (
                messages.map((msg) => {
                  if (msg.role === 'user') {
                    return (
                      <div key={msg.id} className="flex justify-end gap-2.5">
                        <div className="max-w-[85%] rounded-2xl rounded-tr-sm border border-cyan-400/25 bg-slate-800/75 px-4 py-2.5 text-xs leading-relaxed text-slate-100 sm:max-w-[75%] sm:text-sm">
                          <span className="whitespace-pre-wrap break-words">{msg.text}</span>
                          <span className="ml-3 font-mono text-[10px] text-slate-400 tabular-nums">
                            {msg.timestamp}
                          </span>
                        </div>
                        {user?.photoUrl ? (
                          <img
                            src={user.photoUrl}
                            alt={user.firstName}
                            referrerPolicy="no-referrer"
                            className="h-8 w-8 shrink-0 rounded-full object-cover ring-1 ring-slate-700"
                          />
                        ) : null}
                      </div>
                    );
                  }

                  const agent = AGENT_MAP[msg.agentId || 'commander'];
                  return (
                    <div key={msg.id} className="flex items-start gap-3">
                      <img
                        src={agent.avatar}
                        alt={agent.fullName}
                        className={`h-10 w-10 shrink-0 rounded-full object-cover object-top ring-2 ${
                          msg.isError ? 'ring-rose-400/60' : 'ring-cyan-400/45'
                        }`}
                      />
                      <div className="min-w-0 max-w-[90%] flex-1 sm:max-w-[84%]">
                        <div className="mb-1 flex flex-wrap items-center gap-2">
                          <span className="font-display text-xs font-bold text-slate-100 sm:text-sm">
                            {agent.fullName}
                          </span>
                          <span className={`rounded-md px-1.5 py-0.5 text-[10px] font-medium ${agent.badgeBg}`}>
                            {agent.shortName} · {agent.role}
                          </span>
                          <span className="font-mono text-[10px] text-slate-500 tabular-nums">
                            {msg.timestamp}
                          </span>
                        </div>

                        <div
                          className={`rounded-2xl rounded-tl-sm border px-4 py-3 ${
                            msg.isError
                              ? 'border-rose-500/35 bg-rose-500/10 text-rose-100'
                              : 'border-slate-800/90 bg-[#070c19]/90 text-slate-200'
                          }`}
                        >
                          {msg.isError ? (
                            <div className="space-y-2">
                              <div className="flex items-start gap-2">
                                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-300" />
                                <p className="text-xs leading-relaxed text-rose-200 sm:text-sm">
                                  {msg.text}
                                </p>
                              </div>
                              <NavLink
                                to="/sozlamalar/omniroute"
                                className="inline-flex items-center gap-1.5 text-xs font-semibold text-cyan-300 underline underline-offset-4 hover:text-cyan-200"
                              >
                                <KeyRound className="h-3.5 w-3.5" />
                                <span>Sozlamalarda Gemini kalitlarni tekshirish</span>
                              </NavLink>
                            </div>
                          ) : (
                            <SafeAgentMarkdown text={msg.text} />
                          )}

                          {msg.skippedAttempts && msg.skippedAttempts.length > 0 ? (
                            <div className="mt-2.5 rounded-xl border border-amber-400/25 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200">
                              <p className="font-medium">Kalit rotatsiyasi qayd etildi:</p>
                              <div className="mt-1 flex flex-wrap items-center gap-1 font-mono text-[10px]">
                                {msg.skippedAttempts.map((s, idx) => (
                                  <span key={`${s.label}-${idx}`}>
                                    {s.label} ({s.reason}) →
                                  </span>
                                ))}
                                {msg.keyLabel ? (
                                  <span className="font-semibold text-emerald-300">
                                    {msg.keyLabel}
                                  </span>
                                ) : (
                                  <span className="text-rose-300">barchasi band</span>
                                )}
                              </div>
                            </div>
                          ) : null}
                        </div>

                        {!msg.isError ? (
                          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-slate-500">
                            {msg.keyLabel ? (
                              <span className="inline-flex items-center gap-1 font-mono text-cyan-300/90">
                                <KeyRound className="h-3 w-3" />
                                {msg.keyLabel}
                              </span>
                            ) : null}
                            {msg.latencyMs ? (
                              <span className="font-mono tabular-nums">{msg.latencyMs} ms</span>
                            ) : null}
                            <button
                              type="button"
                              onClick={() => {
                                void handleCopyMessage(msg);
                              }}
                              className="inline-flex items-center gap-1 rounded px-1 py-0.5 text-slate-400 transition-colors hover:bg-white/5 hover:text-slate-200"
                            >
                              {copiedId === msg.id ? (
                                <>
                                  <Check className="h-3 w-3 text-emerald-300" />
                                  <span className="text-emerald-300">Nusxalandi</span>
                                </>
                              ) : (
                                <>
                                  <Copy className="h-3 w-3" />
                                  <span>Nusxalash</span>
                                </>
                              )}
                            </button>
                          </div>
                        ) : null}
                      </div>
                    </div>
                  );
                })
              )}

              {sending ? (
                <div className="view-enter flex items-start gap-3">
                  <img
                    src={AGENT_MAP[pendingAgentId].avatar}
                    alt={AGENT_MAP[pendingAgentId].fullName}
                    className="h-10 w-10 shrink-0 rounded-full object-cover object-top ring-2 ring-cyan-400/70 shadow-[0_0_24px_-4px_rgba(34,211,238,0.7)]"
                  />
                  <div className="rounded-2xl rounded-tl-sm border border-cyan-400/25 bg-[#070c19]/90 px-4 py-2.5">
                    <div className="flex items-center gap-2">
                      <span className="font-display text-xs font-bold text-cyan-200">
                        {AGENT_MAP[pendingAgentId].fullName}
                      </span>
                      <span className="text-xs text-slate-400">tahlil qilyapti</span>
                      <span className="inline-flex gap-1">
                        <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-cyan-400 [animation-delay:0ms]" />
                        <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-sky-400 [animation-delay:140ms]" />
                        <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-purple-400 [animation-delay:280ms]" />
                      </span>
                    </div>
                  </div>
                </div>
              ) : null}
              <div ref={scrollEndRef} />
            </div>

            {/* Composer */}
            <div className="no-print border-t border-slate-800/80 bg-[#050811]/85 p-3 sm:p-3.5">
              <div className="flex items-end gap-2.5">
                <textarea
                  ref={textareaRef}
                  rows={1}
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={handleKeyDown}
                  disabled={sending}
                  placeholder={
                    agentMode === 'auto'
                      ? 'Agentlar jamoasiga savol yozing (masalan: Bugun qaysi chatlarda nima bo‘ldi?)...'
                      : `${AGENT_MAP[agentMode].fullName} ga savol yozing...`
                  }
                  className="glass-input max-h-32 min-h-[46px] flex-1 resize-none rounded-xl px-4 py-3 text-sm text-slate-100 placeholder:text-slate-500 disabled:opacity-60"
                />
                <button
                  type="button"
                  onClick={() => {
                    void handleSend();
                  }}
                  disabled={sending || !input.trim()}
                  className="btn-neon flex h-[46px] shrink-0 items-center justify-center gap-2 rounded-xl px-5 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-45"
                >
                  {sending ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Send className="h-4 w-4" />
                  )}
                  <span className="hidden sm:inline">So‘rash</span>
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Right Sticky Panel: Jonli Tizim Konteksti */}
        <aside className="xl:col-span-3">
          <div className="glass-panel flex flex-col justify-between gap-4 rounded-3xl p-4 xl:sticky xl:top-6">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-sm font-bold text-slate-50">
                Jonli Tizim Konteksti
              </h2>
              <span className="inline-flex h-2 w-2 rounded-full bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.9)]" />
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div className="rounded-xl border border-slate-800/90 bg-[#070c19]/85 p-3">
                <p className="text-[11px] text-slate-400">Chatlar</p>
                <div className="mt-1 flex items-center justify-between">
                  <span className="font-display text-xl font-bold text-slate-50 tabular-nums">
                    {snapshot?.chatsTotal ?? 0}
                  </span>
                  <TrendingUp className="h-4 w-4 text-emerald-400" />
                </div>
              </div>

              <div className="rounded-xl border border-slate-800/90 bg-[#070c19]/85 p-3">
                <p className="text-[11px] text-slate-400">Xabarlar</p>
                <div className="mt-1 flex items-baseline justify-between gap-1">
                  <span className="font-display text-xl font-bold text-slate-50 tabular-nums">
                    {snapshot?.messagesTotal ?? 0}
                  </span>
                  <span className="font-mono text-[10px] font-semibold text-emerald-300 tabular-nums">
                    +{snapshot?.messagesToday ?? 0}
                  </span>
                </div>
              </div>

              <div className="rounded-xl border border-slate-800/90 bg-[#070c19]/85 p-3">
                <p className="text-[11px] text-slate-400">Reaksiyalar</p>
                <p className="mt-1 font-display text-xl font-bold text-slate-50 tabular-nums">
                  {snapshot?.reactionsTotal ?? 0}
                </p>
              </div>

              <div className="rounded-xl border border-slate-800/90 bg-[#070c19]/85 p-3">
                <p className="text-[11px] text-slate-400">Guruhlar</p>
                <p className="mt-1 font-display text-xl font-bold text-slate-50 tabular-nums">
                  {snapshot?.activeGroups ?? 0}
                  <span className="text-sm font-medium text-slate-500">
                    /{snapshot?.totalGroups ?? 0}
                  </span>
                </p>
              </div>

              <div className="col-span-2 rounded-xl border border-slate-800/90 bg-[#070c19]/85 p-3">
                <div className="flex items-center justify-between">
                  <p className="text-[11px] text-slate-400">Xatoliklar</p>
                  <Terminal className="h-3.5 w-3.5 text-slate-500" />
                </div>
                <p
                  className={`mt-1 font-display text-xl font-bold tabular-nums ${
                    (snapshot?.errorLogsCount ?? 0) > 0
                      ? 'text-rose-300'
                      : 'text-slate-50'
                  }`}
                >
                  {snapshot?.errorLogsCount ?? 0}
                </p>
              </div>
            </div>

            {/* Dual Area Live Sparkline */}
            <div className="rounded-2xl border border-slate-800/80 bg-[#060a14]/70 p-3">
              <div className="mb-2 flex items-center justify-between text-[10px] text-slate-400">
                <span className="inline-flex items-center gap-1">
                  <span className="h-1.5 w-1.5 rounded-full bg-sky-400" />
                  Xabar
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-1.5 w-1.5 rounded-full bg-purple-400" />
                  Reaksiya
                </span>
              </div>
              <DualSparkline hourly={snapshot?.hourlyActivity ?? []} height={94} />
            </div>

            {/* Quick Summary Footer */}
            <div className="flex items-center justify-between border-t border-slate-800/70 pt-3 text-[11px] text-slate-400">
              <span>Media fayllar</span>
              <span className="font-mono font-semibold text-purple-200 tabular-nums">
                {snapshot?.mediaTotal ?? 0} ta
              </span>
            </div>
          </div>
        </aside>
      </div>

      {/* Dynamic Visual Analysis Modal */}
      {showVisualModal ? (
        <div
          className="no-print fixed inset-0 z-50 flex items-center justify-center bg-[#03050b]/80 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label="Dinamik visual tahlil"
          onClick={() => setShowVisualModal(false)}
        >
          <div
            className="view-enter glass-panel relative w-full max-w-2xl rounded-3xl p-6 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-5 flex items-start justify-between gap-4">
              <div>
                <h2 className="font-display text-xl font-bold text-slate-50">
                  Dinamik visual tahlil
                </h2>
                <p className="mt-1 text-xs text-slate-400">
                  Soatlik trafik, media taqsimoti va eng ko‘p ishlatilgan emojilar
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowVisualModal(false)}
                aria-label="Yopish"
                className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-white/5 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="space-y-5">
              <div className="rounded-2xl border border-slate-800/90 bg-[#060a14]/80 p-4">
                <div className="mb-2 flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-200">
                    <Activity className="h-3.5 w-3.5 text-cyan-300" />
                    Soatlik xabar va reaksiya grafigi
                  </span>
                  <span className="font-mono text-[10px] text-slate-400">
                    {snapshot?.generatedAt || '—'}
                  </span>
                </div>
                <DualSparkline hourly={snapshot?.hourlyActivity ?? []} height={140} />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="rounded-2xl border border-slate-800/90 bg-[#060a14]/80 p-4">
                  <div className="mb-3 flex items-center gap-1.5 text-xs font-semibold text-slate-200">
                    <Film className="h-3.5 w-3.5 text-purple-300" />
                    Media taqsimoti
                  </div>
                  {snapshot?.mediaBreakdown?.length ? (
                    <div className="space-y-2.5">
                      {snapshot.mediaBreakdown.map((item) => {
                        const pct = Math.max(4, Math.round((item.count / maxMediaCount) * 100));
                        return (
                          <div key={item.label} className="space-y-1">
                            <div className="flex justify-between text-[11px]">
                              <span className="text-slate-300">{item.label}</span>
                              <span className="font-mono text-slate-400 tabular-nums">
                                {item.count}
                              </span>
                            </div>
                            <div className="h-2 overflow-hidden rounded-full bg-slate-900">
                              <div
                                className="h-full rounded-full bg-gradient-to-r from-cyan-400 to-purple-500"
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <p className="py-6 text-center text-xs text-slate-500">
                      Hozircha media ma’lumotlari yo‘q.
                    </p>
                  )}
                </div>

                <div className="rounded-2xl border border-slate-800/90 bg-[#060a14]/80 p-4">
                  <div className="mb-3 flex items-center gap-1.5 text-xs font-semibold text-slate-200">
                    <HeartHandshake className="h-3.5 w-3.5 text-rose-300" />
                    Top reaksiyalar
                  </div>
                  {snapshot?.topEmojis?.length ? (
                    <div className="grid grid-cols-2 gap-2">
                      {snapshot.topEmojis.map((item) => (
                        <div
                          key={item.emoji}
                          className="flex items-center justify-between rounded-xl bg-slate-900/80 px-3 py-2 ring-1 ring-slate-800"
                        >
                          <span className="text-xl leading-none">{item.emoji}</span>
                          <span className="font-mono text-xs font-semibold text-cyan-200 tabular-nums">
                            {item.count}
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="py-6 text-center text-xs text-slate-500">
                      Hozircha reaksiyalar qayd etilmagan.
                    </p>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
