import React, { useEffect, useState } from 'react';
import { NavLink, useParams, Navigate } from 'react-router-dom';
import {
  ShieldCheck,
  Save,
  Loader2,
  CheckCircle2,
  AlertCircle,
  Cpu,
  KeyRound,
  Plus,
  Trash2,
  RotateCcw,
  Zap,
  Play,
  Square,
  Unplug,
  Eye,
  EyeOff,
  ChevronDown,
  ChevronUp,
  Send,
  FileText,
} from 'lucide-react';
import type {
  AISettings,
  AiProviderMode,
  GeminiKeyItem,
  PublicServerConfig,
} from '../types';
import { GEMINI_MODEL_PRESETS, MODEL_PRESETS, PROMPT_TEMPLATES } from '../data/defaults';
import {
  addGeminiKeys,
  deleteGeminiKey,
  fetchGeminiKeys,
  isLocalBrowserOrigin,
  saveServerConfig,
  telegramConnectSession,
  telegramControl,
  telegramSendCode,
  telegramVerifyCode,
  telegramVerifyPassword,
  testAiFailover,
  testGeminiKey,
  updateGeminiKey,
  validateOmniRouteUrlClient,
} from '../services/api';
import { useAuth } from '../context/AuthContext';
import { SectionHeader, TelegramLogo, ToggleSwitch } from '../components/ui/Controls';

type SettingsTab = 'omniroute' | 'prompt' | 'telegram';

export function SettingsView({
  ai,
  serverConfig,
  onSaveAi,
  onConfigUpdated,
  onNotify,
}: {
  ai: AISettings;
  serverConfig: PublicServerConfig;
  onSaveAi: (next: AISettings) => Promise<void> | void;
  onConfigUpdated: (next: PublicServerConfig) => void;
  onNotify: (tone: 'success' | 'error' | 'info', message: string) => void;
}) {
  const { localBackendAllowed } = useAuth();
  const allowLocalBackend = localBackendAllowed || isLocalBrowserOrigin();
  const params = useParams<{ section?: string }>();
  const currentTab: SettingsTab =
    params.section === 'telegram'
      ? 'telegram'
      : params.section === 'prompt' || params.section === 'parametrlar'
      ? 'prompt'
      : 'omniroute';

  // AI & Provider settings
  const [aiProviderMode, setAiProviderMode] = useState<AiProviderMode>(
    serverConfig.aiProviderMode || 'auto'
  );
  const [omniRouteUrl, setOmniRouteUrl] = useState(serverConfig.omniRouteUrl);
  const [omniRouteModel, setOmniRouteModel] = useState(
    serverConfig.omniRouteModel
  );
  const [omniRouteApiKey, setOmniRouteApiKey] = useState('');
  const [showOmniKey, setShowOmniKey] = useState(false);
  const [geminiModel, setGeminiModel] = useState(
    serverConfig.geminiModel || 'gemini-helium'
  );

  // Gemini Key Pool state
  const [geminiKeys, setGeminiKeys] = useState<GeminiKeyItem[]>([]);
  const [loadingKeys, setLoadingKeys] = useState(false);
  const [newKeyLabel, setNewKeyLabel] = useState('');
  const [newKeyValue, setNewKeyValue] = useState('');
  const [bulkKeysOpen, setBulkKeysOpen] = useState(false);
  const [bulkKeysText, setBulkKeysText] = useState('');
  const [addingKeys, setAddingKeys] = useState(false);
  const [testingKeyId, setTestingKeyId] = useState<number | null>(null);

  // Live Failover Test
  const [testPrompt, setTestPrompt] = useState('Salom! Qaysi model javob beryapti?');
  const [testingFailover, setTestingFailover] = useState(false);
  const [failoverResult, setFailoverResult] = useState<{
    ok: boolean;
    reply?: string;
    provider?: string;
    model?: string;
    keyLabel?: string;
    latencyMs?: number;
    message?: string;
    skippedAttempts?: Array<{ provider: string; label: string; reason: string }>;
  } | null>(null);

  // Telegram MTProto credentials & live login
  const [tgApiId, setTgApiId] = useState('');
  const [tgApiHash, setTgApiHash] = useState('');
  const [showTgHash, setShowTgHash] = useState(false);
  const [tgPhone, setTgPhone] = useState('+998');
  const [tgStep, setTgStep] = useState<'phone' | 'code' | 'password'>('phone');
  const [tgSessionId, setTgSessionId] = useState('');
  const [tgCode, setTgCode] = useState('');
  const [tgPassword, setTgPassword] = useState('');
  const [showTgPwd, setShowTgPwd] = useState(false);
  const [tgBusy, setTgBusy] = useState(false);
  const [directSessionOpen, setDirectSessionOpen] = useState(false);
  const [directSessionText, setDirectSessionText] = useState('');

  // AI Prompt & active parameters (saved in dashboard_configs.ai_json)
  const [aiDraft, setAiDraft] = useState<AISettings>(ai);

  // General
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    setAiDraft(ai);
  }, [
    ai.systemPrompt,
    ai.maxTokens,
    ai.contextWindow,
    ai.typingSimulation,
    ai.omniRouteUrl,
    ai.modelName,
    ai.temperature,
  ]);

  useEffect(() => {
    setAiProviderMode(serverConfig.aiProviderMode || 'auto');
    setOmniRouteUrl(serverConfig.omniRouteUrl);
    setOmniRouteModel(serverConfig.omniRouteModel);
    setGeminiModel(serverConfig.geminiModel || 'gemini-helium');
  }, [
    serverConfig.aiProviderMode,
    serverConfig.omniRouteUrl,
    serverConfig.omniRouteModel,
    serverConfig.geminiModel,
  ]);

  useEffect(() => {
    let active = true;
    setLoadingKeys(true);
    fetchGeminiKeys().then((list) => {
      if (!active) return;
      setGeminiKeys(list);
      setLoadingKeys(false);
    });
    return () => {
      active = false;
    };
  }, []);

  if (
    params.section &&
    params.section !== 'omniroute' &&
    params.section !== 'prompt' &&
    params.section !== 'parametrlar' &&
    params.section !== 'telegram'
  ) {
    return <Navigate to="/sozlamalar/omniroute" replace />;
  }

  const omniValidationErr = validateOmniRouteUrlClient(
    omniRouteUrl,
    allowLocalBackend
  );

  const handleSaveSettings = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setNotice(null);

    if (aiProviderMode !== 'gemini_pool' && omniRouteUrl.trim() && omniValidationErr) {
      setNotice({ ok: false, text: `OmniRoute URL: ${omniValidationErr}` });
      return;
    }

    setSaving(true);
    const saved = await saveServerConfig({
      aiProviderMode,
      omniRouteUrl: omniRouteUrl.trim(),
      omniRouteModel: omniRouteModel.trim(),
      omniRouteApiKey: omniRouteApiKey.trim() || undefined,
      geminiModel: geminiModel.trim() || 'gemini-helium',
      telegramApiId: tgApiId.trim() || undefined,
      telegramApiHash: tgApiHash.trim() || undefined,
    });

    if (!saved.ok) {
      setSaving(false);
      const msg = saved.message || 'Sozlamalarni saqlab bo‘lmadi.';
      setNotice({ ok: false, text: msg });
      onNotify('error', msg);
      return;
    }

    await onSaveAi({
      ...aiDraft,
      omniRouteUrl: omniRouteUrl.trim(),
      modelName: omniRouteModel.trim().replace(/^omniroute\//i, '') || 'smart-coder',
      apiKey: '',
    });
    setSaving(false);

    if (saved.config) onConfigUpdated(saved.config);
    setOmniRouteApiKey('');
    setTgApiId('');
    setTgApiHash('');
    setNotice({ ok: true, text: 'Barcha sozlamalar saqlandi.' });
  };

  const handleAddSingleGeminiKey = async () => {
    if (!newKeyValue.trim()) return;
    setAddingKeys(true);
    setNotice(null);
    const res = await addGeminiKeys({
      label: newKeyLabel.trim() || undefined,
      apiKey: newKeyValue.trim(),
    });
    setAddingKeys(false);
    if (!res.ok) {
      onNotify('error', res.message || 'Kalit qo‘shilmadi.');
      return;
    }
    setNewKeyLabel('');
    setNewKeyValue('');
    if (res.keys) setGeminiKeys(res.keys);
    if (res.config) onConfigUpdated(res.config);
    onNotify('success', 'Gemini kaliti qo‘shildi.');
  };

  const handleAddBulkGeminiKeys = async () => {
    if (!bulkKeysText.trim()) return;
    setAddingKeys(true);
    const res = await addGeminiKeys({ bulkKeys: bulkKeysText });
    setAddingKeys(false);
    if (!res.ok) {
      onNotify('error', res.message || 'Kalitlarni qo‘shib bo‘lmadi.');
      return;
    }
    setBulkKeysText('');
    setBulkKeysOpen(false);
    if (res.keys) setGeminiKeys(res.keys);
    if (res.config) onConfigUpdated(res.config);
    onNotify('success', `${res.added ?? 0} ta Gemini kaliti qo‘shildi.`);
  };

  const handleTestKey = async (id: number) => {
    setTestingKeyId(id);
    const res = await testGeminiKey(id);
    setTestingKeyId(null);
    if (res.keys) setGeminiKeys(res.keys);
    if (res.config) onConfigUpdated(res.config);
    onNotify(res.ok ? 'success' : 'error', res.message || 'Sinov yakunlandi.');
  };

  const handleToggleKey = async (item: GeminiKeyItem) => {
    const res = await updateGeminiKey(item.id, { enabled: !item.enabled });
    if (res.keys) setGeminiKeys(res.keys);
    if (res.config) onConfigUpdated(res.config);
  };

  const handleResetKey = async (id: number) => {
    const res = await updateGeminiKey(id, { resetStatus: true });
    if (res.keys) setGeminiKeys(res.keys);
    if (res.config) onConfigUpdated(res.config);
    onNotify('info', 'Kalit holati faolga qaytarildi.');
  };

  const handleDeleteKey = async (id: number) => {
    const res = await deleteGeminiKey(id);
    if (res.keys) setGeminiKeys(res.keys);
    if (res.config) onConfigUpdated(res.config);
    onNotify('info', 'Kalit o‘chirildi.');
  };

  const handleRunFailoverTest = async () => {
    setTestingFailover(true);
    setFailoverResult(null);
    const res = await testAiFailover({
      prompt: testPrompt,
      omniRouteUrl: omniRouteUrl.trim() || undefined,
      modelName: omniRouteModel.trim() || undefined,
      apiKey: omniRouteApiKey.trim() || undefined,
    });
    setTestingFailover(false);
    if (omniRouteApiKey.trim()) setOmniRouteApiKey('');
    if (res.data?.keys) setGeminiKeys(res.data.keys);
    else if (res.keys) setGeminiKeys(res.keys);
    if (res.data?.config) onConfigUpdated(res.data.config);
    else if (res.config) onConfigUpdated(res.config);

    if (res.ok && res.data) {
      setFailoverResult({
        ok: true,
        reply: res.data.reply,
        provider: res.data.provider,
        model: res.data.model,
        keyLabel: res.data.keyLabel,
        latencyMs: res.data.latencyMs,
        skippedAttempts: res.data.skippedAttempts,
      });
    } else {
      setFailoverResult({
        ok: false,
        message: res.message || 'AI sinovida xatolik yuz berdi.',
        skippedAttempts: res.skippedAttempts,
      });
    }
  };

  // --- Telegram live handlers ---
  const handleTgSendCode = async () => {
    setTgBusy(true);
    setNotice(null);
    const res = await telegramSendCode({
      phone: tgPhone.trim(),
      apiId: tgApiId.trim() || undefined,
      apiHash: tgApiHash.trim() || undefined,
    });
    setTgBusy(false);
    if (res.config) onConfigUpdated(res.config);
    if (!res.ok || !res.authSessionId) {
      setNotice({ ok: false, text: res.message || 'Kod yuborib bo‘lmadi.' });
      return;
    }
    setTgSessionId(res.authSessionId);
    setTgStep('code');
    setTgApiId('');
    setTgApiHash('');
    setNotice({
      ok: true,
      text: `Tasdiqlash kodi Telegram ilovangizga (${res.phoneMasked || tgPhone}) yuborildi.`,
    });
  };

  const handleTgVerifyCode = async () => {
    setTgBusy(true);
    setNotice(null);
    const res = await telegramVerifyCode({
      authSessionId: tgSessionId,
      code: tgCode.trim(),
    });
    setTgBusy(false);
    if (res.config) onConfigUpdated(res.config);
    if (!res.ok) {
      setNotice({ ok: false, text: res.message || 'Kod noto‘g‘ri.' });
      return;
    }
    if (res.needs2fa) {
      setTgStep('password');
      setNotice({
        ok: true,
        text: 'Hisobingizda 2 bosqichli parol (2FA) yoqilgan. Parolni kiriting.',
      });
      return;
    }
    setTgStep('phone');
    setTgCode('');
    setNotice({
      ok: true,
      text: `Telegram muvaffaqiyatli ulandi: ${res.account?.fullName || ''}`,
    });
    onNotify('success', 'Telegram hisob ulandi va agent ishga tushdi!');
  };

  const handleTgVerifyPassword = async () => {
    setTgBusy(true);
    setNotice(null);
    const res = await telegramVerifyPassword({
      authSessionId: tgSessionId,
      password: tgPassword,
    });
    setTgBusy(false);
    if (res.config) onConfigUpdated(res.config);
    if (!res.ok) {
      setNotice({ ok: false, text: res.message || '2FA parol noto‘g‘ri.' });
      return;
    }
    setTgStep('phone');
    setTgPassword('');
    setTgCode('');
    setNotice({
      ok: true,
      text: `Telegram muvaffaqiyatli ulandi: ${res.account?.fullName || ''}`,
    });
    onNotify('success', 'Telegram hisob ulandi va agent ishga tushdi!');
  };

  const handleTgConnectSession = async () => {
    setTgBusy(true);
    setNotice(null);
    const res = await telegramConnectSession({
      sessionString: directSessionText.trim(),
      apiId: tgApiId.trim() || undefined,
      apiHash: tgApiHash.trim() || undefined,
    });
    setTgBusy(false);
    if (res.config) onConfigUpdated(res.config);
    if (!res.ok) {
      setNotice({ ok: false, text: res.message || 'StringSession ulanmadi.' });
      return;
    }
    setDirectSessionText('');
    setDirectSessionOpen(false);
    setTgApiId('');
    setTgApiHash('');
    setNotice({
      ok: true,
      text: `Telegram ulandi: ${res.account?.fullName || ''}`,
    });
    onNotify('success', 'Telegram sessiyasi ulandi!');
  };

  const handleTgControl = async (action: 'start' | 'stop' | 'disconnect') => {
    setTgBusy(true);
    setNotice(null);
    const res = await telegramControl(action);
    setTgBusy(false);
    if (res.config) onConfigUpdated(res.config);
    if (!res.ok) {
      setNotice({ ok: false, text: res.message || 'Amal bajarilmadi.' });
      return;
    }
    const msg =
      action === 'start'
        ? 'Telegram agent ishga tushirildi.'
        : action === 'stop'
        ? 'Telegram agent to‘xtatildi.'
        : 'Telegram hisob uzildi.';
    setNotice({ ok: true, text: msg });
    onNotify('info', msg);
  };

  const statusBadge = (item: GeminiKeyItem) => {
    if (!item.enabled) {
      return { text: 'O‘chirilgan', cls: 'bg-slate-800 text-slate-400' };
    }
    if (item.status === 'invalid') {
      return { text: 'Noto‘g‘ri', cls: 'bg-rose-500/15 text-rose-300 ring-1 ring-rose-400/25' };
    }
    if (item.status === 'cooldown') {
      return { text: 'Limit / Kutishda', cls: 'bg-amber-500/15 text-amber-300 ring-1 ring-amber-400/25' };
    }
    return { text: 'Faol', cls: 'bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-400/25' };
  };

  return (
    <form onSubmit={handleSaveSettings} className="view-enter space-y-6">
      <SectionHeader
        title="Sozlamalar"
        description="Telegram akkauntingiz, OmniRoute va cheksiz Gemini API kalitlar rotatsiyasini shu yerdan boshqaring."
        actions={
          <button
            type="submit"
            disabled={saving}
            className="btn-neon inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-60 whitespace-nowrap"
          >
            {saving ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Save className="h-4 w-4" />
            )}
            <span>Saqlash</span>
          </button>
        }
      />

      <div className="inline-flex flex-wrap gap-1 rounded-xl bg-slate-950/75 p-1 ring-1 ring-slate-800/80">
        {[
          { to: '/sozlamalar/omniroute', id: 'omniroute', label: 'AI va Kalitlar', icon: Cpu },
          { to: '/sozlamalar/prompt', id: 'prompt', label: 'Prompt va parametrlar', icon: FileText },
          { to: '/sozlamalar/telegram', id: 'telegram', label: 'Telegram ulanishi', icon: TelegramLogo },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = currentTab === tab.id;
          return (
            <NavLink
              key={tab.id}
              to={tab.to}
              onClick={() => setNotice(null)}
              className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition-colors whitespace-nowrap ${
                active
                  ? 'bg-gradient-to-r from-cyan-500/20 to-purple-500/18 text-cyan-200 ring-1 ring-cyan-400/35'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Icon className="h-4 w-4" />
              <span>{tab.label}</span>
            </NavLink>
          );
        })}
      </div>

      {notice ? (
        <div
          className={`glass-panel flex items-start gap-3 rounded-xl px-4 py-3 text-sm ${
            notice.ok ? 'text-cyan-200' : 'text-rose-200'
          }`}
        >
          {notice.ok ? (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-cyan-300" />
          ) : (
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-300" />
          )}
          <span>{notice.text}</span>
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        <div className="space-y-6 xl:col-span-8">
          {/* === TAB 1: AI, OMNIROUTE & GEMINI KEY ROTATION POOL === */}
          {currentTab === 'omniroute' ? (
            <>
              {/* Provider Mode Selector */}
              <div className="glass-panel rounded-2xl p-6 space-y-4">
                <div>
                  <h2 className="font-display text-lg font-semibold text-slate-50">
                    AI provayder rejimi
                  </h2>
                  <p className="mt-1 text-xs text-slate-400">
                    OmniRoute ishlamay qolsa yoki limiti tugasa avtomatik Gemini kalitlar pooliga o‘tishni tanlang.
                  </p>
                </div>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                  {[
                    {
                      id: 'auto' as AiProviderMode,
                      title: 'Avto (Zaxirali)',
                      desc: 'OmniRoute → Gemini pool',
                    },
                    {
                      id: 'gemini_pool' as AiProviderMode,
                      title: 'Gemini Pool',
                      desc: 'Faqat kalitlar rotatsiyasi',
                    },
                    {
                      id: 'omniroute' as AiProviderMode,
                      title: 'Faqat OmniRoute',
                      desc: 'OpenAI-mos endpoint',
                    },
                  ].map((opt) => {
                    const active = aiProviderMode === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setAiProviderMode(opt.id)}
                        className={`rounded-xl p-3.5 text-left transition-all ${
                          active
                            ? 'bg-gradient-to-br from-cyan-500/20 to-purple-500/18 text-slate-50 ring-1 ring-cyan-400/45'
                            : 'bg-slate-950/60 text-slate-400 ring-1 ring-slate-800/80 hover:text-slate-200'
                        }`}
                      >
                        <p className="text-sm font-semibold">{opt.title}</p>
                        <p className="mt-0.5 text-[11px] text-slate-400">{opt.desc}</p>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* OmniRoute Config (shown only when OmniRoute is active) */}
              {aiProviderMode !== 'gemini_pool' ? (
              <div className="glass-panel rounded-2xl p-6 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h2 className="font-display text-lg font-semibold text-slate-50">
                      OmniRoute sozlamalari
                    </h2>
                    <p className="mt-0.5 text-xs text-slate-400">
                      Ixtiyoriy — agar OmniRoute ishlatsangiz URL, model va API kalitni kiriting.
                    </p>
                  </div>
                  {serverConfig.omniRouteApiKeyConfigured ? (
                    <span className="font-mono text-xs text-emerald-300">
                      {serverConfig.omniRouteApiKeyMask || 'Saqlangan'}
                    </span>
                  ) : null}
                </div>

                <label className="block">
                  <span className="mb-1.5 block text-sm font-medium text-slate-200">
                    OmniRoute URL
                  </span>
                  <input
                    type="url"
                    value={omniRouteUrl}
                    onChange={(e) => setOmniRouteUrl(e.target.value)}
                    placeholder="http://localhost:20128/v1"
                    className="glass-input w-full rounded-xl px-3.5 py-2.5 font-mono text-sm text-slate-100 placeholder:text-slate-500"
                  />
                  <p className="mt-1.5 text-[11px] text-slate-500">
                    OpenAI-mos <span className="font-mono text-slate-400">baseURL</span> (masalan: <span className="font-mono text-slate-400">http://localhost:20128/v1</span>). Avtomatik <span className="font-mono text-slate-400">/chat/completions</span> qo‘shiladi. Bulutli previewda mahalliy server uchun HTTPS tunnel (ngrok / Cloudflare Tunnel) kerak.
                  </p>
                  {omniRouteUrl.trim() && omniValidationErr ? (
                    <p className="mt-1.5 text-xs text-rose-300">{omniValidationErr}</p>
                  ) : null}
                </label>

                <label className="block">
                  <span className="mb-1.5 block text-sm font-medium text-slate-200">
                    OmniRoute API key
                  </span>
                  <div className="relative">
                    <input
                      type={showOmniKey ? 'text' : 'password'}
                      value={omniRouteApiKey}
                      onChange={(e) => setOmniRouteApiKey(e.target.value)}
                      placeholder={
                        serverConfig.omniRouteApiKeyConfigured
                          ? '•••••••• (yangilash uchun kiriting)'
                          : 'sk-...'
                      }
                      autoComplete="off"
                      className="glass-input w-full rounded-xl py-2.5 pr-11 pl-3.5 font-mono text-sm text-slate-100 placeholder:text-slate-500"
                    />
                    <button
                      type="button"
                      onClick={() => setShowOmniKey((v) => !v)}
                      aria-label="Ko‘rsatish"
                      className="absolute top-1/2 right-2 -translate-y-1/2 rounded-lg p-1.5 text-slate-400 hover:text-slate-100"
                    >
                      {showOmniKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </label>

                <div>
                  <label
                    htmlFor="settings-omni-model"
                    className="mb-1.5 block text-sm font-medium text-slate-200"
                  >
                    OmniRoute model
                  </label>
                  <input
                    id="settings-omni-model"
                    type="text"
                    value={omniRouteModel}
                    onChange={(e) => setOmniRouteModel(e.target.value)}
                    placeholder="smart-coder"
                    className="glass-input w-full rounded-xl px-3.5 py-2.5 font-mono text-sm text-slate-100 placeholder:text-slate-500"
                  />
                  <p className="mt-1.5 text-[11px] text-slate-500">
                    OpenCode formati (<span className="font-mono text-slate-400">omniroute/smart-coder</span>) ham qabul qilinadi — avtomatik <span className="font-mono text-slate-400">smart-coder</span> sifatida yuboriladi.
                  </p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {MODEL_PRESETS.map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setOmniRouteModel(preset)}
                        className={`rounded-lg px-2.5 py-1 font-mono text-[11px] transition-colors ${
                          omniRouteModel === preset
                            ? 'bg-cyan-500/20 text-cyan-200 ring-1 ring-cyan-400/40'
                            : 'bg-slate-900/75 text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {preset}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
              ) : null}

              {/* Multi-Key Gemini Rotation Pool (shown only when Gemini pool is active) */}
              {aiProviderMode !== 'omniroute' ? (
              <div className="glass-panel rounded-2xl p-6 space-y-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 className="flex items-center gap-2 font-display text-lg font-semibold text-slate-50">
                      <KeyRound className="h-5 w-5 text-cyan-300" />
                      <span>Gemini API kalitlar (Avto-rotatsiya)</span>
                    </h2>
                    <p className="mt-1 text-xs text-slate-400">
                      Istalgancha kalit qo‘shing (5, 6, 10+). Qaysi birining limiti tugasa (429), avtomatik keyingisiga o‘tadi.
                    </p>
                  </div>
                  <span className="rounded-lg bg-cyan-500/12 px-2.5 py-1 font-mono text-xs text-cyan-200 ring-1 ring-cyan-400/25 tabular-nums">
                    {geminiKeys.filter((k) => k.enabled && k.status === 'active').length}/{geminiKeys.length} faol
                  </span>
                </div>

                {/* Gemini Model Selector */}
                <div>
                  <label
                    htmlFor="settings-gemini-model"
                    className="mb-1.5 block text-sm font-medium text-slate-200"
                  >
                    Gemini model
                  </label>
                  <input
                    id="settings-gemini-model"
                    type="text"
                    value={geminiModel}
                    onChange={(e) => setGeminiModel(e.target.value)}
                    placeholder="gemini-helium"
                    className="glass-input w-full rounded-xl px-3.5 py-2.5 font-mono text-sm text-slate-100 placeholder:text-slate-500"
                  />
                  <div className="mt-2 flex flex-wrap gap-2">
                    {GEMINI_MODEL_PRESETS.map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setGeminiModel(preset)}
                        className={`rounded-lg px-2.5 py-1 font-mono text-[11px] transition-colors ${
                          geminiModel === preset
                            ? 'bg-purple-500/20 text-purple-200 ring-1 ring-purple-400/40'
                            : 'bg-slate-900/75 text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {preset}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Add Single Key */}
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-[160px_1fr_auto]">
                  <input
                    type="text"
                    value={newKeyLabel}
                    onChange={(e) => setNewKeyLabel(e.target.value)}
                    placeholder="Nomi (masalan: Kalit 1)"
                    className="glass-input rounded-xl px-3 py-2.5 text-sm text-slate-100 placeholder:text-slate-500"
                  />
                  <input
                    type="password"
                    value={newKeyValue}
                    onChange={(e) => setNewKeyValue(e.target.value)}
                    placeholder="AIzaSy... (Gemini API key)"
                    autoComplete="off"
                    className="glass-input rounded-xl px-3 py-2.5 font-mono text-sm text-slate-100 placeholder:text-slate-500"
                  />
                  <button
                    type="button"
                    disabled={addingKeys || !newKeyValue.trim()}
                    onClick={() => void handleAddSingleGeminiKey()}
                    className="btn-neon inline-flex items-center justify-center gap-1.5 rounded-xl px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50 whitespace-nowrap"
                  >
                    {addingKeys ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
                    <span>Qo‘shish</span>
                  </button>
                </div>

                {/* Bulk Paste Accordion */}
                <div className="rounded-xl bg-slate-950/60 ring-1 ring-slate-800/80">
                  <button
                    type="button"
                    onClick={() => setBulkKeysOpen((v) => !v)}
                    className="flex w-full items-center justify-between px-4 py-2.5 text-xs font-medium text-slate-300 hover:text-cyan-200"
                  >
                    <span>Bir nechta kalitni birdaniga joylash (har qatorga 1 ta)</span>
                    {bulkKeysOpen ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                  </button>
                  {bulkKeysOpen ? (
                    <div className="space-y-2.5 border-t border-slate-800/80 p-3.5">
                      <textarea
                        rows={5}
                        value={bulkKeysText}
                        onChange={(e) => setBulkKeysText(e.target.value)}
                        placeholder={'AIzaSy...\nAIzaSy...\nAIzaSy...'}
                        className="glass-input w-full rounded-xl px-3 py-2 font-mono text-xs text-slate-100 placeholder:text-slate-600"
                      />
                      <button
                        type="button"
                        disabled={addingKeys || !bulkKeysText.trim()}
                        onClick={() => void handleAddBulkGeminiKeys()}
                        className="inline-flex items-center gap-2 rounded-lg bg-cyan-500/20 px-4 py-2 text-xs font-semibold text-cyan-200 ring-1 ring-cyan-400/30 hover:bg-cyan-500/30 disabled:opacity-50"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>Barchasini qo‘shish</span>
                      </button>
                    </div>
                  ) : null}
                </div>

                {/* Saved Key List */}
                {loadingKeys ? (
                  <div className="flex items-center justify-center py-6">
                    <Loader2 className="h-5 w-5 animate-spin text-cyan-300" />
                  </div>
                ) : geminiKeys.length === 0 ? (
                  <p className="rounded-xl bg-slate-950/50 py-6 text-center text-xs text-slate-500 ring-1 ring-slate-800/60">
                    Hali Gemini API kalit qo‘shilmagan. Yuqorida 1 ta yoki bir nechta kalit kiriting.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-800/70 rounded-xl bg-slate-950/55 ring-1 ring-slate-800/80">
                    {geminiKeys.map((item) => {
                      const badge = statusBadge(item);
                      return (
                        <div
                          key={item.id}
                          className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-sm font-medium text-slate-100">
                                {item.label}
                              </span>
                              <span className="font-mono text-xs text-slate-400">
                                {item.keyMask}
                              </span>
                              <span className={`rounded-md px-2 py-0.5 text-[11px] font-medium ${badge.cls}`}>
                                {badge.text}
                              </span>
                            </div>
                            <div className="mt-1 flex flex-wrap items-center gap-3 text-[11px] text-slate-500 tabular-nums">
                              <span>Muvaffaqiyat: {item.successCount}</span>
                              <span>Xato: {item.errorCount}</span>
                              {item.lastError ? (
                                <span className="truncate text-amber-300/85 max-w-[260px]">
                                  {item.lastError}
                                </span>
                              ) : null}
                            </div>
                          </div>
                          <div className="flex shrink-0 items-center gap-1.5">
                            <button
                              type="button"
                              disabled={testingKeyId === item.id}
                              onClick={() => void handleTestKey(item.id)}
                              title="Kalitni sinash"
                              className="inline-flex items-center gap-1 rounded-lg bg-slate-800/80 px-2.5 py-1.5 text-xs text-slate-200 hover:bg-cyan-500/20 hover:text-cyan-200 disabled:opacity-50"
                            >
                              {testingKeyId === item.id ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <Zap className="h-3.5 w-3.5" />
                              )}
                              <span>Sinash</span>
                            </button>
                            {item.status !== 'active' ? (
                              <button
                                type="button"
                                onClick={() => void handleResetKey(item.id)}
                                title="Holatini tiklash"
                                className="rounded-lg bg-slate-800/80 p-1.5 text-slate-300 hover:text-emerald-300"
                              >
                                <RotateCcw className="h-3.5 w-3.5" />
                              </button>
                            ) : null}
                            <button
                              type="button"
                              onClick={() => void handleToggleKey(item)}
                              title={item.enabled ? 'Vaqtincha o‘chirish' : 'Yoqish'}
                              className="rounded-lg bg-slate-800/80 px-2 py-1.5 text-[11px] text-slate-300 hover:text-white"
                            >
                              {item.enabled ? 'O‘chir' : 'Yoq'}
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDeleteKey(item.id)}
                              title="O‘chirish"
                              className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-500/15 hover:text-rose-300"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
              ) : null}

              {/* Live AI & Failover Test (available in all modes) */}
              <div className="glass-panel rounded-2xl p-6 space-y-3">
                <h2 className="font-display text-base font-semibold text-slate-50">
                  Jonli AI sinovi
                </h2>
                <div className="flex flex-col gap-2 sm:flex-row">
                    <input
                      type="text"
                      value={testPrompt}
                      onChange={(e) => setTestPrompt(e.target.value)}
                      placeholder="Sinov xabarini yozing..."
                      className="glass-input flex-1 rounded-xl px-3.5 py-2.5 text-sm text-slate-100"
                    />
                    <button
                      type="button"
                      disabled={testingFailover}
                      onClick={() => void handleRunFailoverTest()}
                      className="inline-flex items-center justify-center gap-2 rounded-xl border border-cyan-400/35 bg-cyan-500/15 px-4 py-2.5 text-sm font-medium text-cyan-200 hover:bg-cyan-500/25 disabled:opacity-50 whitespace-nowrap"
                    >
                      {testingFailover ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Send className="h-4 w-4" />
                      )}
                      <span>Sinab ko‘rish</span>
                    </button>
                  </div>
                  {failoverResult ? (
                    <div
                      className={`rounded-xl p-3.5 text-xs space-y-1.5 ring-1 ${
                        failoverResult.ok
                          ? 'bg-emerald-500/10 text-emerald-100 ring-emerald-400/25'
                          : 'bg-rose-500/10 text-rose-200 ring-rose-400/25'
                      }`}
                    >
                      {failoverResult.ok ? (
                        <>
                          <p className="font-semibold">
                            Javob keldi: {failoverResult.provider === 'omniroute' ? 'OmniRoute' : failoverResult.keyLabel || 'Gemini'} · {failoverResult.model} ({failoverResult.latencyMs} ms)
                          </p>
                          <p className="text-slate-200">{failoverResult.reply}</p>
                        </>
                      ) : (
                        <p className="font-medium">{failoverResult.message}</p>
                      )}
                      {failoverResult.skippedAttempts && failoverResult.skippedAttempts.length > 0 ? (
                        <div className="pt-1 text-[11px] text-amber-200/90">
                          O‘tkazib yuborilgan urinishlar:{' '}
                          {failoverResult.skippedAttempts
                            .map((s) => `${s.label} (${s.reason})`)
                            .join(', ')}
                        </div>
                      ) : null}
                    </div>
                  ) : null}
              </div>
            </>
          ) : null}

          {/* === TAB 2: LIVE TELEGRAM ACCOUNT CONNECTION === */}
          {currentTab === 'telegram' ? (
            <div className="space-y-6">
              {/* Connected Account Banner */}
              {serverConfig.telegramConnected ? (
                <div className="glass-panel rounded-2xl p-6 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-4">
                    <div className="flex items-center gap-3.5">
                      <TelegramLogo className="h-11 w-11 rounded-full shadow-[0_0_24px_-6px_rgba(55,174,226,0.75)]" />
                      <div>
                        <p className="font-display text-lg font-semibold text-slate-50">
                          {serverConfig.telegramAccountName || 'Telegram ulangan'}
                        </p>
                        <p className="text-xs text-slate-400">
                          {serverConfig.telegramUsername || serverConfig.telegramPhoneMasked || 'Faol sessiya'} ·{' '}
                          <span className={serverConfig.telegramRuntimeOnline ? 'text-emerald-300' : 'text-amber-300'}>
                            {serverConfig.telegramRuntimeOnline ? 'Agent onlayn (tinglamoqda)' : 'To‘xtatilgan'}
                          </span>
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {serverConfig.telegramRuntimeOnline ? (
                        <button
                          type="button"
                          disabled={tgBusy}
                          onClick={() => void handleTgControl('stop')}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500/15 px-3.5 py-2 text-xs font-semibold text-amber-200 ring-1 ring-amber-400/30 hover:bg-amber-500/25"
                        >
                          <Square className="h-3.5 w-3.5" />
                          <span>To‘xtatish</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={tgBusy}
                          onClick={() => void handleTgControl('start')}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500/15 px-3.5 py-2 text-xs font-semibold text-emerald-200 ring-1 ring-emerald-400/30 hover:bg-emerald-500/25"
                        >
                          <Play className="h-3.5 w-3.5" />
                          <span>Ishga tushirish</span>
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={tgBusy}
                        onClick={() => void handleTgControl('disconnect')}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-rose-500/15 px-3.5 py-2 text-xs font-semibold text-rose-200 ring-1 ring-rose-400/30 hover:bg-rose-500/25"
                      >
                        <Unplug className="h-3.5 w-3.5" />
                        <span>Uzish</span>
                      </button>
                    </div>
                  </div>
                </div>
              ) : null}

              {/* API ID & API Hash */}
              <div className="glass-panel rounded-2xl p-6 space-y-5">
                <div className="flex items-center gap-3">
                  <TelegramLogo className="h-9 w-9 rounded-full" />
                  <div>
                    <h2 className="font-display text-lg font-semibold text-slate-50">
                      Telegram API ID va API Hash
                    </h2>
                    <p className="text-xs text-slate-400">
                      my.telegram.org saytidan olinadi va serverda shifrlangan holda saqlanadi.
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <label className="block">
                    <div className="mb-1.5 flex justify-between text-sm">
                      <span className="font-medium text-slate-200">API ID</span>
                      <span className={serverConfig.telegramApiIdConfigured ? 'text-xs text-emerald-300' : 'text-xs text-slate-500'}>
                        {serverConfig.telegramApiIdConfigured ? 'Saqlangan' : 'Kiritilmagan'}
                      </span>
                    </div>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={tgApiId}
                      onChange={(e) => setTgApiId(e.target.value.replace(/\D/g, ''))}
                      placeholder={serverConfig.telegramApiIdConfigured ? '••••••••' : '12345678'}
                      className="glass-input w-full rounded-xl px-3.5 py-2.5 font-mono text-sm text-slate-100 placeholder:text-slate-500"
                    />
                  </label>

                  <label className="block">
                    <div className="mb-1.5 flex justify-between text-sm">
                      <span className="font-medium text-slate-200">API Hash</span>
                      <span className={serverConfig.telegramApiHashConfigured ? 'text-xs text-emerald-300' : 'text-xs text-slate-500'}>
                        {serverConfig.telegramApiHashConfigured ? 'Saqlangan' : 'Kiritilmagan'}
                      </span>
                    </div>
                    <div className="relative">
                      <input
                        type={showTgHash ? 'text' : 'password'}
                        value={tgApiHash}
                        onChange={(e) => setTgApiHash(e.target.value)}
                        placeholder={serverConfig.telegramApiHashConfigured ? '••••••••' : 'abcdef012345...'}
                        autoComplete="off"
                        className="glass-input w-full rounded-xl py-2.5 pr-10 pl-3.5 font-mono text-sm text-slate-100 placeholder:text-slate-500"
                      />
                      <button
                        type="button"
                        onClick={() => setShowTgHash((v) => !v)}
                        aria-label="Ko‘rsatish"
                        className="absolute top-1/2 right-2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-100"
                      >
                        {showTgHash ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                  </label>
                </div>

                {/* Live Phone -> Code -> 2FA Login */}
                <div className="space-y-4 border-t border-slate-800/70 pt-5">
                  <h3 className="text-sm font-semibold text-slate-100">
                    Telefon raqam orqali ulash
                  </h3>

                  {tgStep === 'phone' ? (
                    <div className="flex flex-col gap-2.5 sm:flex-row">
                      <input
                        type="tel"
                        value={tgPhone}
                        onChange={(e) => setTgPhone(e.target.value)}
                        placeholder="+998901234567"
                        className="glass-input flex-1 rounded-xl px-3.5 py-2.5 font-mono text-sm text-slate-100 placeholder:text-slate-500"
                      />
                      <button
                        type="button"
                        disabled={tgBusy}
                        onClick={() => void handleTgSendCode()}
                        className="btn-neon inline-flex items-center justify-center gap-2 rounded-xl px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-50 whitespace-nowrap"
                      >
                        {tgBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <TelegramLogo variant="mono" className="h-4 w-4" />}
                        <span>Kod yuborish</span>
                      </button>
                    </div>
                  ) : null}

                  {tgStep === 'code' ? (
                    <div className="flex flex-col gap-2.5 sm:flex-row">
                      <input
                        type="text"
                        inputMode="numeric"
                        maxLength={6}
                        value={tgCode}
                        onChange={(e) => setTgCode(e.target.value.replace(/\D/g, ''))}
                        placeholder="Telegramga kelgan kod"
                        className="glass-input flex-1 rounded-xl px-3.5 py-2.5 font-mono text-sm tracking-[0.25em] text-slate-100 placeholder:tracking-normal placeholder:text-slate-500"
                      />
                      <button
                        type="button"
                        disabled={tgBusy || tgCode.length < 5}
                        onClick={() => void handleTgVerifyCode()}
                        className="btn-neon inline-flex items-center justify-center gap-2 rounded-xl px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-50 whitespace-nowrap"
                      >
                        {tgBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
                        <span>Tasdiqlash</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setTgStep('phone')}
                        className="rounded-xl border border-slate-700/80 px-3.5 py-2.5 text-xs text-slate-300 hover:text-white"
                      >
                        Orqaga
                      </button>
                    </div>
                  ) : null}

                  {tgStep === 'password' ? (
                    <div className="flex flex-col gap-2.5 sm:flex-row">
                      <div className="relative flex-1">
                        <input
                          type={showTgPwd ? 'text' : 'password'}
                          value={tgPassword}
                          onChange={(e) => setTgPassword(e.target.value)}
                          placeholder="2 bosqichli parol (Cloud Password)"
                          className="glass-input w-full rounded-xl py-2.5 pr-10 pl-3.5 text-sm text-slate-100 placeholder:text-slate-500"
                        />
                        <button
                          type="button"
                          onClick={() => setShowTgPwd((v) => !v)}
                          aria-label="Parolni ko‘rsatish"
                          className="absolute top-1/2 right-2.5 -translate-y-1/2 text-slate-400 hover:text-slate-100"
                        >
                          {showTgPwd ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                        </button>
                      </div>
                      <button
                        type="button"
                        disabled={tgBusy || !tgPassword}
                        onClick={() => void handleTgVerifyPassword()}
                        className="btn-neon inline-flex items-center justify-center gap-2 rounded-xl px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-50 whitespace-nowrap"
                      >
                        {tgBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShieldCheck className="h-4 w-4" />}
                        <span>Kirish</span>
                      </button>
                    </div>
                  ) : null}
                </div>

                {/* Optional Direct StringSession */}
                <div className="rounded-xl bg-slate-950/60 ring-1 ring-slate-800/80">
                  <button
                    type="button"
                    onClick={() => setDirectSessionOpen((v) => !v)}
                    className="flex w-full items-center justify-between px-4 py-2.5 text-xs font-medium text-slate-300 hover:text-cyan-200"
                  >
                    <span>Yoki tayyor StringSession orqali ulash</span>
                    {directSessionOpen ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                  </button>
                  {directSessionOpen ? (
                    <div className="space-y-2.5 border-t border-slate-800/80 p-3.5">
                      <textarea
                        rows={3}
                        value={directSessionText}
                        onChange={(e) => setDirectSessionText(e.target.value)}
                        placeholder="GramJS StringSession..."
                        className="glass-input w-full rounded-xl px-3 py-2 font-mono text-xs text-slate-100 placeholder:text-slate-600"
                      />
                      <button
                        type="button"
                        disabled={tgBusy || !directSessionText.trim()}
                        onClick={() => void handleTgConnectSession()}
                        className="inline-flex items-center gap-2 rounded-lg bg-cyan-500/20 px-4 py-2 text-xs font-semibold text-cyan-200 ring-1 ring-cyan-400/30 hover:bg-cyan-500/30 disabled:opacity-50"
                      >
                        {tgBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <TelegramLogo variant="mono" className="h-3.5 w-3.5" />}
                        <span>Sessiyani ulash</span>
                      </button>
                    </div>
                  ) : null}
                </div>
              </div>
            </div>
          ) : null}

          {/* === TAB 2: SYSTEM PROMPT & ACTIVE PARAMETERS === */}
          {currentTab === 'prompt' ? (
            <div className="space-y-6">
              <div className="glass-panel rounded-2xl p-6">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="font-display text-lg font-semibold text-slate-50">
                      System prompt
                    </h2>
                    <p className="text-xs text-slate-400">
                      Agentning uslubi, tili va javob berish qoidalari.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setAiDraft({
                        ...aiDraft,
                        systemPrompt: PROMPT_TEMPLATES[0].prompt,
                      })
                    }
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-400 transition-colors hover:text-cyan-300"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>Standartga qaytarish</span>
                  </button>
                </div>

                <div className="mb-3 flex flex-wrap gap-2">
                  {PROMPT_TEMPLATES.map((tpl) => (
                    <button
                      key={tpl.id}
                      type="button"
                      onClick={() => setAiDraft({ ...aiDraft, systemPrompt: tpl.prompt })}
                      className="rounded-lg bg-slate-900/75 px-3 py-1.5 text-xs font-medium text-slate-300 transition-colors hover:bg-purple-500/18 hover:text-purple-200"
                    >
                      {tpl.name}
                    </button>
                  ))}
                </div>

                <textarea
                  rows={8}
                  value={aiDraft.systemPrompt}
                  onChange={(e) =>
                    setAiDraft({ ...aiDraft, systemPrompt: e.target.value })
                  }
                  className="glass-input w-full resize-y rounded-xl px-4 py-3 text-sm leading-relaxed text-slate-100 placeholder:text-slate-500"
                />

                <div className="mt-2 flex items-center justify-between text-xs text-slate-500 tabular-nums">
                  <span>{aiDraft.systemPrompt.length} ta belgi</span>
                  <span>Taxminan ~{Math.max(1, Math.round(aiDraft.systemPrompt.length / 4))} token</span>
                </div>
              </div>

              <div className="glass-panel rounded-2xl p-6 space-y-6">
                <h2 className="font-display text-lg font-semibold text-slate-50">
                  Javob parametrlari
                </h2>

                <div>
                  <div className="mb-2 flex items-center justify-between text-sm">
                    <span className="text-slate-300">Kontekst xotirasi</span>
                    <span className="font-mono font-semibold text-cyan-300 tabular-nums">
                      {aiDraft.contextWindow} ta xabar
                    </span>
                  </div>
                  <input
                    type="range"
                    min={4}
                    max={40}
                    step={2}
                    value={aiDraft.contextWindow}
                    onChange={(e) =>
                      setAiDraft({ ...aiDraft, contextWindow: Number(e.target.value) })
                    }
                    className="neon-range"
                  />
                </div>

                {aiProviderMode !== 'gemini_pool' ? (
                  <div>
                    <div className="mb-2 flex items-center justify-between text-sm">
                      <span className="text-slate-300">Maksimal token (OmniRoute)</span>
                      <span className="font-mono font-semibold text-purple-300 tabular-nums">
                        {aiDraft.maxTokens}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={256}
                      max={4096}
                      step={128}
                      value={aiDraft.maxTokens}
                      onChange={(e) =>
                        setAiDraft({ ...aiDraft, maxTokens: Number(e.target.value) })
                      }
                      className="neon-range"
                    />
                  </div>
                ) : null}

                <div className="flex items-center justify-between gap-4 border-t border-slate-800/70 pt-5">
                  <div>
                    <p className="text-sm font-medium text-slate-200">
                      “Yozmoqda…” effekti
                    </p>
                    <p className="text-xs text-slate-500">
                      Javobdan oldin Telegram typing statusini ko‘rsatish
                    </p>
                  </div>
                  <ToggleSwitch
                    checked={aiDraft.typingSimulation}
                    onChange={(checked) =>
                      setAiDraft({ ...aiDraft, typingSimulation: checked })
                    }
                    label="Yozmoqda effekti"
                  />
                </div>
              </div>
            </div>
          ) : null}
        </div>

        {/* Right: Clean Security & Status Summary */}
        <div className="space-y-6 xl:col-span-4">
          <div className="glass-panel rounded-2xl p-6 space-y-3">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-cyan-300" />
              <h2 className="font-display text-base font-semibold text-slate-50">
                Ulanish holati
              </h2>
            </div>
            <p className="text-xs leading-relaxed text-slate-400">
              Kiritilgan barcha kalitlar va Telegram sessiyasi shifrlangan holda saqlanadi hamda brauzerga qaytarilmaydi.
            </p>
            <div className="divide-y divide-slate-800/70 text-xs">
              {[
                {
                  label: 'Telegram hisob',
                  ok: serverConfig.telegramConnected,
                  text: serverConfig.telegramConnected
                    ? serverConfig.telegramRuntimeOnline
                      ? 'Onlayn'
                      : 'Ulangan'
                    : 'Ulanmagan',
                },
                {
                  label: 'Telegram API ID / Hash',
                  ok: serverConfig.telegramApiIdConfigured && serverConfig.telegramApiHashConfigured,
                  text:
                    serverConfig.telegramApiIdConfigured && serverConfig.telegramApiHashConfigured
                      ? 'Sozlangan'
                      : 'Yo‘q',
                },
                ...(aiProviderMode !== 'gemini_pool'
                  ? [
                      {
                        label: 'OmniRoute URL',
                        ok: Boolean(serverConfig.omniRouteUrl),
                        text: serverConfig.omniRouteUrl ? 'Sozlangan' : 'Yo‘q',
                      },
                      {
                        label: 'OmniRoute API key',
                        ok: serverConfig.omniRouteApiKeyConfigured,
                        text: serverConfig.omniRouteApiKeyConfigured ? 'Sozlangan' : 'Yo‘q',
                      },
                    ]
                  : []),
                ...(aiProviderMode !== 'omniroute'
                  ? [
                      {
                        label: 'Gemini kalitlar pooli',
                        ok: serverConfig.geminiActiveKeysCount > 0,
                        text: `${serverConfig.geminiActiveKeysCount}/${serverConfig.geminiKeysCount} faol`,
                      },
                    ]
                  : []),
              ].map((row) => (
                <div key={row.label} className="flex items-center justify-between py-2.5">
                  <span className="text-slate-400">{row.label}</span>
                  <span className={row.ok ? 'font-medium text-cyan-300' : 'text-slate-500'}>
                    {row.text}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </form>
  );
}
