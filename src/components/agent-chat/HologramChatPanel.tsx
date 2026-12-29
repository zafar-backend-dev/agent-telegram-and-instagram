import React, { useEffect, useRef, useState } from 'react';
import { NavLink } from 'react-router-dom';
import {
  AlertTriangle,
  Check,
  Copy,
  Expand,
  EyeOff,
  FileText,
  Image as ImageIcon,
  KeyRound,
  Loader2,
  Maximize2,
  Mic,
  MicOff,
  Minimize2,
  Paperclip,
  RotateCcw,
  Send,
  Shrink,
  SlidersHorizontal,
  Square,
  Trash2,
  Users,
  Volume2,
  X,
} from 'lucide-react';
import type { AgentChatMessage, AgentPersonaId } from '../../types';
import {
  ACTIVITY_LABELS,
  type AgentActivityState,
  type AgentWorkspaceProfile,
  UNIVERSE_AGENTS,
  UNIVERSE_AGENT_MAP,
  detectMentionedAgents,
  formatFileSize,
} from './agents';
import { HologramMarkdown } from './HologramMarkdown';
import { TtsPlayerDock } from './TtsPlayerDock';
import { type TtsPlayerSnapshot, sharedTtsPlayer } from '../../services/ttsPlayer';
import { copyToClipboard } from '../../services/api';

export interface ComposerAttachment {
  id: string;
  kind: 'file' | 'image';
  name: string;
  size: number;
  textContent?: string;
  previewUrl?: string;
}

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((ev: { results: ArrayLike<{ 0: { transcript: string } }> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

interface HologramChatPanelProps {
  agent: AgentWorkspaceProfile;
  agentState: AgentActivityState;
  messages: AgentChatMessage[];
  loadingMessages: boolean;
  draft: string;
  sending: boolean;
  streamingMsgId: string | null;
  streamingText: string;
  userPhotoUrl?: string;
  activeKeysCount: number;
  cooldownKeysCount: number;
  loadingContext: boolean;
  collaborators: AgentPersonaId[];
  panelSize: 'normal' | 'wide';
  fullScreen: boolean;
  speakingId: string | null;
  speakingLoadingId?: string | null;
  ttsSnapshot?: TtsPlayerSnapshot;
  localAttachments: Record<string, ComposerAttachment[]>;
  onDraftChange: (value: string) => void;
  onSend: (text: string, attachments: ComposerAttachment[]) => void;
  onRegenerate: (promptText: string) => void;
  onClearThread: () => Promise<void>;
  onInviteCollaborator: (targetId: AgentPersonaId, contextPrompt?: string) => void;
  onSwitchAgent: (targetId: AgentPersonaId) => void;
  onListeningChange: (listening: boolean) => void;
  onToggleSpeech: (msg: AgentChatMessage) => void;
  onToggleSize: () => void;
  onToggleFullScreen: () => void;
  onHidePanel: () => void;
  onOpenVoiceLab?: () => void;
  onNotify: (tone: 'info' | 'success' | 'error', msg: string) => void;
}

function StatusWave({ color, active }: { color: string; active: boolean }) {
  const heights = [36, 72, 100, 58, 84, 42];
  return (
    <span className="inline-flex h-4 items-center gap-[2px]" aria-hidden="true">
      {heights.map((h, i) => (
        <span
          key={i}
          className={`w-[2.5px] rounded-full ${active ? 'agu-wave-bar' : ''}`}
          style={{
            height: active ? `${h}%` : '32%',
            backgroundColor: color,
            animationDelay: `${i * 0.12}s`,
          }}
        />
      ))}
    </span>
  );
}

export const HologramChatPanel: React.FC<HologramChatPanelProps> = ({
  agent,
  agentState,
  messages,
  loadingMessages,
  draft,
  sending,
  streamingMsgId,
  streamingText,
  userPhotoUrl,
  activeKeysCount,
  cooldownKeysCount,
  loadingContext,
  collaborators,
  panelSize,
  fullScreen,
  speakingId,
  speakingLoadingId,
  ttsSnapshot,
  localAttachments,
  onDraftChange,
  onSend,
  onRegenerate,
  onClearThread,
  onInviteCollaborator,
  onSwitchAgent,
  onListeningChange,
  onToggleSpeech,
  onToggleSize,
  onToggleFullScreen,
  onHidePanel,
  onOpenVoiceLab,
  onNotify,
}) => {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [showCollabMenu, setShowCollabMenu] = useState(false);
  const [attachments, setAttachments] = useState<ComposerAttachment[]>([]);
  const [listening, setListening] = useState(false);

  const scrollEndRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const collabMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setConfirmClear(false);
    setShowCollabMenu(false);
  }, [agent.id]);

  useEffect(() => {
    const onOutside = (e: MouseEvent) => {
      if (
        collabMenuRef.current &&
        !collabMenuRef.current.contains(e.target as Node)
      ) {
        setShowCollabMenu(false);
      }
    };
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, []);

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [agent.id, messages.length, sending, streamingText]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 112)}px`;
  }, [draft, agent.id]);

  useEffect(() => {
    return () => {
      try {
        recognitionRef.current?.stop();
      } catch {
        // ignore stop errors
      }
      attachments.forEach((a) => {
        if (a.previewUrl) URL.revokeObjectURL(a.previewUrl);
      });
    };
  }, []);

  const handleFilePicked = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 1024 * 1024 * 2) {
      onNotify('error', 'Fayl hajmi 2 MB dan oshmasligi kerak.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const content = typeof reader.result === 'string' ? reader.result.slice(0, 6000) : '';
      setAttachments((prev) => [
        ...prev,
        {
          id: `f-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          kind: 'file',
          name: file.name,
          size: file.size,
          textContent: content,
        },
      ]);
    };
    reader.onerror = () => onNotify('error', 'Faylni o‘qib bo‘lmadi.');
    reader.readAsText(file);
  };

  const handleImagePicked = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 1024 * 1024 * 4) {
      onNotify('error', 'Rasm hajmi 4 MB dan oshmasligi kerak.');
      return;
    }
    const previewUrl = URL.createObjectURL(file);
    setAttachments((prev) => [
      ...prev,
      {
        id: `img-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        kind: 'image',
        name: file.name,
        size: file.size,
        previewUrl,
      },
    ]);
    onNotify('info', 'Rasm biriktirildi (nomi va izoh AI so‘roviga qo‘shiladi).');
  };

  const removeAttachment = (id: string) => {
    setAttachments((prev) => {
      const target = prev.find((a) => a.id === id);
      if (target?.previewUrl) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((a) => a.id !== id);
    });
  };

  const handleToggleMic = () => {
    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;

    if (!SpeechRec) {
      onNotify('info', 'Brauzeringiz ovozli kiritishni qo‘llab-quvvatlamaydi (Chrome/Edge tavsiya etiladi).');
      return;
    }

    if (listening) {
      try {
        recognitionRef.current?.stop();
      } catch {
        // ignore
      }
      setListening(false);
      onListeningChange(false);
      return;
    }

    try {
      const rec = new SpeechRec();
      rec.lang = 'uz-UZ';
      rec.interimResults = false;
      rec.continuous = false;
      rec.onresult = (event) => {
        const lastIdx = event.results.length - 1;
        const transcript = event.results[lastIdx]?.[0]?.transcript || '';
        if (transcript.trim()) {
          onDraftChange(draft ? `${draft} ${transcript.trim()}` : transcript.trim());
        }
      };
      rec.onerror = () => {
        setListening(false);
        onListeningChange(false);
        onNotify('error', 'Mikrofon orqali ovoz olinmadi. Ruxsatni tekshiring.');
      };
      rec.onend = () => {
        setListening(false);
        onListeningChange(false);
      };
      recognitionRef.current = rec;
      setListening(true);
      onListeningChange(true);
      rec.start();
    } catch {
      setListening(false);
      onListeningChange(false);
      onNotify('error', 'Mikrofonni ishga tushirib bo‘lmadi.');
    }
  };

  const triggerSend = () => {
    const trimmed = draft.trim();
    if ((!trimmed && attachments.length === 0) || sending) return;
    onSend(trimmed, attachments);
    setAttachments([]);
    textareaRef.current?.focus();
  };

  const handleCopy = async (msg: AgentChatMessage) => {
    const ok = await copyToClipboard(msg.text);
    if (ok) {
      setCopiedId(msg.id);
      window.setTimeout(
        () => setCopiedId((prev) => (prev === msg.id ? null : prev)),
        1600
      );
    }
  };

  const handleConfirmClear = async () => {
    setClearing(true);
    try {
      await onClearThread();
      setConfirmClear(false);
    } finally {
      setClearing(false);
    }
  };

  const statusMeta = ACTIVITY_LABELS[agentState];
  const isStateActive =
    agentState === 'thinking' ||
    agentState === 'working' ||
    agentState === 'listening' ||
    agentState === 'speaking';

  const lastUserPrompt = [...messages].reverse().find((m) => m.role === 'user')?.text;
  const lastAssistantId = [...messages]
    .reverse()
    .find((m) => m.role === 'assistant')?.id;

  const showKeyWarning =
    !loadingContext && (activeKeysCount === 0 || cooldownKeysCount > 0);

  const tiltClass = fullScreen
    ? 'agu-holo-fullscreen fixed inset-4 z-50 md:inset-8'
    : `${
        agent.subjectSide === 'left' ? 'agu-holo-tilt-right' : 'agu-holo-tilt-left'
      } ${
        panelSize === 'wide'
          ? 'h-full w-full lg:w-[660px]'
          : 'h-full w-full lg:w-[520px] xl:w-[570px]'
      }`;

  return (
    <section
      className={`agu-holo-panel agu-holo-border-animate agu-panel-enter relative flex flex-col overflow-hidden rounded-2xl ${tiltClass}`}
    >
      {/* Subtle hologram scanline mesh & drifting light beam */}
      <div className="agu-scan-overlay absolute inset-0 rounded-2xl" />
      <div className="agu-scan-beam rounded-2xl" aria-hidden="true" />

      {/* Luminous corner reticle brackets */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute left-1.5 top-1.5 z-30 h-4 w-4 rounded-tl-md border-l-2 border-t-2 border-sky-300/90"
      />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute right-1.5 top-1.5 z-30 h-4 w-4 rounded-tr-md border-r-2 border-t-2 border-violet-300/90"
      />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute bottom-1.5 left-1.5 z-30 h-4 w-4 rounded-bl-md border-b-2 border-l-2 border-violet-300/90"
      />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute bottom-1.5 right-1.5 z-30 h-4 w-4 rounded-br-md border-b-2 border-r-2 border-sky-300/90"
      />

      {/* Header */}
      <header className="relative z-20 flex shrink-0 items-center justify-between gap-3 border-b border-sky-300/32 bg-[#0a1d4f]/22 px-4 py-3 sm:px-5">
        <div className="flex min-w-0 items-center gap-3">
          <div
            className="h-11 w-11 shrink-0 overflow-hidden rounded-xl border bg-slate-900"
            style={{ borderColor: agent.cardBorder }}
          >
            <img
              src={agent.avatar}
              alt={agent.fullName}
              referrerPolicy="no-referrer"
              className="h-full w-full object-cover"
              style={{ objectPosition: agent.focalPoint }}
            />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h2 className="truncate font-display text-[15px] font-bold text-white">
                {agent.codeName}
              </h2>
              <span className="truncate text-[12px] text-slate-300">
                {agent.fullName}
              </span>
            </div>
            <p className="truncate text-[11.5px] text-slate-400">
              {agent.role}
            </p>
          </div>
        </div>

        {/* Live status badge + compact controls */}
        <div className="flex shrink-0 items-center gap-1.5">
          <div className="hidden items-center gap-2 rounded-xl border border-sky-300/48 bg-[#0a2159]/52 px-3 py-1.5 text-[11.5px] shadow-[0_0_22px_-4px_rgba(56,189,248,0.72)] sm:flex">
            <StatusWave color={agent.accentHex} active={isStateActive} />
            <span className={`font-semibold whitespace-nowrap ${statusMeta.tone}`}>
              {statusMeta.label}
            </span>
          </div>

          {/* Multi-agent invite */}
          <div ref={collabMenuRef} className="relative">
            <button
              type="button"
              onClick={() => setShowCollabMenu((v) => !v)}
              title="Boshqa agentni chaqirish"
              aria-label="Boshqa agentni chaqirish"
              className={`flex h-8 w-8 items-center justify-center rounded-lg border transition-colors ${
                collaborators.length > 0
                  ? 'border-violet-400/50 bg-violet-500/20 text-violet-200'
                  : 'border-white/10 bg-white/[0.04] text-slate-300 hover:border-cyan-400/40 hover:text-white'
              }`}
            >
              <Users className="h-4 w-4" />
            </button>
            {showCollabMenu ? (
              <div className="absolute right-0 top-10 z-40 w-64 rounded-xl border border-cyan-400/30 bg-[#080f24] p-2 shadow-2xl">
                <p className="px-2 pb-1.5 text-[11px] font-medium text-slate-400">
                  Jamoa hamkorligi — agent chaqirish
                </p>
                <div className="space-y-1">
                  {UNIVERSE_AGENTS.filter((a) => a.id !== agent.id).map((mate) => (
                    <div
                      key={mate.id}
                      className="flex items-center justify-between gap-2 rounded-lg p-1.5 hover:bg-white/[0.06]"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setShowCollabMenu(false);
                          onSwitchAgent(mate.id);
                        }}
                        className="flex min-w-0 flex-1 items-center gap-2 text-left"
                      >
                        <img
                          src={mate.avatar}
                          alt={mate.fullName}
                          className="h-7 w-7 shrink-0 rounded-lg object-cover"
                          style={{ objectPosition: mate.focalPoint }}
                        />
                        <div className="min-w-0">
                          <p className="truncate text-[12px] font-medium text-white">
                            {mate.codeName}
                          </p>
                          <p className="truncate text-[10.5px] text-slate-400">
                            {mate.fullName}
                          </p>
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setShowCollabMenu(false);
                          onInviteCollaborator(mate.id, lastUserPrompt);
                        }}
                        className="shrink-0 rounded-md border border-cyan-400/30 bg-cyan-500/15 px-2 py-1 text-[10.5px] font-medium text-cyan-200 hover:bg-cyan-500/25"
                      >
                        Chaqirish
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
          </div>

          {onOpenVoiceLab ? (
            <button
              type="button"
              onClick={onOpenVoiceLab}
              title="O‘zbekcha ovoz tanlash va test"
              aria-label="O‘zbekcha ovoz tanlash"
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 bg-white/[0.04] text-slate-300 transition-colors hover:border-sky-400/50 hover:text-sky-200"
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
            </button>
          ) : null}

          <button
            type="button"
            onClick={() => setConfirmClear(true)}
            disabled={messages.length === 0}
            title="Yangi suhbat / tozalash"
            aria-label="Suhbatni tozalash"
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 bg-white/[0.04] text-slate-300 transition-colors hover:border-rose-400/40 hover:text-rose-200 disabled:opacity-35"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>

          {!fullScreen ? (
            <button
              type="button"
              onClick={onToggleSize}
              title={panelSize === 'wide' ? 'Kichraytirish' : 'Kattalashtirish'}
              aria-label="Panel o‘lchami"
              className="hidden h-8 w-8 items-center justify-center rounded-lg border border-white/10 bg-white/[0.04] text-slate-300 transition-colors hover:border-cyan-400/40 hover:text-white lg:flex"
            >
              {panelSize === 'wide' ? (
                <Minimize2 className="h-3.5 w-3.5" />
              ) : (
                <Maximize2 className="h-3.5 w-3.5" />
              )}
            </button>
          ) : null}

          <button
            type="button"
            onClick={onToggleFullScreen}
            title={fullScreen ? 'Oddiy holat' : 'To‘liq ekran'}
            aria-label="To‘liq ekran"
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 bg-white/[0.04] text-slate-300 transition-colors hover:border-cyan-400/40 hover:text-white"
          >
            {fullScreen ? (
              <Shrink className="h-3.5 w-3.5" />
            ) : (
              <Expand className="h-3.5 w-3.5" />
            )}
          </button>

          {!fullScreen ? (
            <button
              type="button"
              onClick={onHidePanel}
              title="Panelni yashirish"
              aria-label="Panelni yashirish"
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 bg-white/[0.04] text-slate-300 transition-colors hover:border-cyan-400/40 hover:text-white"
            >
              <EyeOff className="h-3.5 w-3.5" />
            </button>
          ) : null}
        </div>
      </header>

      {/* Active collaborators bar (only shown when collaborating) */}
      {collaborators.length > 0 ? (
        <div className="relative z-10 flex flex-wrap items-center gap-2 border-b border-violet-400/20 bg-violet-500/10 px-4 py-1.5 text-[11.5px] text-violet-100">
          <span className="text-violet-300">Hamkorlikda:</span>
          {collaborators.map((cid) => {
            const mate = UNIVERSE_AGENT_MAP[cid];
            return (
              <button
                key={cid}
                type="button"
                onClick={() => onSwitchAgent(cid)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-black/25 px-2 py-0.5 text-[11px] text-white hover:border-cyan-400/45"
              >
                <img
                  src={mate.avatar}
                  alt={mate.fullName}
                  className="h-4 w-4 rounded-full object-cover"
                  style={{ objectPosition: mate.focalPoint }}
                />
                <span>{mate.codeName}</span>
              </button>
            );
          })}
        </div>
      ) : null}

      {/* API key warning */}
      {showKeyWarning ? (
        <div className="relative z-10 flex flex-wrap items-center justify-between gap-2 border-b border-amber-400/25 bg-amber-500/12 px-4 py-2 text-[12px] text-amber-200">
          <span className="inline-flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-300" />
            {activeKeysCount === 0
              ? 'Faol Gemini kaliti topilmadi. Sozlamalarda kalit qo‘shing.'
              : `${cooldownKeysCount} ta Gemini kalit kutishda (cooldown).`}
          </span>
          <NavLink
            to="/sozlamalar/omniroute"
            className="font-semibold text-amber-100 underline underline-offset-4 hover:text-white"
          >
            Kalitlar
          </NavLink>
        </div>
      ) : null}

      {/* Inline clear confirmation */}
      {confirmClear ? (
        <div className="relative z-10 flex flex-wrap items-center justify-between gap-2 border-b border-rose-400/25 bg-rose-500/12 px-4 py-2 text-[12px] text-rose-100">
          <span>
            Faqat <strong>{agent.codeName}</strong> bilan suhbat tarixi tozalansinmi?
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setConfirmClear(false)}
              className="rounded-md px-2.5 py-1 text-slate-200 hover:bg-white/10"
            >
              Bekor
            </button>
            <button
              type="button"
              onClick={() => {
                void handleConfirmClear();
              }}
              disabled={clearing}
              className="rounded-md bg-rose-500/85 px-2.5 py-1 font-semibold text-white hover:bg-rose-500 disabled:opacity-50"
            >
              {clearing ? 'Tozalanmoqda...' : 'Tozalash'}
            </button>
          </div>
        </div>
      ) : null}

      {/* Messages area */}
      <div className="agu-scroll relative z-10 flex-1 overflow-y-auto px-4 py-4 sm:px-5">
        {loadingMessages ? (
          <div className="space-y-4">
            <div className="h-14 w-3/4 rounded-2xl bg-white/[0.06]" />
            <div className="ml-auto h-10 w-1/2 rounded-2xl bg-cyan-500/15" />
            <div className="h-20 w-5/6 rounded-2xl bg-white/[0.06]" />
          </div>
        ) : messages.length === 0 && !sending ? (
          <div className="flex h-full flex-col items-center justify-center py-6 text-center">
            <p className="font-display text-base font-semibold text-white">
              {agent.workspaceName}
            </p>
            <p className="mt-1.5 max-w-sm text-[13px] leading-relaxed text-slate-300">
              {agent.description}
            </p>
            <div className="mt-5 w-full space-y-2">
              {agent.starters.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  onClick={() => onSend(prompt, [])}
                  className="block w-full rounded-xl border border-cyan-300/25 bg-[#0a183b]/42 px-3.5 py-2.5 text-left text-[13px] text-slate-100 transition-colors hover:border-cyan-300/60 hover:bg-cyan-500/18"
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            {messages.map((msg) => {
              const attached = localAttachments[msg.id] || [];

              if (msg.role === 'user') {
                return (
                  <div key={msg.id} className="flex items-end justify-end gap-2">
                    <div className="max-w-[84%] rounded-2xl rounded-br-sm border border-sky-300/45 bg-gradient-to-br from-blue-600/58 to-indigo-600/52 px-3.5 py-2.5 text-[13.5px] leading-relaxed text-white shadow-[0_0_22px_-8px_rgba(56,189,248,0.6)]">
                      {attached.length > 0 ? (
                        <div className="mb-2 flex flex-wrap gap-2">
                          {attached.map((att) =>
                            att.kind === 'image' && att.previewUrl ? (
                              <img
                                key={att.id}
                                src={att.previewUrl}
                                alt={att.name}
                                className="max-h-32 rounded-lg border border-white/20 object-cover"
                              />
                            ) : (
                              <div
                                key={att.id}
                                className="inline-flex items-center gap-1.5 rounded-lg border border-white/20 bg-black/25 px-2.5 py-1 text-[11px]"
                              >
                                <FileText className="h-3.5 w-3.5 text-cyan-300" />
                                <span className="truncate max-w-[160px]">{att.name}</span>
                              </div>
                            )
                          )}
                        </div>
                      ) : null}
                      <p className="whitespace-pre-wrap break-words">{msg.text}</p>
                      <p className="mt-1 text-right font-mono text-[10.5px] text-sky-200/75 tabular-nums">
                        {msg.timestamp}
                      </p>
                    </div>
                    {userPhotoUrl ? (
                      <img
                        src={userPhotoUrl}
                        alt="Siz"
                        referrerPolicy="no-referrer"
                        className="h-7 w-7 shrink-0 rounded-full border border-white/25 object-cover"
                      />
                    ) : null}
                  </div>
                );
              }

              const isStreamingThis = streamingMsgId === msg.id;
              const displayedText = isStreamingThis ? streamingText : msg.text;
              const mentioned = !msg.isError
                ? detectMentionedAgents(msg.text, agent.id)
                : [];
              const isSpeakingThis = speakingId === msg.id;

              return (
                <div key={msg.id} className="flex items-start gap-2.5">
                  <img
                    src={agent.avatar}
                    alt={agent.fullName}
                    referrerPolicy="no-referrer"
                    className="mt-0.5 h-8 w-8 shrink-0 rounded-xl border border-white/15 object-cover"
                    style={{ objectPosition: agent.focalPoint }}
                  />
                  <div className="min-w-0 max-w-[88%] flex-1">
                    <div
                      className={`rounded-2xl rounded-tl-sm px-3.5 py-2.5 ${
                        msg.isError
                          ? 'border border-rose-400/40 bg-rose-500/20 text-rose-100'
                          : 'border border-sky-300/22 bg-[#0d1c45]/60 text-slate-100'
                      }`}
                    >
                      {msg.isError ? (
                        <div className="space-y-2 text-[13px]">
                          <div className="flex items-start gap-2">
                            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-300" />
                            <p className="leading-relaxed">{msg.text}</p>
                          </div>
                          <NavLink
                            to="/sozlamalar/omniroute"
                            className="inline-flex items-center gap-1.5 text-[12px] font-medium text-cyan-300 underline underline-offset-4 hover:text-white"
                          >
                            <KeyRound className="h-3.5 w-3.5" />
                            <span>Gemini kalitlarni tekshirish</span>
                          </NavLink>
                        </div>
                      ) : (
                        <HologramMarkdown text={displayedText} />
                      )}

                      {msg.skippedAttempts && msg.skippedAttempts.length > 0 ? (
                        <p className="mt-2 border-t border-white/10 pt-1.5 font-mono text-[10.5px] text-amber-200/90">
                          Kalit rotatsiyasi: {msg.skippedAttempts.map((s) => s.label).join(' → ')}
                          {msg.keyLabel ? ` → ${msg.keyLabel}` : ''}
                        </p>
                      ) : null}

                      {/* Detected collaboration handoff actions */}
                      {mentioned.length > 0 && !isStreamingThis ? (
                        <div className="mt-2.5 flex flex-wrap items-center gap-1.5 border-t border-white/10 pt-2">
                          <span className="text-[11px] text-violet-200">
                            Hamkorlikka chaqirish:
                          </span>
                          {mentioned.map((mid) => {
                            const mate = UNIVERSE_AGENT_MAP[mid];
                            return (
                              <button
                                key={mid}
                                type="button"
                                onClick={() => onInviteCollaborator(mid, lastUserPrompt)}
                                className="inline-flex items-center gap-1.5 rounded-lg border border-violet-400/35 bg-violet-500/15 px-2 py-1 text-[11px] font-medium text-white hover:border-cyan-400/50 hover:bg-cyan-500/15"
                              >
                                <img
                                  src={mate.avatar}
                                  alt={mate.fullName}
                                  className="h-4 w-4 rounded-full object-cover"
                                  style={{ objectPosition: mate.focalPoint }}
                                />
                                <span>{mate.codeName}</span>
                              </button>
                            );
                          })}
                        </div>
                      ) : null}

                      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[10.5px] text-slate-400">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono tabular-nums">{msg.timestamp}</span>
                          {msg.latencyMs ? (
                            <span className="font-mono tabular-nums">{msg.latencyMs} ms</span>
                          ) : null}
                          {msg.keyLabel ? (
                            <span className="hidden font-mono sm:inline">{msg.keyLabel}</span>
                          ) : null}
                        </div>

                        {!msg.isError ? (
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => onToggleSpeech(msg)}
                              title={
                                speakingLoadingId === msg.id
                                  ? 'O‘zbekcha ovoz tayyorlanmoqda...'
                                  : isSpeakingThis
                                    ? 'To‘xtatish'
                                    : 'Tabiiy o‘zbekcha ovozda o‘qish'
                              }
                              className="rounded p-1 text-slate-400 hover:bg-white/10 hover:text-cyan-200"
                            >
                              {speakingLoadingId === msg.id ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin text-cyan-300" />
                              ) : isSpeakingThis ? (
                                <Square className="h-3 w-3 fill-current text-cyan-300" />
                              ) : (
                                <Volume2 className="h-3.5 w-3.5" />
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                void handleCopy(msg);
                              }}
                              title="Javobni nusxalash"
                              className="rounded p-1 text-slate-400 hover:bg-white/10 hover:text-white"
                            >
                              {copiedId === msg.id ? (
                                <Check className="h-3.5 w-3.5 text-emerald-300" />
                              ) : (
                                <Copy className="h-3.5 w-3.5" />
                              )}
                            </button>
                            {msg.id === lastAssistantId && lastUserPrompt && !sending ? (
                              <button
                                type="button"
                                onClick={() => onRegenerate(lastUserPrompt)}
                                title="Javobni qayta yaratish"
                                className="rounded p-1 text-slate-400 hover:bg-white/10 hover:text-cyan-200"
                              >
                                <RotateCcw className="h-3.5 w-3.5" />
                              </button>
                            ) : null}
                          </div>
                        ) : null}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}

            {sending ? (
              <div className="flex items-center gap-2.5">
                <img
                  src={agent.avatar}
                  alt={agent.fullName}
                  className="h-8 w-8 rounded-xl border border-cyan-400/50 object-cover"
                  style={{ objectPosition: agent.focalPoint }}
                />
                <div className="inline-flex items-center gap-2.5 rounded-2xl rounded-tl-sm border border-cyan-300/40 bg-[#0b1b42]/55 px-4 py-2.5 text-[12.5px] text-cyan-100 shadow-[0_0_22px_-8px_rgba(56,189,248,0.55)]">
                  <StatusWave color={agent.accentHex} active />
                  <span>{agent.codeName} javob tayyorlamoqda...</span>
                </div>
              </div>
            ) : null}
            <div ref={scrollEndRef} />
          </div>
        )}
      </div>

      {/* Attachment previews in composer */}
      {attachments.length > 0 ? (
        <div className="relative z-10 flex flex-wrap gap-2 border-t border-white/[0.08] bg-[#060b1d]/80 px-4 py-2">
          {attachments.map((att) => (
            <div
              key={att.id}
              className="inline-flex items-center gap-2 rounded-lg border border-cyan-400/30 bg-cyan-500/10 px-2.5 py-1 text-[11.5px] text-slate-100"
            >
              {att.kind === 'image' && att.previewUrl ? (
                <img
                  src={att.previewUrl}
                  alt={att.name}
                  className="h-6 w-6 rounded object-cover"
                />
              ) : (
                <FileText className="h-3.5 w-3.5 text-cyan-300" />
              )}
              <span className="max-w-[140px] truncate">{att.name}</span>
              <span className="text-[10px] text-slate-400">
                {formatFileSize(att.size)}
              </span>
              <button
                type="button"
                onClick={() => removeAttachment(att.id)}
                aria-label="Olib tashlash"
                className="text-slate-400 hover:text-white"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          ))}
        </div>
      ) : null}

      {/* Continuous Long-Text TTS Player Dock (renders only when active) */}
      {ttsSnapshot && ttsSnapshot.stage !== 'idle' ? (
        <TtsPlayerDock
          snapshot={ttsSnapshot}
          onPause={() => sharedTtsPlayer.pause()}
          onResume={() => sharedTtsPlayer.resume()}
          onStop={() => sharedTtsPlayer.stop()}
          onRestart={() => sharedTtsPlayer.restart()}
          onPrev={() => sharedTtsPlayer.prevChunk()}
          onNext={() => sharedTtsPlayer.nextChunk()}
          onSkipTo={(idx) => sharedTtsPlayer.skipToChunk(idx)}
          onRetry={() => sharedTtsPlayer.retryFailed()}
          onSpeedChange={(rate) => sharedTtsPlayer.setPlaybackRate(rate)}
        />
      ) : null}

      {/* Composer */}
      <div className="relative z-10 shrink-0 border-t border-sky-300/32 bg-[#08153b]/36 p-3 sm:px-4">
        <input
          ref={fileInputRef}
          type="file"
          accept=".txt,.md,.json,.csv,.js,.ts,.tsx,.py,.sql,.log,.html,.css"
          className="hidden"
          onChange={handleFilePicked}
        />
        <input
          ref={imageInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={handleImagePicked}
        />

        <div className="flex items-end gap-1.5 rounded-xl border border-sky-300/42 bg-[#0a1842]/45 p-1.5 focus-within:border-sky-300/80 focus-within:shadow-[0_0_22px_-6px_rgba(56,189,248,0.65)]">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            title="Fayl biriktirish"
            aria-label="Fayl biriktirish"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-300 transition-colors hover:bg-white/[0.08] hover:text-cyan-200"
          >
            <Paperclip className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={() => imageInputRef.current?.click()}
            title="Rasm biriktirish"
            aria-label="Rasm biriktirish"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-300 transition-colors hover:bg-white/[0.08] hover:text-violet-200"
          >
            <ImageIcon className="h-4 w-4" />
          </button>

          <textarea
            ref={textareaRef}
            rows={1}
            value={draft}
            onChange={(e) => onDraftChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                triggerSend();
              }
            }}
            disabled={sending}
            placeholder={
              listening
                ? 'Tinglanmoqda... gapiring'
                : `${agent.codeName} ga xabar yozing...`
            }
            className="max-h-28 min-h-[36px] flex-1 resize-none bg-transparent px-2 py-2 text-[13.5px] text-white placeholder:text-slate-400 focus:outline-none disabled:opacity-60"
          />

          <button
            type="button"
            onClick={handleToggleMic}
            title={listening ? 'Tinglashni to‘xtatish' : 'Ovozli xabar (mikrofon)'}
            aria-label="Ovozli xabar"
            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg transition-colors ${
              listening
                ? 'bg-rose-500/25 text-rose-200 ring-1 ring-rose-400/60'
                : 'text-slate-300 hover:bg-white/[0.08] hover:text-sky-200'
            }`}
          >
            {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
          </button>

          <button
            type="button"
            onClick={triggerSend}
            disabled={sending || (!draft.trim() && attachments.length === 0)}
            aria-label="Xabar yuborish"
            className="agu-send-btn flex h-9 w-11 shrink-0 items-center justify-center rounded-lg text-white disabled:cursor-not-allowed disabled:opacity-45"
          >
            {sending ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Send className="h-4 w-4" />
            )}
          </button>
        </div>
      </div>
    </section>
  );
};
