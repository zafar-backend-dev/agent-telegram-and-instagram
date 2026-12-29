import assert from 'node:assert/strict';
import {
  TTS_LIMITS,
  chunkTextForTts,
  splitChunkInHalf,
  splitIntoSentences,
  utf8ByteLength,
} from './uzbekTtsChunker.ts';
import {
  buildUzbekSpeechStyle,
  normalizeUzbekForTts,
} from './uzbekTtsNormalizer.ts';
import {
  buildTtsCacheKey,
  buildWavFromPcm,
  clearTtsCacheForTest,
  concatWavBuffers,
  getCachedTtsAudio,
  inspectWavMetadata,
  isInvalidKeyError,
  isQuotaError,
  isTooLongError,
  isTransientError,
  normalizePcmLoudness,
  parseWavPcm,
} from './uzbekTts.ts';

const BASE_PARAGRAPHS = [
  "Assalomu alaykum! Bugun 2026-yil 29-dekabr. O‘zbekistonning kelajagi yoshlar qo‘lida va sun'iy intellekt texnologiyalari juda tez rivojlanmoqda.",
  "Hisobingizda 100 000 so‘m yoki $250 mavjud. Bu loyiha 15% tezroq ishlaydi, kechikish esa 2,5 barobar qisqargan. Qachon Toshkentga qaytib kelasiz?",
  "G‘alaba qozonish uchun ko‘p mehnat qilish kerak. Ma'lumotlaringiz muvaffaqiyatli saqlandi, shu sababli barcha bo‘limlar — tahlil, xavfsizlik va rejalashtirish — uzluksiz faoliyat ko‘rsatadi.",
  "Ushbu tizim uzun matnlarni paragraf va gap chegaralarida avtomatik qismlarga ajratib, birinchi qism tayyor bo‘lishi bilan darhol ijroni boshlaydi. Sizga qanday yordam bera olaman?",
];

function makeUzbekTextOfLength(target: number): string {
  const out: string[] = [];
  let len = 0;
  let i = 0;
  while (len < target) {
    const p = BASE_PARAGRAPHS[i % BASE_PARAGRAPHS.length];
    out.push(p);
    len += p.length + 2;
    i++;
  }
  const combined = out.join('\n\n');
  if (combined.length <= target) return combined;
  const sliced = combined.slice(0, target);
  const lastSpace = sliced.lastIndexOf(' ');
  return lastSpace > target * 0.8 ? sliced.slice(0, lastSpace) : sliced;
}

function makeSineWav(sampleRate: number, durationSec: number, amplitude = 0.2): Buffer {
  const totalSamples = Math.floor(sampleRate * durationSec);
  const pcm = Buffer.alloc(totalSamples * 2);
  for (let i = 0; i < totalSamples; i++) {
    const val = Math.sin((2 * Math.PI * 440 * i) / sampleRate) * amplitude;
    pcm.writeInt16LE(Math.round(val * 32767), i * 2);
  }
  return buildWavFromPcm(pcm, sampleRate, 1, 16);
}

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed += 1;
  console.log(`PASS: ${name}`);
}

// 1. Scale acceptance tests: 100 / 500 / 2,000 / 10,000 / 50,000 / 100,000 chars
for (const size of [100, 500, 2000, 10000, 50000, 100000]) {
  test(`chunking ${size.toLocaleString()} chars without word cuts or lost words`, () => {
    const raw = makeUzbekTextOfLength(size);
    const normalized = normalizeUzbekForTts(raw, { preserveParagraphs: true });
    assert.ok(normalized.length > size * 0.9, 'normalizer must not truncate long text');

    const chunks = chunkTextForTts(normalized);
    assert.ok(chunks.length >= 1, 'should produce at least 1 chunk');
    if (size === 100) {
      assert.equal(chunks.length, 1, '100 chars should remain 1 chunk');
    } else if (size >= 2000) {
      assert.ok(chunks.length >= 3, `${size} chars should split into multiple chunks`);
    }

    // Verify fast-start first chunk stays compact
    assert.ok(
      chunks[0].byteLength <= TTS_LIMITS.firstChunkMaxBytes,
      `first chunk too big: ${chunks[0].byteLength} bytes`
    );

    // Every chunk strictly below Gemini TTS hard byte ceiling (4,000 bytes per field)
    for (const c of chunks) {
      assert.ok(
        c.byteLength <= TTS_LIMITS.hardMaxChunkBytes,
        `chunk ${c.index} exceeds safe byte limit: ${c.byteLength}`
      );
      assert.ok(utf8ByteLength(c.text) === c.byteLength, 'byteLength matches UTF-8 bytes');
    }

    // Zero lost words: total whitespace-delimited words match input
    const expectedWords = normalized.split(/\s+/).filter(Boolean).length;
    const actualWords = chunks
      .map((c) => c.text)
      .join(' ')
      .split(/\s+/)
      .filter(Boolean).length;
    assert.equal(actualWords, expectedWords, `word count mismatch for ${size} chars`);
  });
}

// 2. Uzbek apostrophes, decimals, abbreviations & punctuation preservation
test('sentence splitter keeps decimals and abbreviations intact', () => {
  const s = splitIntoSentences("Qiymati 3.14 mln. so‘m bo‘ldi. Bu juda yaxshi natija! Rostmi?");
  assert.equal(s.length, 3);
  assert.equal(s[0], "Qiymati 3.14 mln. so‘m bo‘ldi.");
  assert.equal(s[1], "Bu juda yaxshi natija!");
  assert.equal(s[2], "Rostmi?");
});

test('splitChunkInHalf preserves every word across both halves', () => {
  const text = makeUzbekTextOfLength(1600).replace(/\n+/g, ' ');
  const halves = splitChunkInHalf(text);
  assert.ok(halves !== null);
  const [l, r] = halves!;
  assert.ok(l.length > 0 && r.length > 0);
  assert.equal(
    `${l} ${r}`.split(/\s+/).filter(Boolean).length,
    text.split(/\s+/).filter(Boolean).length
  );
});

test('normalizer preserves Uzbek Oʻ/Gʻ and tutuq belgisi without truncating', () => {
  const long = makeUzbekTextOfLength(5000);
  const norm = normalizeUzbekForTts(long, { preserveParagraphs: true });
  assert.ok(norm.includes('Oʻzbekistonning'));
  assert.ok(norm.includes('Gʻalaba'));
  assert.ok(norm.includes('sunʼiy'));
  assert.ok(norm.includes('yuz ming soʻm'));
  assert.ok(norm.includes('ikki yuz ellik dollar'));
  assert.ok(norm.includes('oʻn besh foiz'));
  assert.ok(norm.length > 4800, 'should NOT truncate at 1400 chars');
});

test('speech style includes native urban Tashkent Uzbek directive', () => {
  const style = buildUzbekSpeechStyle('Assalomu alaykum! Qachon kelasiz?', 'commander');
  assert.ok(style.includes('native urban Tashkent Uzbek accent'));
  assert.ok(style.includes('Clearly distinguish Q from K, X from H, O from Oʻ, and G from Gʻ'));
});

// 3. WAV / 24kHz PCM parsing, loudness normalization & seamless concatenation
test('WAV concat merges 3 24kHz chunks seamlessly with exact duration sum', () => {
  const w1 = makeSineWav(24000, 0.5, 0.08);
  const w2 = makeSineWav(24000, 0.75, 0.35);
  const w3 = makeSineWav(24000, 0.25, 0.15);
  const merged = concatWavBuffers([w1, w2, w3]);
  assert.ok(merged !== null);
  const meta = inspectWavMetadata(merged!.toString('base64'));
  assert.equal(meta.validWav, true);
  assert.equal(meta.sampleRate, 24000);
  assert.equal(meta.channels, 1);
  assert.equal(meta.bitsPerSample, 16);
  assert.equal(meta.durationSec, 1.5);
  const parsed = parseWavPcm(merged!);
  assert.equal(parsed?.pcmData.length, 24000 * 1.5 * 2);
});

test('concatWavBuffers rejects mismatched sample rates cleanly', () => {
  const w24 = makeSineWav(24000, 0.2);
  const w16 = makeSineWav(16000, 0.2);
  assert.equal(concatWavBuffers([w24, w16]), null);
});

test('normalizePcmLoudness evens out quiet and loud chunks without clipping', () => {
  const quiet = parseWavPcm(makeSineWav(24000, 0.2, 0.04))!.pcmData;
  const loud = parseWavPcm(makeSineWav(24000, 0.2, 0.7))!.pcmData;
  const qNorm = normalizePcmLoudness(quiet);
  const lNorm = normalizePcmLoudness(loud);
  assert.ok(Math.abs(qNorm.readInt16LE(100)) > Math.abs(quiet.readInt16LE(100)));
  assert.ok(Math.abs(lNorm.readInt16LE(100)) < Math.abs(loud.readInt16LE(100)));
});

// 4. Cache key isolation & error classification
test('cache keys strictly isolate users, voices, and text', () => {
  clearTtsCacheForTest();
  const base = {
    normalizedText: 'Assalomu alaykum!',
    voice: 'Charon' as const,
    style: 'style-1',
  };
  const kUser1 = buildTtsCacheKey({ ...base, userId: 1 });
  const kUser2 = buildTtsCacheKey({ ...base, userId: 2 });
  const kOtherVoice = buildTtsCacheKey({ ...base, userId: 1, voice: 'Kore' });
  assert.notEqual(kUser1, kUser2);
  assert.notEqual(kUser1, kOtherVoice);
  assert.equal(getCachedTtsAudio(kUser1, 2), null);
});

test('error classification separates fatal quota/key errors from retryable timeouts', () => {
  assert.equal(isQuotaError(429, 'RESOURCE_EXHAUSTED'), true);
  assert.equal(isInvalidKeyError(403, 'PERMISSION_DENIED'), true);
  assert.equal(isTooLongError(400, 'Input exceeds maximum byte limit'), true);
  assert.equal(isTransientError(504, 'deadline exceeded'), true);
  assert.equal(isTransientError(503, 'UNAVAILABLE'), true);
  assert.equal(isTransientError(403, 'API_KEY_INVALID'), false);
  assert.equal(isTransientError(400, 'Input exceeds maximum byte limit'), false);
});

console.log(`\nALL ${passed} UZBEK LONG-TEXT TTS TESTS PASSED`);
