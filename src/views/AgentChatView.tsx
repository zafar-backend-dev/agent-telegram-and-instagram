import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { NavLink, useNavigate, useParams } from 'react-router-dom';
import {
  Activity,
  ArrowLeft,
  CheckCircle2,
  Clock,
  MessageSquare,
  PanelRightOpen,
  RefreshCw,
  Shield,
  Users,
} from 'lucide-react';
import type {
  AgentChatMessage,
  AgentChatSnapshot,
  AgentPersonaId,
  GeminiKeyItem,
} from '../types';
import { useAuth } from '../context/AuthContext';
import {
  clearAgentChatMessages,
  fetchAgentChatContext,
  fetchAgentChatMessages,
  formatUptime,
  nowTimeString,
  sendAgentChatMessage,
} from '../services/api';
import {
  type TtsPlayerSnapshot,
  sharedTtsPlayer,
} from '../services/ttsPlayer';
import type { ToastItem } from '../components/ui/Controls';
import {
  ACTIVITY_LABELS,
  type AgentActivityState,
  HUB_UNIVERSE_BACKDROP,
  UNIVERSE_AGENTS,
  UNIVERSE_AGENT_MAP,
  createEmptyAgentThreads,
  detectMentionedAgents,
  groupMessagesByAgent,
  isAgentPersonaId,
} from '../components/agent-chat/agents';
import { UniverseStage3D } from '../components/agent-chat/UniverseStage3D';
import { AgentCardStrip } from '../components/agent-chat/AgentCardStrip';
import {
  type ComposerAttachment,
  HologramChatPanel,
} from '../components/agent-chat/HologramChatPanel';
import {
  type PreferredVoiceSetting,
  UzbekVoiceLabModal,
} from '../components/agent-chat/UzbekVoiceLabModal';
import '../components/agent-chat/agentChat.css';

export function AgentChatView({
  onNotify,
}: {
  onNotify: (tone: ToastItem['tone'], message: string) => void;
}) {
  const { user } = useAuth();
  const { agentId: routeAgentId } = useParams<{ agentId?: string }>();
  const navigate = useNavigate();

  // 'hub' displays the full 3D Collaboration Universe (image_2cf73bdd);
  // selecting any agent zooms smoothly into their workstation + Hologram Chat (image_8048f86f)
  const [selectedAgentId, setSelectedAgentId] = useState<AgentPersonaId | null>(() =>
    isAgentPersonaId(routeAgentId) ? routeAgentId : null
  );

  const [threads, setThreads] = useState<Record<AgentPersonaId, AgentChatMessage[]>>(
    createEmptyAgentThreads
  );
  const [drafts, setDrafts] = useState<Record<AgentPersonaId, string>>({
    commander: '',
    analyst: '',
    scout: '',
    sentinel: '',
  });
  const [sendingByAgent, setSendingByAgent] = useState<Record<AgentPersonaId, boolean>>({
    commander: false,
    analyst: false,
    scout: false,
    sentinel: false,
  });
  const [listeningAgent, setListeningAgent] = useState<AgentPersonaId | null>(null);
  const [ttsSnapshot, setTtsSnapshot] = useState<TtsPlayerSnapshot>(() =>
    sharedTtsPlayer.getSnapshot()
  );
  const [voiceLabOpen, setVoiceLabOpen] = useState(false);
  const [preferredVoice, setPreferredVoice] = useState<PreferredVoiceSetting>(() => {
    try {
      const saved = window.localStorage.getItem('agu_preferred_tts_voice');
      if (
        saved === 'auto' ||
        saved === 'Charon' ||
        saved === 'Kore' ||
        saved === 'Puck' ||
        saved === 'Zephyr' ||
        saved === 'Fenrir'
      ) {
        return saved;
      }
    } catch {
      // ignore storage errors
    }
    return 'auto';
  });
  const [collaborators, setCollaborators] = useState<AgentPersonaId[]>([]);
  const [localAttachments, setLocalAttachments] = useState<
    Record<string, ComposerAttachment[]>
  >({});

  // Smooth typewriter streaming reveal for freshly arrived real API replies
  const [streamingMsgId, setStreamingMsgId] = useState<string | null>(null);
  const [streamingText, setStreamingText] = useState('');
  const streamTimerRef = useRef<number | null>(null);

  // Hologram panel layout controls
  const [panelSize, setPanelSize] = useState<'normal' | 'wide'>('normal');
  const [panelHidden, setPanelHidden] = useState(false);
  const [fullScreen, setFullScreen] = useState(false);

  // Real backend telemetry & key state
  const [loadingMessages, setLoadingMessages] = useState(true);
  const [loadingContext, setLoadingContext] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [keys, setKeys] = useState<GeminiKeyItem[]>([]);
  const [snapshot, setSnapshot] = useState<AgentChatSnapshot | null>(null);

  // Gentle cursor parallax on the agent portrait stage
  const [parallax, setParallax] = useState({ x: 0, y: 0 });
  const stageRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (isAgentPersonaId(routeAgentId)) {
      setSelectedAgentId(routeAgentId);
      setPanelHidden(false);
    } else if (!routeAgentId) {
      setSelectedAgentId(null);
      setFullScreen(false);
    }
  }, [routeAgentId]);

  useEffect(() => {
    let alive = true;
    setLoadingMessages(true);
    void fetchAgentChatMessages()
      .then((res) => {
        if (!alive) return;
        if (res.ok) {
          setThreads(groupMessagesByAgent(res.messages));
        }
      })
      .finally(() => {
        if (alive) setLoadingMessages(false);
      });
    return () => {
      alive = false;
    };
  }, [user?.id]);

  const loadContext = useCallback(
    async (manual = false) => {
      if (manual) setRefreshing(true);
      else setLoadingContext(true);
      try {
        const res = await fetchAgentChatContext();
        if (res.ok && res.data) {
          setKeys(res.data.keys);
          setSnapshot(res.data.snapshot);
          if (manual) {
            onNotify('success', 'Jonli tizim holati yangilandi.');
          }
        } else if (manual) {
          onNotify('error', res.message || 'Ma’lumotlarni yangilab bo‘lmadi.');
        }
      } finally {
        setLoadingContext(false);
        setRefreshing(false);
      }
    },
    [onNotify]
  );

  useEffect(() => {
    void loadContext(false);
  }, [loadContext]);

  useEffect(() => {
    sharedTtsPlayer.setUserScope(user?.id);
  }, [user?.id]);

  useEffect(() => {
    const unsubscribe = sharedTtsPlayer.subscribe(setTtsSnapshot);
    return () => {
      unsubscribe();
      sharedTtsPlayer.stop();
      if (streamTimerRef.current) {
        window.clearInterval(streamTimerRef.current);
      }
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  const startReveal = useCallback((msgId: string, fullText: string) => {
    if (streamTimerRef.current) {
      window.clearInterval(streamTimerRef.current);
      streamTimerRef.current = null;
    }
    if (!fullText || fullText.length > 2600) {
      setStreamingMsgId(null);
      setStreamingText('');
      return;
    }
    setStreamingMsgId(msgId);
    setStreamingText('');
    let cursor = 0;
    const step = Math.max(4, Math.ceil(fullText.length / 75));
    streamTimerRef.current = window.setInterval(() => {
      cursor = Math.min(fullText.length, cursor + step);
      setStreamingText(fullText.slice(0, cursor));
      if (cursor >= fullText.length && streamTimerRef.current) {
        window.clearInterval(streamTimerRef.current);
        streamTimerRef.current = null;
        setStreamingMsgId(null);
        setStreamingText('');
      }
    }, 18);
  }, []);

  const handleSelectAgent = (id: AgentPersonaId) => {
    setSelectedAgentId(id);
    setPanelHidden(false);
    setFullScreen(false);
    navigate(`/agent-chat/${id}`, { replace: true });
  };

  const handleReturnHub = () => {
    setSelectedAgentId(null);
    setFullScreen(false);
    setPanelHidden(false);
    navigate('/agent-chat', { replace: true });
  };

  const sendToAgent = useCallback(
    async (
      agentId: AgentPersonaId,
      rawText: string,
      attachments: ComposerAttachment[] = [],
      fromCollab = false
    ) => {
      if ((!rawText && attachments.length === 0) || sendingByAgent[agentId]) return;

      // Build real backend prompt including attached file text honestly
      const sections: string[] = [];
      if (rawText) sections.push(rawText);
      for (const att of attachments) {
        if (att.kind === 'file' && att.textContent) {
          sections.push(
            `\n[Biriktirilgan fayl: ${att.name}]\n\`\`\`\n${att.textContent.slice(0, 4000)}\n\`\`\``
          );
        } else if (att.kind === 'image') {
          sections.push(`\n[Biriktirilgan rasm nomi: ${att.name}]`);
        }
      }
      const promptPayload = sections.join('\n').trim().slice(0, 1500);
      const displayLabel =
        rawText ||
        attachments
          .map((a) => (a.kind === 'image' ? `Rasm: ${a.name}` : `Fayl: ${a.name}`))
          .join(', ');

      const userMsgId = `u-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const userMsg: AgentChatMessage = {
        id: userMsgId,
        role: 'user',
        text: displayLabel,
        timestamp: nowTimeString(),
        agentId,
      };

      if (attachments.length > 0) {
        setLocalAttachments((prev) => ({
          ...prev,
          [userMsgId]: attachments,
        }));
      }

      const historyPayload = threads[agentId]
        .filter((m) => !m.isError)
        .slice(-14)
        .map((m) => ({ role: m.role, text: m.text, time: m.timestamp }));

      setThreads((prev) => ({
        ...prev,
        [agentId]: [...prev[agentId], userMsg],
      }));
      if (!fromCollab) {
        setDrafts((prev) => ({ ...prev, [agentId]: '' }));
      }
      setSendingByAgent((prev) => ({ ...prev, [agentId]: true }));

      try {
        const res = await sendAgentChatMessage({
          message: promptPayload,
          agentMode: agentId,
          history: historyPayload,
        });

        if (res.ok && res.data) {
          const data = res.data;
          setKeys(data.keys);
          setSnapshot(data.snapshot);

          const replyId = `a-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
          const replyMsg: AgentChatMessage = {
            id: replyId,
            role: 'assistant',
            text: data.reply,
            timestamp: nowTimeString(),
            agentId,
            provider: data.provider,
            model: data.model,
            keyLabel: data.keyLabel,
            latencyMs: data.latencyMs,
            skippedAttempts: data.skippedAttempts,
          };

          setThreads((prev) => ({
            ...prev,
            [agentId]: [...prev[agentId], replyMsg],
          }));
          startReveal(replyId, data.reply);

          const mentioned = detectMentionedAgents(data.reply, agentId);
          if (mentioned.length > 0) {
            setCollaborators((prev) => Array.from(new Set([...prev, ...mentioned])));
          }

          if (data.skippedAttempts && data.skippedAttempts.length > 0) {
            onNotify(
              'info',
              `Limit sababli ${data.skippedAttempts.length} ta Gemini kalitdan keyingi kalitga o‘tildi.`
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
            agentId,
            skippedAttempts: res.skippedAttempts,
            isError: true,
          };
          setThreads((prev) => ({
            ...prev,
            [agentId]: [...prev[agentId], errMsg],
          }));
          onNotify('error', res.message || 'Javob olib bo‘lmadi.');
        }
      } finally {
        setSendingByAgent((prev) => ({ ...prev, [agentId]: false }));
      }
    },
    [onNotify, sendingByAgent, startReveal, threads]
  );

  const handleInviteCollaborator = (
    targetId: AgentPersonaId,
    contextPrompt?: string
  ) => {
    setCollaborators((prev) =>
      prev.includes(targetId) ? prev : [...prev, targetId]
    );
    const mate = UNIVERSE_AGENT_MAP[targetId];
    setSelectedAgentId(targetId);
    setPanelHidden(false);
    navigate(`/agent-chat/${targetId}`, { replace: true });

    if (contextPrompt) {
      const originName = selectedAgentId
        ? UNIVERSE_AGENT_MAP[selectedAgentId].codeName
        : 'Commander';
      onNotify('info', `${mate.codeName} hamkorlikka chaqirildi!`);
      void sendToAgent(
        targetId,
        `${originName} sizni hamkorlikka chaqirdi. Foydalanuvchi savoli: "${contextPrompt}". O‘z yo‘nalishingiz bo‘yicha qisqa va aniq javob bering.`,
        [],
        true
      );
    } else {
      onNotify('info', `${mate.codeName} ish muhitiga o‘tildi.`);
    }
  };

  const handleClearActiveThread = async () => {
    if (!selectedAgentId) return;
    const ok = await clearAgentChatMessages(selectedAgentId);
    if (!ok) {
      onNotify('error', 'Suhbat tarixini tozalab bo‘lmadi.');
      return;
    }
    setThreads((prev) => ({
      ...prev,
      [selectedAgentId]: [],
    }));
    setCollaborators((prev) => prev.filter((c) => c !== selectedAgentId));
    onNotify(
      'info',
      `${UNIVERSE_AGENT_MAP[selectedAgentId].codeName} bilan suhbat tozalandi.`
    );
  };

  const speakingId =
    ttsSnapshot.stage === 'playing' || ttsSnapshot.stage === 'paused' || ttsSnapshot.stage === 'buffering'
      ? ttsSnapshot.sessionId
      : null;
  const speakingLoadingId =
    ttsSnapshot.stage === 'analyzing' ||
    ttsSnapshot.stage === 'chunking' ||
    ttsSnapshot.stage === 'generating'
      ? ttsSnapshot.sessionId
      : null;
  const speakingAgent =
    ttsSnapshot.stage === 'playing' || ttsSnapshot.stage === 'buffering'
      ? ttsSnapshot.agentId
      : null;

  const handleToggleSpeech = (msg: AgentChatMessage) => {
    if (ttsSnapshot.sessionId === msg.id) {
      if (ttsSnapshot.stage === 'playing') {
        sharedTtsPlayer.pause();
        return;
      }
      if (ttsSnapshot.stage === 'paused') {
        sharedTtsPlayer.resume();
        return;
      }
      if (
        ttsSnapshot.stage === 'analyzing' ||
        ttsSnapshot.stage === 'chunking' ||
        ttsSnapshot.stage === 'generating' ||
        ttsSnapshot.stage === 'buffering'
      ) {
        sharedTtsPlayer.stop();
        return;
      }
    }

    const targetAgent: AgentPersonaId =
      msg.agentId && isAgentPersonaId(msg.agentId)
        ? msg.agentId
        : selectedAgentId || 'commander';
    const voiceOverride = preferredVoice === 'auto' ? undefined : preferredVoice;

    void sharedTtsPlayer.playText({
      sessionId: msg.id,
      text: msg.text,
      agentId: targetAgent,
      voice: voiceOverride,
    });
  };

  const activeKeysCount = keys.filter((k) => k.enabled && k.status === 'active').length;
  const cooldownKeysCount = keys.filter(
    (k) => k.enabled && k.status === 'cooldown'
  ).length;
  const totalEnabledKeys = Math.max(keys.filter((k) => k.enabled).length, 0);
  const keyHealthPct =
    totalEnabledKeys > 0 ? Math.round((activeKeysCount / totalEnabledKeys) * 100) : 0;

  const agentStates = useMemo<Record<AgentPersonaId, AgentActivityState>>(() => {
    const base: Record<AgentPersonaId, AgentActivityState> = {
      commander: 'online',
      analyst: 'online',
      scout: 'online',
      sentinel: 'online',
    };
    for (const ag of UNIVERSE_AGENTS) {
      if (!loadingContext && activeKeysCount === 0) {
        base[ag.id] = 'offline';
      } else if (sendingByAgent[ag.id]) {
        base[ag.id] = 'thinking';
      } else if (listeningAgent === ag.id) {
        base[ag.id] = 'listening';
      } else if (speakingAgent === ag.id || (streamingMsgId && selectedAgentId === ag.id)) {
        base[ag.id] = 'speaking';
      } else if (collaborators.includes(ag.id) && ag.id !== selectedAgentId) {
        base[ag.id] = 'working';
      } else {
        base[ag.id] = 'online';
      }
    }
    return base;
  }, [
    activeKeysCount,
    collaborators,
    listeningAgent,
    loadingContext,
    selectedAgentId,
    sendingByAgent,
    speakingAgent,
    streamingMsgId,
  ]);

  const messageCounts = useMemo<Record<AgentPersonaId, number>>(
    () => ({
      commander: threads.commander.length,
      analyst: threads.analyst.length,
      scout: threads.scout.length,
      sentinel: threads.sentinel.length,
    }),
    [threads]
  );

  const activeAgent = selectedAgentId ? UNIVERSE_AGENT_MAP[selectedAgentId] : null;
  const activeStageState: AgentActivityState = selectedAgentId
    ? agentStates[selectedAgentId]
    : Object.values(sendingByAgent).some(Boolean)
      ? 'thinking'
      : 'online';

  const onlineCount = Object.values(agentStates).filter((s) => s === 'online').length;
  const busyCount = Object.values(agentStates).filter(
    (s) => s === 'thinking' || s === 'working' || s === 'listening' || s === 'speaking'
  ).length;
  const offlineCount = Object.values(agentStates).filter((s) => s === 'offline').length;

  const handleStagePointer = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) return;
    const x = ((e.clientX - rect.left) / rect.width - 0.5) * 10;
    const y = ((e.clientY - rect.top) / rect.height - 0.5) * 6;
    setParallax({ x, y });
  };

  return (
    <div
      ref={stageRef}
      onMouseMove={handleStagePointer}
      className="agu-shell relative flex min-h-[calc(100vh-8.2rem)] flex-col justify-between lg:h-[calc(100vh-8.2rem)]"
    >
      {/* Photorealistic 16:9 UE5 Virtual Office Backdrop (1:1 Reference Match) */}
      <div
        className="pointer-events-none absolute inset-0 z-0 overflow-hidden bg-[#040713]"
        aria-hidden="true"
      >
        <div
          className="agu-room-breath absolute inset-0 transition-transform duration-500 ease-out"
          style={{
            transform: `translate3d(${(-parallax.x).toFixed(1)}px, ${(-parallax.y).toFixed(1)}px, 0) scale(1.03)`,
          }}
        >
          <img
            key={activeAgent ? activeAgent.id : 'hub'}
            src={activeAgent ? activeAgent.roomBackdrop : HUB_UNIVERSE_BACKDROP}
            alt=""
            className="h-full w-full object-cover transition-opacity duration-500"
            style={{
              objectPosition: activeAgent
                ? activeAgent.subjectSide === 'left'
                  ? '30% 42%'
                  : '70% 42%'
                : '50% 46%',
            }}
          />
        </div>

        {/* Light cinematic edge vignette keeping the UE5 scene vivid and razor sharp */}
        <div
          className="absolute inset-0"
          style={{
            background: activeAgent
              ? 'linear-gradient(180deg, rgba(4,7,19,0.52) 0%, rgba(4,7,19,0.02) 22%, rgba(4,7,19,0.04) 76%, rgba(4,7,19,0.52) 100%)'
              : 'linear-gradient(180deg, rgba(4,7,19,0.48) 0%, rgba(4,7,19,0.0) 24%, rgba(4,7,19,0.06) 72%, rgba(4,7,19,0.68) 100%)',
          }}
        />
      </div>

      {/* Subtle Interactive Three.js Floating Hologram Energy Motes */}
      <UniverseStage3D
        mode={selectedAgentId ?? 'hub'}
        activeState={activeStageState}
        className="pointer-events-none absolute inset-0 z-[1]"
      />

      {/* Top Row: 4 Compact Holographic Agent Selector Cards */}
      <div className="no-print relative z-20 shrink-0 px-3 pt-3 sm:px-4 sm:pt-3.5">
        <AgentCardStrip
          selectedAgentId={selectedAgentId}
          agentStates={agentStates}
          collaborators={collaborators}
          messageCounts={messageCounts}
          onSelect={handleSelectAgent}
        />
      </div>

      {/* Main Content Area: Hub View OR Selected Agent 1-on-1 Hologram Workspace */}
      {!activeAgent ? (
        /* ================= HUB / COLLABORATION UNIVERSE VIEW (1:1 Reference 1) ================= */
        <div className="relative z-10 flex flex-1 flex-col justify-between gap-4 px-3 py-3 sm:px-4 sm:pb-4">
          <div className="flex flex-1 flex-col items-stretch justify-between gap-4 lg:flex-row lg:items-center lg:justify-end">
            {/* Center & left open cleanly so the neon AI AGENTS COLLABORATION sign and Earth globe shine */}
            <div className="flex-1 text-center lg:hidden">
              <p className="font-display text-lg font-bold text-white drop-shadow">
                AI Agent Universe
              </p>
              <p className="mt-1 text-[12px] text-slate-200">
                Suhbat boshlash uchun yuqoridagi agentlardan birini tanlang
              </p>
            </div>

            {/* Right Jonli faollik Panel (real backend recentTimeline logs) */}
            <aside className="agu-holo-panel-subtle w-full rounded-2xl p-3.5 lg:w-[270px] lg:shrink-0">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="font-display text-[13px] font-semibold text-white">
                  Jonli faollik
                </h2>
                <button
                  type="button"
                  onClick={() => {
                    void loadContext(true);
                  }}
                  disabled={refreshing}
                  className="inline-flex items-center gap-1 rounded-md border border-emerald-400/35 bg-emerald-500/15 px-2 py-0.5 text-[10.5px] font-medium text-emerald-300 hover:bg-emerald-500/25 disabled:opacity-50"
                >
                  <RefreshCw className={`h-3 w-3 ${refreshing ? 'animate-spin' : ''}`} />
                  <span>Jonli</span>
                </button>
              </div>

              {snapshot?.recentTimeline?.length ? (
                <div className="space-y-2.5">
                  {snapshot.recentTimeline.slice(0, 4).map((entry) => (
                    <div
                      key={entry.id}
                      className="flex items-start gap-2.5 rounded-xl bg-white/[0.03] p-2"
                    >
                      <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-cyan-400/25 bg-cyan-500/10 text-cyan-300">
                        {entry.module === 'security' ? (
                          <Shield className="h-3.5 w-3.5" />
                        ) : (
                          <Activity className="h-3.5 w-3.5" />
                        )}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="line-clamp-2 text-[11.5px] leading-snug text-slate-200">
                          {entry.message}
                        </p>
                        <p className="mt-0.5 font-mono text-[10px] text-slate-400 tabular-nums">
                          {entry.module} · {entry.timestamp.slice(0, 5)}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="py-6 text-center text-[12px] text-slate-400">
                  Hozircha jonli loglar mavjud emas. Agentlardan birini tanlab suhbat boshlang.
                </p>
              )}
            </aside>
          </div>

          {/* Bottom Command Bar matching Reference 1 exactly */}
          <div className="grid grid-cols-1 items-end gap-3 md:grid-cols-12">
            {/* Jamoa Statistikasi */}
            <div className="agu-holo-panel-subtle rounded-2xl px-4 py-3 md:col-span-4">
              <p className="text-[11.5px] font-semibold text-slate-200">
                Jamoa Statistikasi
              </p>
              <div className="mt-2.5 grid grid-cols-3 gap-2">
                <div className="flex items-center gap-2">
                  <Users className="h-5 w-5 shrink-0 text-violet-400" />
                  <div>
                    <p className="font-display text-base font-bold leading-tight text-white tabular-nums">
                      4
                    </p>
                    <p className="text-[9.5px] text-slate-300">Faol Agentlar</p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-400" />
                  <div>
                    <p className="font-display text-base font-bold leading-tight text-white tabular-nums">
                      {snapshot?.messagesTotal ?? 0}
                    </p>
                    <p className="text-[9.5px] text-slate-300">Xabarlar</p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <Clock className="h-5 w-5 shrink-0 text-sky-400" />
                  <div>
                    <p className="font-display text-sm font-bold leading-tight text-white tabular-nums">
                      {snapshot?.uptimeSeconds
                        ? formatUptime(snapshot.uptimeSeconds).split(' ')[0]
                        : '—'}
                    </p>
                    <p className="text-[9.5px] text-slate-300">Umumiy Vaqt</p>
                  </div>
                </div>
              </div>
            </div>

            {/* Center Concentric Glowing Primary Orb CTA */}
            <div className="flex flex-col items-center justify-end md:col-span-4">
              <div className="agu-orb-ring">
                <button
                  type="button"
                  onClick={() => handleSelectAgent('commander')}
                  className="agu-cta-orb flex h-14 w-14 items-center justify-center rounded-full text-white"
                  aria-label="Yangi vazifa berish"
                >
                  <MessageSquare className="h-6 w-6" />
                </button>
              </div>
              <span className="mt-1.5 text-[12px] font-semibold text-white drop-shadow">
                Yangi Vazifa Berish
              </span>
            </div>

            {/* Agentlar Holati + Gemini Pool */}
            <div className="grid grid-cols-12 gap-2.5 md:col-span-4">
              <div className="agu-holo-panel-subtle col-span-6 rounded-2xl p-3">
                <p className="text-[11px] font-semibold text-slate-200">
                  Agentlar Holati
                </p>
                <div className="mt-2 grid grid-cols-3 gap-1 text-[10px]">
                  <div>
                    <span className="inline-flex items-center gap-1 text-slate-300">
                      <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                      Onlayn
                    </span>
                    <p className="mt-0.5 font-display text-sm font-bold text-emerald-300 tabular-nums">
                      {onlineCount}
                    </p>
                  </div>
                  <div>
                    <span className="inline-flex items-center gap-1 text-slate-300">
                      <span className="h-1.5 w-1.5 rounded-full bg-amber-400" />
                      Band
                    </span>
                    <p className="mt-0.5 font-display text-sm font-bold text-amber-300 tabular-nums">
                      {busyCount}
                    </p>
                  </div>
                  <div>
                    <span className="inline-flex items-center gap-1 text-slate-300">
                      <span className="h-1.5 w-1.5 rounded-full bg-violet-400" />
                      Oflayn
                    </span>
                    <p className="mt-0.5 font-display text-sm font-bold text-violet-300 tabular-nums">
                      {offlineCount}
                    </p>
                  </div>
                </div>
              </div>

              <div className="agu-holo-panel-subtle col-span-6 flex items-center gap-2.5 rounded-2xl p-2.5">
                <img
                  src={HUB_UNIVERSE_BACKDROP}
                  alt=""
                  className="hidden h-12 w-12 shrink-0 rounded-lg border border-sky-300/30 object-cover sm:block"
                />
                <div className="flex min-w-0 flex-1 flex-col justify-between">
                  <p className="truncate text-[11px] font-semibold text-slate-200">
                    Gemini kalitlar
                  </p>
                  <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-sky-400 to-violet-500 transition-all duration-500"
                      style={{ width: `${keyHealthPct}%` }}
                    />
                  </div>
                  <div className="mt-1.5 flex items-center justify-between text-[10px]">
                    <span className="font-mono text-slate-200 tabular-nums">
                      {activeKeysCount}/{totalEnabledKeys}
                    </span>
                    <NavLink
                      to="/sozlamalar/omniroute"
                      className="font-medium text-sky-300 hover:text-white"
                    >
                      Batafsil
                    </NavLink>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      ) : (
        /* ================= SELECTED AGENT 1-ON-1 HOLOGRAM WORKSPACE ================= */
        <div
          className={`agu-perspective-stage relative z-10 flex flex-1 items-stretch gap-4 overflow-hidden px-3 pb-4 pt-3 sm:px-5 lg:px-6 lg:py-4 ${
            activeAgent.subjectSide === 'right'
              ? 'lg:flex-row-reverse'
              : 'lg:flex-row'
          }`}
        >
          {/* Open viewport window keeping the 3D agent face & workstation 100% clear */}
          <div className="no-print hidden flex-1 flex-col justify-between lg:flex">
            <div className="flex items-start justify-between">
              <button
                type="button"
                onClick={handleReturnHub}
                className="agu-holo-panel-subtle inline-flex items-center gap-2 rounded-xl px-3 py-2 text-[12px] font-medium text-slate-200 transition-colors hover:border-cyan-400/50 hover:text-white"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>Markazga qaytish</span>
              </button>
            </div>

            {/* Bottom floating Jamoa faoliyati status card (matches image_8048f86f) */}
            <div className="flex items-end justify-between">
              <div className="agu-holo-panel-subtle inline-flex items-center gap-3 rounded-2xl px-4 py-2.5">
                <div className="flex h-8 items-center gap-[3px]" aria-hidden="true">
                  {[40, 82, 56, 100, 66, 38].map((h, i) => (
                    <span
                      key={i}
                      className="agu-wave-bar w-[3px] rounded-full"
                      style={{
                        height: `${h}%`,
                        background:
                          i % 2 === 0 ? activeAgent.accentHex : activeAgent.secondaryHex,
                        animationDelay: `${i * 0.14}s`,
                      }}
                    />
                  ))}
                </div>
                <div>
                  <p className="text-[12px] font-semibold text-white">
                    Jamoa faoliyati
                  </p>
                  <p className="flex items-center gap-1.5 text-[11px] text-emerald-300">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                    <span>
                      {collaborators.length > 0
                        ? `${collaborators.length + 1} agent hamkorlikda`
                        : `${onlineCount + busyCount} agent hozirda ishlamoqda...`}
                    </span>
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* Right/Left Side Translucent Hologram Chat Panel */}
          {!panelHidden ? (
            <div className="flex h-full min-h-[460px] w-full flex-col lg:w-auto lg:shrink-0">
              <div className="mb-2 flex items-center justify-between lg:hidden">
                <button
                  type="button"
                  onClick={handleReturnHub}
                  className="agu-holo-panel-subtle inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[12px] text-slate-200"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  <span>Markaz</span>
                </button>
                <span className="text-[11.5px] text-slate-300">
                  {activeAgent.workspaceName}
                </span>
              </div>
              <HologramChatPanel
                agent={activeAgent}
                agentState={activeStageState}
                messages={threads[activeAgent.id]}
                loadingMessages={loadingMessages}
                draft={drafts[activeAgent.id]}
                sending={sendingByAgent[activeAgent.id]}
                streamingMsgId={streamingMsgId}
                streamingText={streamingText}
                userPhotoUrl={user?.photoUrl}
                activeKeysCount={activeKeysCount}
                cooldownKeysCount={cooldownKeysCount}
                loadingContext={loadingContext}
                collaborators={collaborators.filter((c) => c !== activeAgent.id)}
                panelSize={panelSize}
                fullScreen={fullScreen}
                speakingId={speakingId}
                speakingLoadingId={speakingLoadingId}
                ttsSnapshot={ttsSnapshot}
                localAttachments={localAttachments}
                onDraftChange={(val) =>
                  setDrafts((prev) => ({ ...prev, [activeAgent.id]: val }))
                }
                onSend={(text, atts) => {
                  void sendToAgent(activeAgent.id, text, atts, false);
                }}
                onRegenerate={(promptText) => {
                  void sendToAgent(activeAgent.id, promptText, [], true);
                }}
                onClearThread={handleClearActiveThread}
                onInviteCollaborator={handleInviteCollaborator}
                onSwitchAgent={handleSelectAgent}
                onListeningChange={(isListening) =>
                  setListeningAgent(isListening ? activeAgent.id : null)
                }
                onToggleSpeech={handleToggleSpeech}
                onToggleSize={() =>
                  setPanelSize((s) => (s === 'normal' ? 'wide' : 'normal'))
                }
                onToggleFullScreen={() => setFullScreen((v) => !v)}
                onHidePanel={() => setPanelHidden(true)}
                onOpenVoiceLab={() => setVoiceLabOpen(true)}
                onNotify={onNotify}
              />
            </div>
          ) : (
            <div className="no-print flex items-end justify-end self-end">
              <button
                type="button"
                onClick={() => setPanelHidden(false)}
                className="agu-send-btn inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-[13px] font-semibold text-white shadow-xl"
              >
                <PanelRightOpen className="h-4 w-4" />
                <span>Chat panelni ochish</span>
              </button>
            </div>
          )}
        </div>
      )}

      <UzbekVoiceLabModal
        open={voiceLabOpen}
        activeAgentId={selectedAgentId || 'commander'}
        preferredVoice={preferredVoice}
        onPreferredVoiceChange={(next) => {
          setPreferredVoice(next);
          try {
            window.localStorage.setItem('agu_preferred_tts_voice', next);
          } catch {
            // ignore storage errors
          }
          onNotify(
            'success',
            next === 'auto'
              ? 'Har bir agent o‘z ovozidan foydalanadi.'
              : `${next} ovozi barcha agentlar uchun standart qilib belgilandi.`
          );
        }}
        onClose={() => setVoiceLabOpen(false)}
        onNotify={onNotify}
      />
    </div>
  );
}
