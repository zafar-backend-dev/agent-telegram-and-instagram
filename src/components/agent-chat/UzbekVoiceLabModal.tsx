import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  Download,
  Loader2,
  Play,
  Square,
  Volume2,
  X,
} from 'lucide-react';
import type { AgentPersonaId } from '../../types';
import { synthesizeAgentSpeech } from '../../services/api';
import { type TtsPlayerSnapshot, sharedTtsPlayer } from '../../services/ttsPlayer';
import { TtsPlayerDock } from './TtsPlayerDock';

export type GeminiTtsVoice = 'Puck' | 'Charon' | 'Kore' | 'Fenrir' | 'Zephyr';
export type PreferredVoiceSetting = 'auto' | GeminiTtsVoice;

const VOICE_OPTIONS: Array<{
  id: GeminiTtsVoice;
  label: string;
  desc: string;
}> = [
  { id: 'Charon', label: 'Charon', desc: 'Bosiq, yetakchi erkak ovozi (Commander)' },
  { id: 'Kore', label: 'Kore', desc: 'Aniq, ravon ayol ovozi (Analyst)' },
  { id: 'Puck', label: 'Puck', desc: 'Jonli, samimiy erkak ovozi (Scout)' },
  { id: 'Zephyr', label: 'Zephyr', desc: '20 yoshli yengil, jonli ayol ovozi (Madina)' },
  { id: 'Fenrir', label: 'Fenrir', desc: 'Chuqur, barqaror erkak ovozi' },
];

export const UZBEK_TEST_SENTENCES: string[] = [
  'Assalomu alaykum! Bugun kayfiyatingiz qanday?',
  'O‘zbekistonning kelajagi yoshlar qo‘lida.',
  "Men sun'iy intellekt texnologiyalarini o‘rganayapman.",
  'Qachon Toshkentga qaytib kelasiz?',
  'G‘alaba qozonish uchun ko‘p mehnat qilish kerak.',
  "Ma'lumotlaringiz muvaffaqiyatli saqlandi.",
  'Bugun yigirma to‘qqizinchi dekabr, ikki ming yigirma oltinchi yil.',
  'Hisobingizda yuz ming so‘m mavjud.',
  'Sizga qanday yordam bera olaman?',
  'Bu juda qiziqarli loyiha ekan!',
];

const LONG_SAMPLE_PARAGRAPHS = [
  "Assalomu alaykum! Bugun 2026-yil 29-dekabr. O‘zbekistonning raqamli iqtisodiyoti va sun'iy intellekt ekotizimi tez sur'atlarda rivojlanmoqda. Toshkent, Samarqand, Buxoro va Farg‘ona viloyatlarida yuzlab yosh dasturchilar zamonaviy loyihalar ustida ishlamoqda.",
  "Yangi avlod ovozli texnologiyalari foydalanuvchilarga uzun maqolalar, hisobotlar va tahliliy matnlarni uzluksiz tinglash imkonini beradi. Tizim matnni avtomatik ravishda paragraf va gap chegaralari bo‘yicha qismlarga ajratib, birinchi qism tayyor bo‘lishi bilanoq ijroni boshlaydi.",
  "Masalan, hisobingizda 100 000 so‘m yoki 250 dollar mablag‘ bo‘lsa, tizim barcha raqamlar, sanalar va foizlarni — 15% yoki 2,5% — tabiiy o‘zbek talaffuzida o‘qib beradi. Shuningdek, Q va K, X va H, O va O‘, G va G‘ tovushlari aniq farqlanadi.",
  "G‘alaba qozonish uchun izchil mehnat, to‘g‘ri rejalashtirish va sifatli ma'lumotlar zarur. Qachonki foydalanuvchi pauza tugmasini bossa, ijro aniq to‘xtagan joyidan davom etadi; to‘xtatish tugmasi esa barcha ortiqcha navbatdagi so‘rovlarni darhol bekor qiladi.",
];

function buildLongUzbekSample(targetChars: number): string {
  const parts: string[] = [];
  let len = 0;
  let i = 0;
  while (len < targetChars) {
    const para = LONG_SAMPLE_PARAGRAPHS[i % LONG_SAMPLE_PARAGRAPHS.length];
    parts.push(para);
    len += para.length + 2;
    i += 1;
  }
  return parts.join('\n\n').slice(0, targetChars).trim();
}

interface SampleResult {
  key: string;
  voice: GeminiTtsVoice;
  text: string;
  blobUrl: string;
  latencyMs: number;
  validWav: boolean;
  sampleRate: number | null;
  durationSec: number | null;
  byteLength: number;
  normalizedText: string;
}

interface UzbekVoiceLabModalProps {
  open: boolean;
  activeAgentId: AgentPersonaId;
  preferredVoice: PreferredVoiceSetting;
  onPreferredVoiceChange: (voice: PreferredVoiceSetting) => void;
  onClose: () => void;
  onNotify: (tone: 'info' | 'success' | 'error', msg: string) => void;
}

export const UzbekVoiceLabModal: React.FC<UzbekVoiceLabModalProps> = ({
  open,
  activeAgentId,
  preferredVoice,
  onPreferredVoiceChange,
  onClose,
  onNotify,
}) => {
  const [samples, setSamples] = useState<Record<string, SampleResult>>({});
  const [loadingKey, setLoadingKey] = useState<string | null>(null);
  const [playingKey, setPlayingKey] = useState<string | null>(null);
  const [longText, setLongText] = useState<string>(() => buildLongUzbekSample(2000));
  const [playerSnap, setPlayerSnap] = useState<TtsPlayerSnapshot>(() =>
    sharedTtsPlayer.getSnapshot()
  );
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const samplesRef = useRef<Record<string, SampleResult>>({});

  useEffect(() => {
    samplesRef.current = samples;
  }, [samples]);

  useEffect(() => {
    return sharedTtsPlayer.subscribe(setPlayerSnap);
  }, []);

  useEffect(() => {
    return () => {
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current = null;
      }
      Object.values(samplesRef.current).forEach((s) => URL.revokeObjectURL(s.blobUrl));
    };
  }, []);

  if (!open) return null;

  const stopAudio = () => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
      audioRef.current = null;
    }
    setPlayingKey(null);
  };

  const playSample = (key: string, blobUrl: string) => {
    stopAudio();
    sharedTtsPlayer.stop();
    const audio = new Audio(blobUrl);
    audioRef.current = audio;
    setPlayingKey(key);
    audio.onended = () => setPlayingKey(null);
    audio.onerror = () => {
      setPlayingKey(null);
      onNotify('error', 'Audio faylni ijro etib bo‘lmadi.');
    };
    void audio.play().catch(() => {
      setPlayingKey(null);
      onNotify('error', 'Brauzer audioni ijro etishga ruxsat bermadi. Qayta bosing.');
    });
  };

  const runTest = async (key: string, voice: GeminiTtsVoice, text: string) => {
    if (playingKey === key) {
      stopAudio();
      return;
    }
    const existing = samples[key];
    if (existing) {
      playSample(key, existing.blobUrl);
      return;
    }

    stopAudio();
    sharedTtsPlayer.stop();
    setLoadingKey(key);
    try {
      const res = await synthesizeAgentSpeech({
        text,
        agentId: activeAgentId,
        voice,
      });
      if (!res.ok || !res.data?.audioBase64) {
        onNotify('error', res.message || 'O‘zbekcha audio yaratib bo‘lmadi.');
        return;
      }
      const binary = window.atob(res.data.audioBase64);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
      }
      const blob = new Blob([bytes], { type: res.data.mimeType || 'audio/wav' });
      const blobUrl = URL.createObjectURL(blob);
      const result: SampleResult = {
        key,
        voice,
        text,
        blobUrl,
        latencyMs: res.data.latencyMs,
        validWav: res.data.wavMeta?.validWav ?? false,
        sampleRate: res.data.wavMeta?.sampleRate ?? null,
        durationSec: res.data.wavMeta?.durationSec ?? null,
        byteLength: res.data.wavMeta?.byteLength ?? bytes.length,
        normalizedText: res.data.normalizedText,
      };
      setSamples((prev) => ({ ...prev, [key]: result }));
      playSample(key, blobUrl);
    } finally {
      setLoadingKey(null);
    }
  };

  const activeTestVoice: GeminiTtsVoice =
    preferredVoice === 'auto' ? 'Kore' : preferredVoice;

  const runLongTextTest = () => {
    const trimmed = longText.trim();
    if (!trimmed) {
      onNotify('error', 'Sinash uchun matn kiriting.');
      return;
    }
    stopAudio();
    void sharedTtsPlayer.playText({
      sessionId: `voicelab-long-${Date.now()}`,
      text: trimmed,
      agentId: activeAgentId,
      voice: preferredVoice === 'auto' ? undefined : preferredVoice,
    });
  };

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/75 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="O‘zbekcha ovoz tanlash va real audio testi"
    >
      <div className="flex max-h-[88vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-sky-400/45 bg-[#081026] shadow-2xl">
        <header className="flex items-center justify-between border-b border-white/10 px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <Volume2 className="h-5 w-5 text-sky-300" />
            <div>
              <h3 className="font-display text-sm font-bold text-white">
                O‘zbekcha ovoz sozlamalari va real audio test
              </h3>
              <p className="text-[11.5px] text-slate-400">
                Eng tabiiy o‘zbekcha ovozni eshitib tanlang va uzun matn ijrosini sinang
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              stopAudio();
              onClose();
            }}
            aria-label="Yopish"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        <div className="agu-scroll flex-1 space-y-5 overflow-y-auto px-5 py-4">
          {/* Standard voice selector */}
          <section>
            <div className="mb-2 flex items-center justify-between">
              <p className="text-xs font-semibold text-slate-200">
                Standart ovoz (barcha 4 agent uchun)
              </p>
              <button
                type="button"
                onClick={() => onPreferredVoiceChange('auto')}
                className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                  preferredVoice === 'auto'
                    ? 'border-sky-400/70 bg-sky-500/20 text-sky-200'
                    : 'border-white/10 bg-white/[0.03] text-slate-300 hover:border-white/25'
                }`}
              >
                {preferredVoice === 'auto' ? 'Avto (har agent o‘z ovozi) ✓' : 'Avto rejimga qaytarish'}
              </button>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {VOICE_OPTIONS.map((v) => {
                const selected = preferredVoice === v.id;
                const sampleKey = `voice-${v.id}`;
                const sample = samples[sampleKey];
                const isLoading = loadingKey === sampleKey;
                const isPlaying = playingKey === sampleKey;
                return (
                  <div
                    key={v.id}
                    className={`flex items-center justify-between gap-2 rounded-xl border p-2.5 ${
                      selected
                        ? 'border-sky-400/70 bg-sky-500/15'
                        : 'border-white/10 bg-white/[0.03]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onPreferredVoiceChange(v.id)}
                      className="min-w-0 flex-1 text-left"
                    >
                      <p className="flex items-center gap-1.5 text-xs font-semibold text-white">
                        <span>{v.label}</span>
                        {selected ? <Check className="h-3.5 w-3.5 text-sky-300" /> : null}
                      </p>
                      <p className="truncate text-[10.5px] text-slate-400">{v.desc}</p>
                      {sample ? (
                        <p className="mt-0.5 font-mono text-[10px] text-emerald-300">
                          {sample.validWav ? 'WAV ✓' : 'WAV?'} · {sample.sampleRate ?? '—'}Hz ·{' '}
                          {sample.durationSec ?? '—'}s · {sample.latencyMs}ms ·{' '}
                          {Math.round(sample.byteLength / 1024)}KB
                        </p>
                      ) : null}
                    </button>

                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          void runTest(sampleKey, v.id, UZBEK_TEST_SENTENCES[0]);
                        }}
                        disabled={isLoading}
                        title={`${v.label} ovozini sinash`}
                        className="flex h-8 w-8 items-center justify-center rounded-lg border border-sky-400/35 bg-sky-500/15 text-sky-200 hover:bg-sky-500/25 disabled:opacity-50"
                      >
                        {isLoading ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : isPlaying ? (
                          <Square className="h-3 w-3 fill-current" />
                        ) : (
                          <Play className="h-3.5 w-3.5" />
                        )}
                      </button>
                      {sample ? (
                        <a
                          href={sample.blobUrl}
                          download={`uzbek-${v.id.toLowerCase()}.wav`}
                          title="WAV yuklab olish"
                          className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 bg-white/[0.04] text-slate-300 hover:text-white"
                        >
                          <Download className="h-3.5 w-3.5" />
                        </a>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Long-text chunked continuous TTS test */}
          <section className="rounded-xl border border-sky-400/25 bg-white/[0.02] p-3.5">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-xs font-semibold text-slate-100">
                  Uzun matn testi (avtomatik bo‘laklash va uzluksiz ijro)
                </p>
                <p className="font-mono text-[10px] text-slate-400 tabular-nums">
                  {longText.length.toLocaleString('uz-UZ')} belgi · Birinchi qism tayyor bo‘lishi bilan ijro boshlanadi
                </p>
              </div>
              <div className="flex flex-wrap gap-1">
                {[100, 500, 2000, 10000, 50000].map((size) => (
                  <button
                    key={size}
                    type="button"
                    onClick={() => setLongText(buildLongUzbekSample(size))}
                    className="rounded-md border border-white/10 bg-white/[0.04] px-2 py-0.5 font-mono text-[10px] text-slate-300 hover:border-sky-400/45 hover:text-white"
                  >
                    {size.toLocaleString('uz-UZ')}
                  </button>
                ))}
              </div>
            </div>
            <textarea
              rows={3}
              value={longText}
              onChange={(e) => setLongText(e.target.value)}
              placeholder="Istalgan uzunlikdagi o‘zbekcha matnni shu yerga kiriting..."
              className="w-full resize-y rounded-lg border border-white/10 bg-[#050a1a] px-3 py-2 text-[12px] text-slate-100 placeholder:text-slate-500 focus:border-sky-400/60 focus:outline-none"
            />
            <div className="mt-2 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={runLongTextTest}
                className="inline-flex items-center gap-1.5 rounded-lg border border-sky-400/55 bg-sky-500/20 px-3 py-1.5 text-[11.5px] font-semibold text-white hover:bg-sky-500/30"
              >
                <Play className="h-3.5 w-3.5" />
                <span>Uzluksiz o‘qib sinash</span>
              </button>
            </div>
            {playerSnap.stage !== 'idle' ? (
              <div className="mt-3 overflow-hidden rounded-xl border border-sky-300/25">
                <TtsPlayerDock
                  snapshot={playerSnap}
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
              </div>
            ) : null}
          </section>

          {/* 10 exact Uzbek pronunciation test sentences */}
          <section>
            <p className="mb-2 text-xs font-semibold text-slate-200">
              10 ta o‘zbekcha talaffuz testi ({activeTestVoice} ovozida)
            </p>
            <div className="space-y-1.5">
              {UZBEK_TEST_SENTENCES.map((sentence, idx) => {
                const key = `sent-${activeTestVoice}-${idx}`;
                const sample = samples[key];
                const isLoading = loadingKey === key;
                const isPlaying = playingKey === key;
                return (
                  <div
                    key={idx}
                    className="flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-white/[0.02] px-3 py-2"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="text-[12.5px] text-slate-100">
                        <span className="mr-1.5 font-mono text-[11px] text-slate-400">
                          {idx + 1}.
                        </span>
                        {sentence}
                      </p>
                      {sample ? (
                        <p className="mt-0.5 font-mono text-[10px] text-emerald-300">
                          {sample.validWav ? 'RIFF/WAVE ✓' : 'Header xato'} ·{' '}
                          {sample.sampleRate ?? '—'}Hz · {sample.durationSec ?? '—'}s ·{' '}
                          {sample.latencyMs}ms · {Math.round(sample.byteLength / 1024)}KB
                        </p>
                      ) : null}
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          void runTest(key, activeTestVoice, sentence);
                        }}
                        disabled={isLoading}
                        className="flex h-7 w-7 items-center justify-center rounded-lg border border-sky-400/35 bg-sky-500/15 text-sky-200 hover:bg-sky-500/25 disabled:opacity-50"
                      >
                        {isLoading ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : isPlaying ? (
                          <Square className="h-2.5 w-2.5 fill-current" />
                        ) : (
                          <Play className="h-3 w-3" />
                        )}
                      </button>
                      {sample ? (
                        <a
                          href={sample.blobUrl}
                          download={`uzbek-test-${idx + 1}-${activeTestVoice.toLowerCase()}.wav`}
                          title="WAV yuklab olish"
                          className="flex h-7 w-7 items-center justify-center rounded-lg border border-white/10 bg-white/[0.04] text-slate-300 hover:text-white"
                        >
                          <Download className="h-3 w-3" />
                        </a>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};
