import { streamAgentSpeechPcm, synthesizeAgentSpeech } from '../../services/api';
import type { EmployeePosture, SupportedLang, VirtualEmployee } from './types';

const LANG_BCP47: Record<SupportedLang, string> = {
  uz: 'uz-UZ',
  tr: 'tr-TR',
  ru: 'ru-RU',
  en: 'en-US',
};

export type EmployeePhysicalCommand = 'stand' | 'walk' | 'return';

/** Detect natural Uzbek (Latin & Cyrillic) physical office commands immediately on client */
export function parseEmployeeCommand(transcript: string): EmployeePhysicalCommand | null {
  const s = transcript
    .toLowerCase()
    .replace(/[‘’ʻʼ`]/g, "'")
    .replace(/[!?,.;:]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!s) return null;

  // Return to desk & sit down
  if (
    /(bor ishingga|ishingga qayt|ishga qayt|stolingga qayt|joyingga qayt|joyingga bor|o'tir|otir|qaytib o'tir|бор ишингга|ишингга қайт|ишга қайт|жойингга қайт|ўтир|утир)/.test(
      s
    )
  ) {
    return 'return';
  }

  // Walk closer to boss
  if (
    /(oldimga kel|bu yoqqa kel|mening oldimga|yaqinroq kel|yaqinlash|kel bu yoqqa|yur oldimga|олдимга кел|бу ёққа кел|яқинлаш|юр олдимга)/.test(
      s
    )
  ) {
    return 'walk';
  }

  // Stand up at desk
  if (
    /(o'rningdan tur|orningdan tur|tur o'rningdan|tik tur|tikka tur|o'rnidan tur|\btur\b|ўрнингдан тур|урнингдан тур|тик тур|\bтур\b)/.test(
      s
    )
  ) {
    return 'stand';
  }

  return null;
}

/** Instant natural Uzbek reply when executing a physical command so voice + motion stay synced */
export function getCommandAckReply(
  emp: VirtualEmployee,
  cmd: EmployeePhysicalCommand
): string {
  if (cmd === 'stand') {
    return `Labbay, xo‘jayin! Mana, o‘rnimdan turdim. Nima topshiriq berasiz?`;
  }
  if (cmd === 'walk') {
    return `Hozir, xo‘jayin, yoningizga boryapman.`;
  }
  return emp.telegramActive
    ? `Xo‘p bo‘ladi, xo‘jayin! Joyimga qaytib, Telegram xabarlarini kuzatishda davom etaman.`
    : `Xo‘p bo‘ladi, xo‘jayin! Stolimga qaytib ishimni davom ettiraman.`;
}

/** Normalize spoken names across Latin/Cyrillic speech transcripts */
export function matchCalledEmployee(
  transcript: string,
  employees: VirtualEmployee[]
): VirtualEmployee | null {
  const clean = transcript.toLowerCase().trim();
  if (!clean) return null;

  const aliases: Record<string, string[]> = {
    javlon: ['javlon', 'жавлон', 'javlan', 'javlonbek', 'жавлонбек'],
    madina: ['madina', 'мадина', 'madeena', 'madinaxon', 'мадинахон'],
    sardor: ['sardor', 'сардор', 'sardorbek', 'сардорбек'],
    aziz: ['aziz', 'азиз', 'azizbek', 'азизбек'],
  };

  for (const emp of employees) {
    const baseName = emp.name.toLowerCase();
    const candidates = [baseName, ...(aliases[emp.id] ?? []), ...(aliases[baseName] ?? [])];
    for (const token of candidates) {
      if (token.length >= 3 && clean.includes(token)) {
        return emp;
      }
    }
  }
  return null;
}

/** Helper to map posture -> readable Uzbek status label */
export function postureLabel(posture?: EmployeePosture): string | null {
  if (posture === 'standing') return 'Tik turibdi';
  if (posture === 'walking_to_boss') return 'Kelyapti';
  if (posture === 'returning') return 'Stolga qaytyapti';
  return null;
}

/** Decode base64 little-endian Int16 PCM into normalized Float32Array */
function decodePcm16Base64(base64: string): { samples: Float32Array; rms: number } {
  const binary = window.atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) bytes[i] = binary.charCodeAt(i);
  const sampleCount = Math.floor(bytes.byteLength / 2);
  const view = new DataView(bytes.buffer, bytes.byteOffset, sampleCount * 2);
  const samples = new Float32Array(sampleCount);
  let sumSq = 0;
  for (let i = 0; i < sampleCount; i++) {
    const v = view.getInt16(i * 2, true) / 32768;
    samples[i] = v;
    sumSq += v * v;
  }
  const rms = sampleCount > 0 ? Math.sqrt(sumSq / sampleCount) : 0;
  return { samples, rms };
}

/**
 * Ultra-low-latency native Uzbek speech playback:
 * 1) Streams raw 24kHz mono L16 PCM via `/api/agent-chat/tts/live` straight into Web Audio API
 *    so the agent begins speaking within ~0.3–0.6s with accurate lip-sync energy!
 * 2) Falls back cleanly to standard unary `/api/agent-chat/tts` WAV if live PCM streaming fails.
 * 3) Never speaks Uzbek with Russian/Turkish browser voices.
 */
export async function speakEmployeeText(options: {
  text: string;
  employee: VirtualEmployee;
  lang: SupportedLang;
  engine: 'auto' | 'browser';
  onStart?: () => void;
  onEnd?: () => void;
  onAudioLevel?: (level: number) => void;
  onUnavailable?: (reason: string) => void;
  signal?: AbortSignal;
}): Promise<{ stop: () => void }> {
  let stopped = false;
  let ended = false;
  let audioEl: HTMLAudioElement | null = null;
  let audioCtx: AudioContext | null = null;
  let levelTimer: number | null = null;
  let endTimer: number | null = null;
  let startedPlayback = false;
  let lastTtsError = '';

  const finish = () => {
    if (ended) return;
    ended = true;
    stopped = true;
    if (levelTimer) {
      window.clearInterval(levelTimer);
      levelTimer = null;
    }
    if (endTimer) {
      window.clearTimeout(endTimer);
      endTimer = null;
    }
    if (audioEl) {
      audioEl.pause();
      audioEl.src = '';
      audioEl = null;
    }
    if (audioCtx) {
      void audioCtx.close().catch(() => {});
      audioCtx = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    options.onAudioLevel?.(0);
    options.onEnd?.();
  };

  if (options.signal?.aborted) {
    options.onEnd?.();
    return { stop: finish };
  }
  options.signal?.addEventListener('abort', finish, { once: true });

  const startFallbackPulse = () => {
    if (levelTimer) return;
    let phase = 0;
    levelTimer = window.setInterval(() => {
      if (stopped) return;
      phase += 0.42;
      const lvl = 0.3 + Math.abs(Math.sin(phase) * 0.48 + Math.cos(phase * 1.9) * 0.2);
      options.onAudioLevel?.(Math.min(1, lvl));
    }, 60);
  };

  // 1) Try ultra-fast live PCM streaming first for Uzbek
  if (options.engine === 'auto' && options.lang === 'uz') {
    const AudioCtxCtor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;

    if (AudioCtxCtor) {
      try {
        const ctx = new AudioCtxCtor({ sampleRate: 24000 });
        audioCtx = ctx;
        if (ctx.state === 'suspended') {
          await ctx.resume().catch(() => {});
        }
        let nextStartTime = ctx.currentTime + 0.04;
        const levelQueue: Array<{ startAt: number; endAt: number; level: number }> = [];

        levelTimer = window.setInterval(() => {
          if (stopped || !audioCtx) return;
          const now = audioCtx.currentTime;
          const active = levelQueue.find((seg) => now >= seg.startAt && now <= seg.endAt);
          if (active) {
            const wave = 0.72 + Math.sin(now * 26) * 0.28;
            options.onAudioLevel?.(Math.min(1, active.level * wave));
          }
        }, 45);

        const streamRes = await streamAgentSpeechPcm(
          {
            text: options.text,
            agentId: options.employee.personaId,
            voice: options.employee.voiceName,
          },
          {
            onPcmChunk: (base64Pcm, sampleRate) => {
              if (stopped || !audioCtx) return;
              const { samples, rms } = decodePcm16Base64(base64Pcm);
              if (samples.length === 0) return;

              if (!startedPlayback) {
                startedPlayback = true;
                options.onStart?.();
              }
              const buf = audioCtx.createBuffer(1, samples.length, sampleRate || 24000);
              buf.getChannelData(0).set(samples);
              const src = audioCtx.createBufferSource();
              src.buffer = buf;
              src.connect(audioCtx.destination);
              const startAt = Math.max(audioCtx.currentTime + 0.02, nextStartTime);
              src.start(startAt);
              const endAt = startAt + buf.duration;
              nextStartTime = endAt;
              levelQueue.push({ startAt, endAt, level: Math.min(1, rms * 3.8 + 0.18) });
            },
            onError: (msg) => {
              lastTtsError = msg;
            },
          },
          options.signal
        );

        if (!stopped && streamRes.ok && streamRes.chunksReceived > 0) {
          const remainingMs = Math.max(120, (nextStartTime - ctx.currentTime) * 1000 + 80);
          endTimer = window.setTimeout(finish, remainingMs);
          return { stop: finish };
        }
        // Clean up stream context before trying unary fallback
        if (levelTimer) {
          window.clearInterval(levelTimer);
          levelTimer = null;
        }
        if (audioCtx) {
          void audioCtx.close().catch(() => {});
          audioCtx = null;
        }
      } catch {
        if (audioCtx) {
          void audioCtx.close().catch(() => {});
          audioCtx = null;
        }
      }
    }

    // 2) Fallback: Unary Gemini Neural Uzbek TTS (returns full cached/generated WAV)
    if (!stopped) {
      try {
        const res = await synthesizeAgentSpeech(
          {
            text: options.text,
            agentId: options.employee.personaId,
            voice: options.employee.voiceName,
          },
          options.signal
        );
        if (!stopped && res.ok && res.data?.audioBase64) {
          const mime = res.data.mimeType || 'audio/wav';
          audioEl = new Audio(`data:${mime};base64,${res.data.audioBase64}`);
          audioEl.onplay = () => {
            options.onStart?.();
            startFallbackPulse();
          };
          audioEl.onended = () => finish();
          audioEl.onerror = () => {
            if (!stopped) fallbackBrowserSpeech();
          };
          await audioEl.play();
          return { stop: finish };
        }
        if (!res.ok && res.message) {
          lastTtsError = res.message;
        }
      } catch {
        lastTtsError = 'Neural Uzbek TTS serveriga ulanib bo‘lmadi.';
      }
    }
  }

  const fallbackBrowserSpeech = () => {
    if (stopped || typeof window === 'undefined' || !('speechSynthesis' in window)) {
      options.onUnavailable?.(lastTtsError || 'Ovoz tizimi mavjud emas.');
      finish();
      return;
    }
    try {
      const voices = window.speechSynthesis.getVoices();
      const targetPrefix = options.lang.toLowerCase();
      const match =
        options.lang === 'uz'
          ? voices.find((v) => v.lang.toLowerCase().startsWith('uz'))
          : voices.find((v) => v.lang.toLowerCase().startsWith(targetPrefix));

      if (!match) {
        options.onUnavailable?.(
          lastTtsError ||
            'Sof o‘zbekcha aksent uchun Gemini Neural TTS faol bo‘lishi kerak. Ruscha yoki turkcha brauzer ovozi o‘chirildi.'
        );
        finish();
        return;
      }

      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(options.text);
      utter.lang = LANG_BCP47[options.lang];
      utter.voice = match;
      utter.pitch = options.employee.voicePitch;
      utter.rate = options.employee.voiceRate;

      utter.onstart = () => {
        options.onStart?.();
        startFallbackPulse();
      };
      utter.onend = () => finish();
      utter.onerror = () => finish();
      window.speechSynthesis.speak(utter);

      endTimer = window.setTimeout(() => {
        if (!stopped && !window.speechSynthesis.speaking) {
          finish();
        }
      }, Math.max(2500, options.text.length * 95));
    } catch {
      finish();
    }
  };

  if (!stopped) {
    fallbackBrowserSpeech();
  }

  return { stop: finish };
}

export interface SpeechRecHandle {
  stop: () => void;
  supported: boolean;
}

type BrowserSpeechRecognition = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((e: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onerror: ((e: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
};

/** Start real browser microphone SpeechRecognition with Uzbek Latin/Cyrillic support & silent auto-restart */
export function startSpeechListener(options: {
  lang: SupportedLang;
  continuous?: boolean;
  onInterim?: (text: string) => void;
  onFinal?: (text: string) => void;
  onError?: (reason: string) => void;
  onEnd?: () => void;
}): SpeechRecHandle {
  const win = window as unknown as {
    SpeechRecognition?: new () => BrowserSpeechRecognition;
    webkitSpeechRecognition?: new () => BrowserSpeechRecognition;
  };
  const Ctor = win.SpeechRecognition || win.webkitSpeechRecognition;
  if (!Ctor) {
    return { supported: false, stop: () => {} };
  }

  let manuallyStopped = false;
  let restartTimer: number | null = null;
  let rec: BrowserSpeechRecognition | null = null;

  const spawn = (): boolean => {
    try {
      rec = new Ctor();
      rec.lang = LANG_BCP47[options.lang];
      rec.continuous = Boolean(options.continuous);
      rec.interimResults = true;
      rec.maxAlternatives = 2;

      rec.onresult = (event) => {
        let interim = '';
        let finalChunk = '';
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const res = event.results[i];
          const text = res[0]?.transcript || '';
          if (res.isFinal) {
            finalChunk += `${text} `;
          } else {
            interim += text;
          }
        }
        if (interim.trim()) options.onInterim?.(interim.trim());
        if (finalChunk.trim()) options.onFinal?.(finalChunk.trim());
      };

      rec.onerror = (event) => {
        const code = event?.error || 'unknown';
        if (code === 'not-allowed' || code === 'service-not-allowed') {
          manuallyStopped = true;
          options.onError?.('Mikrofonga ruxsat berilmadi.');
        } else if (code !== 'no-speech' && code !== 'aborted') {
          manuallyStopped = true;
          options.onError?.(`Ovoz aniqlash xatoligi: ${code}`);
        }
      };

      rec.onend = () => {
        if (!manuallyStopped && options.continuous) {
          restartTimer = window.setTimeout(() => {
            if (!manuallyStopped) spawn();
          }, 180);
          return;
        }
        options.onEnd?.();
      };

      rec.start();
      return true;
    } catch {
      return false;
    }
  };

  if (!spawn()) {
    return { supported: false, stop: () => {} };
  }

  return {
    supported: true,
    stop: () => {
      manuallyStopped = true;
      if (restartTimer) {
        window.clearTimeout(restartTimer);
        restartTimer = null;
      }
      try {
        rec?.stop();
      } catch {
        // ignore stop errors
      }
    },
  };
}
