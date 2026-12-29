import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Database,
  Eye,
  EyeOff,
  Loader2,
  RefreshCw,
  Save,
  Server,
  ShieldCheck,
  Table2,
  AlertTriangle,
  Link2,
  Layers,
} from 'lucide-react';
import type {
  DatabaseConfigPublic,
  DatabaseProbeData,
  DatabaseSslMode,
} from '../types';
import {
  fetchDatabaseConfig,
  initDatabaseSchema,
  saveDatabaseConfig,
  testDatabaseConfig,
} from '../services/api';
import type { ToastItem } from '../components/ui/Controls';
import { SectionHeader } from '../components/ui/Controls';

function parsePgUriClient(raw: string): {
  host?: string;
  port?: number;
  dbName?: string;
  user?: string;
  password?: string;
  sslMode?: DatabaseSslMode;
} | null {
  const value = raw.trim();
  if (!/^postgres(?:ql)?:\/\//i.test(value)) return null;
  try {
    const url = new URL(value);
    const host = url.hostname;
    const port = url.port ? Number(url.port) : 5432;
    const dbName = url.pathname.replace(/^\/+/, '') || 'postgres';
    const user = decodeURIComponent(url.username || 'postgres');
    const password = url.password ? decodeURIComponent(url.password) : undefined;
    const sslMode: DatabaseSslMode =
      url.searchParams.get('sslmode') === 'require' ||
      host.includes('.supabase.co') ||
      host.includes('.pooler.supabase.com') ||
      host.includes('.neon.tech')
        ? 'require'
        : 'auto';
    return { host, port, dbName, user, password, sslMode };
  } catch {
    const m = value.match(
      /^postgres(?:ql)?:\/\/([^:@/]+):(.*)@([^:@/?]+)(?::(\d+))?\/([^?]+)/i
    );
    if (!m) return null;
    const host = m[3];
    return {
      user: decodeURIComponent(m[1]),
      password: m[2] && !m[2].includes('[YOUR-DATABASE-PASSWORD]') ? m[2] : undefined,
      host,
      port: m[4] ? Number(m[4]) : 5432,
      dbName: m[5],
      sslMode:
        host.includes('.supabase.co') ||
        host.includes('.pooler.supabase.com') ||
        host.includes('.neon.tech')
          ? 'require'
          : 'auto',
    };
  }
}

export function DatabaseView({
  onNotify,
}: {
  onNotify: (tone: ToastItem['tone'], message: string) => void;
}) {
  const [loading, setLoading] = useState(true);
  const [config, setConfig] = useState<DatabaseConfigPublic | null>(null);

  const [connectionString, setConnectionString] = useState('');
  const [host, setHost] = useState('');
  const [port, setPort] = useState('5432');
  const [dbName, setDbName] = useState('postgres');
  const [user, setUser] = useState('postgres');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [sslMode, setSslMode] = useState<DatabaseSslMode>('auto');
  const [supabaseUrl, setSupabaseUrl] = useState('');

  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [initializing, setInitializing] = useState(false);
  const [probeResult, setProbeResult] = useState<DatabaseProbeData | null>(null);

  const applyServerConfig = useCallback((cfg: DatabaseConfigPublic) => {
    setConfig(cfg);
    setHost(cfg.host || '');
    setPort(String(cfg.port || 5432));
    setDbName(cfg.dbName || 'postgres');
    setUser(cfg.user || 'postgres');
    setSslMode(cfg.sslMode || 'auto');
    setSupabaseUrl(cfg.supabaseUrl || '');
    setPassword('');
  }, []);

  const loadConfig = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchDatabaseConfig();
      if (res.ok && res.data) {
        applyServerConfig(res.data);
      } else {
        onNotify('error', res.message || 'Database holatini yuklab bo‘lmadi.');
      }
    } finally {
      setLoading(false);
    }
  }, [applyServerConfig, onNotify]);

  useEffect(() => {
    void loadConfig();
  }, [loadConfig]);

  const handleConnectionStringChange = (val: string) => {
    setConnectionString(val);
    const parsed = parsePgUriClient(val);
    if (!parsed) return;
    if (parsed.host) setHost(parsed.host);
    if (parsed.port) setPort(String(parsed.port));
    if (parsed.dbName) setDbName(parsed.dbName);
    if (parsed.user) setUser(parsed.user);
    if (parsed.password) setPassword(parsed.password);
    if (parsed.sslMode) setSslMode(parsed.sslMode);
  };

  const buildPayload = () => ({
    connectionString: connectionString.trim() || undefined,
    host: host.trim(),
    port: Number(port) || 5432,
    dbName: dbName.trim() || 'postgres',
    user: user.trim() || 'postgres',
    password,
    sslMode,
    supabaseUrl: supabaseUrl.trim() || undefined,
  });

  const handleTest = async () => {
    setTesting(true);
    setProbeResult(null);
    try {
      const res = await testDatabaseConfig(buildPayload());
      if (res.ok && res.data) {
        setProbeResult(res.data);
        if (res.data.ok) {
          onNotify(
            'success',
            `Ulanish muvaffaqiyatli (${res.data.latencyMs} ms).`
          );
        } else {
          onNotify('error', res.data.message || 'Bazaga ulanib bo‘lmadi.');
        }
      } else {
        onNotify('error', res.message || 'Ulanishni tekshirib bo‘lmadi.');
      }
    } finally {
      setTesting(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setProbeResult(null);
    try {
      const res = await saveDatabaseConfig(buildPayload());
      if (res.ok && res.data) {
        applyServerConfig(res.data);
        setConnectionString('');
        onNotify(
          'success',
          res.message || 'Database muvaffaqiyatli ulandi va saqlandi.'
        );
      } else {
        onNotify('error', res.message || 'Database sozlamalarini saqlab bo‘lmadi.');
      }
    } finally {
      setSaving(false);
    }
  };

  const handleInitSchema = async () => {
    setInitializing(true);
    try {
      const res = await initDatabaseSchema();
      if (res.ok && res.data) {
        applyServerConfig(res.data);
        onNotify('success', res.message || 'Jadvallar tayyorlandi.');
      } else {
        onNotify('error', res.message || 'Jadvallarni yaratib bo‘lmadi.');
      }
    } finally {
      setInitializing(false);
    }
  };

  const totalRows = (config?.tables || []).reduce(
    (sum, t) => sum + Number(t.rowCount || 0),
    0
  );

  return (
    <div className="view-enter space-y-6">
      <SectionHeader
        title="Database"
        description="PostgreSQL yoki Supabase bazasi ulanish ma’lumotlarini kiriting, tekshiring va jadvallarni boshqaring."
        actions={
          <button
            type="button"
            onClick={() => void loadConfig()}
            disabled={loading}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-700/80 bg-slate-900/70 px-4 py-2 text-sm font-medium text-slate-200 transition-colors hover:border-cyan-400/40 hover:text-cyan-100 disabled:opacity-60"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            <span>Yangilash</span>
          </button>
        }
      />

      {/* Current status banner */}
      <div className="glass-panel rounded-2xl p-5">
        {loading ? (
          <div className="flex items-center gap-3 text-sm text-slate-400">
            <Loader2 className="h-4 w-4 animate-spin text-cyan-300" />
            <span>Database holati tekshirilmoqda...</span>
          </div>
        ) : config?.connected ? (
          <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
            <div className="flex items-start gap-3.5">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-emerald-400/30 bg-emerald-500/12 text-emerald-300">
                <CheckCircle2 className="h-5 w-5" />
              </div>
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="font-display text-lg font-bold text-slate-50">
                    Baza ulangan
                  </h2>
                  <span className="font-mono text-xs text-emerald-300 tabular-nums">
                    {config.latencyMs ?? 0} ms
                  </span>
                </div>
                <p className="text-sm text-slate-400">
                  <span className="font-mono text-slate-200">{config.host}</span>
                  {' · '}
                  <span>{config.dbName}</span>
                  {config.version ? ` · ${config.version}` : ''}
                </p>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3 sm:flex sm:items-center">
              <div className="rounded-xl border border-slate-800 bg-slate-900/60 px-4 py-2 text-center">
                <p className="text-[11px] text-slate-400">Jadvallar</p>
                <p className="font-display text-lg font-bold text-slate-100 tabular-nums">
                  {config.tableCount ?? 0} / 10
                </p>
              </div>
              <div className="rounded-xl border border-slate-800 bg-slate-900/60 px-4 py-2 text-center">
                <p className="text-[11px] text-slate-400">Jami yozuvlar</p>
                <p className="font-display text-lg font-bold text-cyan-300 tabular-nums">
                  {totalRows}
                </p>
              </div>
            </div>
          </div>
        ) : (
          <div className="flex items-start gap-3.5">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-amber-400/30 bg-amber-500/12 text-amber-300">
              <AlertTriangle className="h-5 w-5" />
            </div>
            <div className="space-y-1">
              <h2 className="font-display text-lg font-bold text-slate-50">
                {config?.configured
                  ? 'Bazaga ulanib bo‘lmadi'
                  : 'Database hali sozlanmagan'}
              </h2>
              <p className="text-sm text-slate-400">
                {config?.errorMessage ||
                  'Quyidagi maydonlarga PostgreSQL yoki Supabase ma’lumotlarini kiriting va «Saqlash va ulanish» tugmasini bosing.'}
              </p>
            </div>
          </div>
        )}
      </div>

      {/* Form + Tables Grid */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Connection form */}
        <form
          onSubmit={(e) => void handleSave(e)}
          className="glass-panel space-y-5 rounded-2xl p-6 xl:col-span-7"
        >
          <div className="flex items-center gap-2.5">
            <Server className="h-5 w-5 text-cyan-300" />
            <h3 className="font-display text-lg font-semibold text-slate-50">
              Ulanish ma’lumotlari
            </h3>
          </div>

          {/* Connection string quick-fill */}
          <div className="space-y-1.5">
            <label
              htmlFor="db-conn-str"
              className="flex items-center gap-1.5 text-xs font-medium text-slate-300"
            >
              <Link2 className="h-3.5 w-3.5 text-cyan-300" />
              Connection String (tez to‘ldirish, ixtiyoriy)
            </label>
            <input
              id="db-conn-str"
              type="text"
              value={connectionString}
              onChange={(e) => handleConnectionStringChange(e.target.value)}
              placeholder="postgresql://postgres.YOUR_PROJECT_REF:PAROL@aws-0-eu-west-1.pooler.supabase.com:5432/postgres?sslmode=require"
              className="glass-input w-full rounded-xl px-3.5 py-2.5 font-mono text-xs text-slate-100 placeholder:text-slate-500"
              autoComplete="off"
            />
            <p className="text-[11px] text-slate-500">
              Havolani joylashtirsangiz Host, Port, DB nomi, User va SSL maydonlari avtomatik to‘ladi.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-12">
            <div className="space-y-1.5 sm:col-span-9">
              <label htmlFor="db-host" className="text-xs font-medium text-slate-300">
                Host <span className="font-mono text-[11px] text-slate-500">SQL_HOST</span>
              </label>
              <input
                id="db-host"
                type="text"
                required
                value={host}
                onChange={(e) => setHost(e.target.value)}
                placeholder="aws-0-eu-west-1.pooler.supabase.com"
                className="glass-input w-full rounded-xl px-3.5 py-2.5 font-mono text-sm text-slate-100 placeholder:text-slate-500"
              />
            </div>

            <div className="space-y-1.5 sm:col-span-3">
              <label htmlFor="db-port" className="text-xs font-medium text-slate-300">
                Port
              </label>
              <input
                id="db-port"
                type="number"
                min={1}
                max={65535}
                value={port}
                onChange={(e) => setPort(e.target.value)}
                placeholder="5432"
                className="glass-input w-full rounded-xl px-3.5 py-2.5 font-mono text-sm text-slate-100 tabular-nums placeholder:text-slate-500"
              />
            </div>

            <div className="space-y-1.5 sm:col-span-6">
              <label htmlFor="db-name" className="text-xs font-medium text-slate-300">
                Database nomi <span className="font-mono text-[11px] text-slate-500">SQL_DB_NAME</span>
              </label>
              <input
                id="db-name"
                type="text"
                required
                value={dbName}
                onChange={(e) => setDbName(e.target.value)}
                placeholder="postgres"
                className="glass-input w-full rounded-xl px-3.5 py-2.5 font-mono text-sm text-slate-100 placeholder:text-slate-500"
              />
            </div>

            <div className="space-y-1.5 sm:col-span-6">
              <label htmlFor="db-user" className="text-xs font-medium text-slate-300">
                Foydalanuvchi <span className="font-mono text-[11px] text-slate-500">SQL_USER</span>
              </label>
              <input
                id="db-user"
                type="text"
                required
                value={user}
                onChange={(e) => setUser(e.target.value)}
                placeholder="postgres.YOUR_PROJECT_REF"
                className="glass-input w-full rounded-xl px-3.5 py-2.5 font-mono text-sm text-slate-100 placeholder:text-slate-500"
              />
            </div>

            <div className="space-y-1.5 sm:col-span-7">
              <label htmlFor="db-pass" className="text-xs font-medium text-slate-300">
                Parol <span className="font-mono text-[11px] text-slate-500">SQL_PASSWORD</span>
              </label>
              <div className="relative">
                <input
                  id="db-pass"
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={
                    config?.hasPassword
                      ? '•••••••• (saqlangan — o‘zgartirmaslik uchun bo‘sh qoldiring)'
                      : 'Database parolini kiriting'
                  }
                  autoComplete="new-password"
                  className="glass-input w-full rounded-xl py-2.5 pr-10 pl-3.5 font-mono text-sm text-slate-100 placeholder:text-slate-500"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? 'Parolni yashirish' : 'Parolni ko‘rsatish'}
                  className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded-lg p-1 text-slate-400 transition-colors hover:text-cyan-200"
                >
                  {showPassword ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>
              </div>
            </div>

            <div className="space-y-1.5 sm:col-span-5">
              <label htmlFor="db-ssl" className="text-xs font-medium text-slate-300">
                SSL rejimi <span className="font-mono text-[11px] text-slate-500">SQL_SSL</span>
              </label>
              <select
                id="db-ssl"
                value={sslMode}
                onChange={(e) => setSslMode(e.target.value as DatabaseSslMode)}
                className="glass-input w-full rounded-xl px-3.5 py-2.5 text-sm text-slate-100"
              >
                <option value="auto" className="bg-slate-950">
                  Avto (Supabase / Neon SSL)
                </option>
                <option value="require" className="bg-slate-950">
                  Majburiy yoqilgan (SSL)
                </option>
                <option value="disable" className="bg-slate-950">
                  O‘chirilgan (lokal / oddiy VPS)
                </option>
              </select>
            </div>

            <div className="space-y-1.5 sm:col-span-12">
              <label htmlFor="db-supa-url" className="text-xs font-medium text-slate-300">
                Supabase Project URL (ixtiyoriy)
              </label>
              <input
                id="db-supa-url"
                type="url"
                value={supabaseUrl}
                onChange={(e) => setSupabaseUrl(e.target.value)}
                placeholder="https://YOUR_PROJECT_REF.supabase.co"
                className="glass-input w-full rounded-xl px-3.5 py-2.5 font-mono text-sm text-slate-100 placeholder:text-slate-500"
              />
            </div>
          </div>

          {probeResult ? (
            <div
              className={`rounded-xl border p-3.5 text-xs ${
                probeResult.ok
                  ? 'border-emerald-400/30 bg-emerald-500/10 text-emerald-200'
                  : 'border-rose-400/30 bg-rose-500/10 text-rose-200'
              }`}
            >
              {probeResult.ok ? (
                <p>
                  Ulanish tasdiqlandi: <strong>{probeResult.database}</strong> (
                  {probeResult.user}) · {probeResult.version} · {probeResult.latencyMs} ms ·{' '}
                  {probeResult.tableCount ?? 0} ta jadval topildi.
                </p>
              ) : (
                <p>Xato: {probeResult.message}</p>
              )}
            </div>
          ) : null}

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <button
              type="button"
              onClick={() => void handleTest()}
              disabled={testing || saving}
              className="inline-flex items-center gap-2 rounded-xl border border-cyan-400/35 bg-cyan-500/10 px-4 py-2.5 text-sm font-medium text-cyan-100 transition-colors hover:bg-cyan-500/20 disabled:opacity-60"
            >
              {testing ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Database className="h-4 w-4" />
              )}
              <span>Ulanishni tekshirish</span>
            </button>

            <button
              type="submit"
              disabled={saving || testing}
              className="btn-neon inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-60"
            >
              {saving ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Save className="h-4 w-4" />
              )}
              <span>Saqlash va ulanish</span>
            </button>
          </div>
        </form>

        {/* Tables + Security info */}
        <div className="space-y-5 xl:col-span-5">
          <div className="glass-panel rounded-2xl p-6">
            <div className="mb-4 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <Table2 className="h-5 w-5 text-purple-300" />
                <h3 className="font-display text-lg font-semibold text-slate-50">
                  Jadvallar holati
                </h3>
              </div>
              <button
                type="button"
                onClick={() => void handleInitSchema()}
                disabled={initializing || !config?.configured}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700/80 bg-slate-900/70 px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:border-purple-400/40 hover:text-purple-200 disabled:opacity-50"
              >
                {initializing ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Layers className="h-3.5 w-3.5" />
                )}
                <span>Jadvallarni yaratish</span>
              </button>
            </div>

            {config?.tables && config.tables.length > 0 ? (
              <div className="divide-y divide-slate-800/80">
                {config.tables.map((t) => (
                  <div
                    key={t.name}
                    className="flex items-center justify-between gap-3 py-2.5 text-sm"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="truncate font-mono text-xs text-slate-200">
                        {t.name}
                      </span>
                      {t.rlsEnabled ? (
                        <span
                          title="Row Level Security yoqilgan"
                          className="inline-flex items-center text-emerald-300"
                        >
                          <ShieldCheck className="h-3.5 w-3.5" />
                        </span>
                      ) : null}
                    </div>
                    <span className="font-mono text-xs text-cyan-300 tabular-nums">
                      {t.rowCount}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-sm text-slate-400">
                Hozircha jadvallar topilmadi. Bazani ulaganingizdan so‘ng «Jadvallarni yaratish» tugmasini bosing.
              </p>
            )}
          </div>

          <div className="glass-panel rounded-2xl border border-slate-800/90 p-5">
            <div className="flex items-start gap-3">
              <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-emerald-300" />
              <div className="space-y-1.5 text-xs leading-relaxed text-slate-400">
                <p className="font-semibold text-slate-200">Xavfsizlik eslatmasi</p>
                <p>
                  Parol faqat serverda (<span className="font-mono text-slate-200">.env</span> faylida) saqlanadi va brauzerga hech qachon qaytarilmaydi. Barcha 10 ta jadvalda <strong className="text-slate-200">RLS (Row Level Security)</strong> avtomatik yoqiladi.
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
