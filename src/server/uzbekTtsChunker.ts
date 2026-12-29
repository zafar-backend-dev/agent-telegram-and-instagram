/**
 * Smart Uzbek-aware text chunker for long-form Neural TTS.
 *
 * Verified Gemini 3.8 TTS limits (per request):
 * - Input tokens: 8,192 tokens (~4,000 bytes per text field in Cloud/Vertex TTS,
 *   up to 8,000 bytes combined with style prompt).
 * - Output tokens: 16,384 audio tokens (~655 seconds max).
 *
 * Strategy:
 * - First chunk is intentionally shorter (~280 chars / ~420 bytes) so playback
 *   starts as quickly as possible.
 * - Subsequent chunks stay around ~720 chars / ~1,150 bytes (well under Gemini's
 *   4,000-byte per-field limit) for natural prosody, low latency, and safe retries.
 * - Hard maximum per chunk: 2,200 UTF-8 bytes (and 1,400 chars).
 * - Never splits in the middle of a word; preserves punctuation & Uzbek apostrophes.
 */

export const TTS_LIMITS = {
  /** Max raw input length accepted by the chunk planner endpoint (prevents abuse). */
  maxPlanChars: 250_000,
  /** Target max chars for the very first chunk (fast time-to-first-audio). */
  firstChunkTargetChars: 280,
  /** Target max UTF-8 bytes for the very first chunk. */
  firstChunkMaxBytes: 480,
  /** Target max chars for subsequent chunks. */
  bodyChunkTargetChars: 720,
  /** Target max UTF-8 bytes for subsequent chunks. */
  bodyChunkMaxBytes: 1_250,
  /** Hard safe byte ceiling for a single upstream Gemini TTS text field. */
  hardMaxChunkBytes: 2_200,
  /** Hard safe char ceiling for a single upstream Gemini TTS call. */
  hardMaxChunkChars: 1_400,
} as const;

export interface TtsTextChunk {
  index: number;
  text: string;
  charLength: number;
  byteLength: number;
  charStart: number;
  charEnd: number;
  paragraphBreakAfter: boolean;
}

const ABBREVIATION_END_RE =
  /(?:\b(?:va\s+h\.k|h\.k|mln|mlrd|ming|prof|dokt|akadem|sh|t|vil|koʻch|ko'ch|uy|b|tel|vs|etc|e\.g|i\.e|Mr|Mrs|Dr|No))\.$/iu;

export function utf8ByteLength(str: string): number {
  return Buffer.byteLength(str, 'utf8');
}

function splitParagraphs(text: string): string[] {
  return text
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split(/\n{2,}/)
    .map((p) => p.replace(/[ \t]*\n[ \t]*/g, ' ').replace(/\s{2,}/g, ' ').trim())
    .filter(Boolean);
}

/**
 * Split a paragraph into natural sentences while avoiding decimals ("3.14")
 * and common Uzbek/English abbreviations ("mln.", "va h.k.").
 */
export function splitIntoSentences(paragraph: string): string[] {
  const cleaned = paragraph.trim();
  if (!cleaned) return [];

  const sentences: string[] = [];
  let start = 0;

  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned[i];
    const isEndPunct = ch === '.' || ch === '!' || ch === '?' || ch === '…';
    if (!isEndPunct) continue;

    // Ignore decimal numbers like 3.14
    const prev = cleaned[i - 1] ?? '';
    const next = cleaned[i + 1] ?? '';
    if (ch === '.' && /\d/.test(prev) && /\d/.test(next)) continue;

    // Consume trailing repeated punctuation or closing quotes/brackets
    let end = i + 1;
    while (
      end < cleaned.length &&
      /[.!?…"”»)\]]/.test(cleaned[end])
    ) {
      end++;
    }

    // Must be at end of text or followed by whitespace
    if (end < cleaned.length && !/\s/.test(cleaned[end])) {
      i = end - 1;
      continue;
    }

    const candidate = cleaned.slice(start, end).trim();
    if (ch === '.' && ABBREVIATION_END_RE.test(candidate)) {
      i = end - 1;
      continue;
    }

    if (candidate) sentences.push(candidate);
    // Advance past whitespace
    while (end < cleaned.length && /\s/.test(cleaned[end])) end++;
    start = end;
    i = end - 1;
  }

  const tail = cleaned.slice(start).trim();
  if (tail) sentences.push(tail);
  return sentences;
}

/**
 * Split an overly long sentence into logical clauses (; : , —) or safe word chunks.
 * Never splits mid-word.
 */
function splitLongSegment(segment: string, maxChars: number, maxBytes: number): string[] {
  const trimmed = segment.trim();
  if (!trimmed) return [];
  if (trimmed.length <= maxChars && utf8ByteLength(trimmed) <= maxBytes) {
    return [trimmed];
  }

  // Stage 1: Try splitting at clause boundaries (; : , — –) while keeping punctuation attached.
  const clauses: string[] = [];
  let start = 0;
  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i];
    if (ch === ';' || ch === ':' || ch === ',' || ch === '—' || ch === '–') {
      const next = trimmed[i + 1] ?? '';
      if (next && !/\s/.test(next) && ch !== '—' && ch !== '–') continue;
      const part = trimmed.slice(start, i + 1).trim();
      if (part) clauses.push(part);
      start = i + 1;
    }
  }
  const rest = trimmed.slice(start).trim();
  if (rest) clauses.push(rest);

  if (clauses.length > 1) {
    const packed: string[] = [];
    let current = '';
    for (const clause of clauses) {
      const candidate = current ? `${current} ${clause}` : clause;
      if (candidate.length <= maxChars && utf8ByteLength(candidate) <= maxBytes) {
        current = candidate;
      } else {
        if (current) packed.push(current);
        if (clause.length <= maxChars && utf8ByteLength(clause) <= maxBytes) {
          current = clause;
        } else {
          // Stage 2: Split oversized single clause on word boundaries
          packed.push(...splitByWords(clause, maxChars, maxBytes));
          current = '';
        }
      }
    }
    if (current) packed.push(current);
    return packed;
  }

  // Stage 2: No clause punctuation found — split cleanly on word boundaries.
  return splitByWords(trimmed, maxChars, maxBytes);
}

function splitByWords(text: string, maxChars: number, maxBytes: number): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];

  const parts: string[] = [];
  let current = '';
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length <= maxChars && utf8ByteLength(candidate) <= maxBytes) {
      current = candidate;
    } else {
      if (current) parts.push(current);
      // Even if a single unbroken token exceeds maxChars, keep it whole (never split mid-word)
      current = word;
    }
  }
  if (current) parts.push(current);
  return parts;
}

export interface ChunkTextOptions {
  firstChunkTargetChars?: number;
  firstChunkMaxBytes?: number;
  bodyChunkTargetChars?: number;
  bodyChunkMaxBytes?: number;
}

/**
 * Split arbitrarily long text into ordered, self-contained Uzbek TTS chunks.
 */
export function chunkTextForTts(
  rawText: string,
  options: ChunkTextOptions = {}
): TtsTextChunk[] {
  const firstChars = Math.min(
    options.firstChunkTargetChars ?? TTS_LIMITS.firstChunkTargetChars,
    TTS_LIMITS.hardMaxChunkChars
  );
  const firstBytes = Math.min(
    options.firstChunkMaxBytes ?? TTS_LIMITS.firstChunkMaxBytes,
    TTS_LIMITS.hardMaxChunkBytes
  );
  const bodyChars = Math.min(
    options.bodyChunkTargetChars ?? TTS_LIMITS.bodyChunkTargetChars,
    TTS_LIMITS.hardMaxChunkChars
  );
  const bodyBytes = Math.min(
    options.bodyChunkMaxBytes ?? TTS_LIMITS.bodyChunkMaxBytes,
    TTS_LIMITS.hardMaxChunkBytes
  );

  const normalizedInput = String(rawText || '').trim();
  if (!normalizedInput) return [];

  const paragraphs = splitParagraphs(normalizedInput);
  if (paragraphs.length === 0) return [];

  const chunks: TtsTextChunk[] = [];
  let cursor = 0;

  const pushChunk = (text: string, paragraphBreakAfter: boolean) => {
    const cleaned = text.trim();
    if (!cleaned) return;
    const charStart = cursor;
    const charEnd = cursor + cleaned.length;
    cursor = charEnd + 1;
    chunks.push({
      index: chunks.length,
      text: cleaned,
      charLength: cleaned.length,
      byteLength: utf8ByteLength(cleaned),
      charStart,
      charEnd,
      paragraphBreakAfter,
    });
  };

  for (let pIdx = 0; pIdx < paragraphs.length; pIdx++) {
    const paragraph = paragraphs[pIdx];
    const isLastParagraph = pIdx === paragraphs.length - 1;
    const sentences = splitIntoSentences(paragraph);
    let current = '';

    for (let sIdx = 0; sIdx < sentences.length; sIdx++) {
      const sentence = sentences[sIdx];
      const useFirstLimits = chunks.length === 0 && !current
        ? { chars: firstChars, bytes: firstBytes }
        : chunks.length === 0
          ? { chars: firstChars, bytes: firstBytes }
          : { chars: bodyChars, bytes: bodyBytes };

      const candidate = current ? `${current} ${sentence}` : sentence;
      if (
        candidate.length <= useFirstLimits.chars &&
        utf8ByteLength(candidate) <= useFirstLimits.bytes
      ) {
        current = candidate;
      } else {
        if (current) {
          pushChunk(current, false);
          current = '';
        }
        const nextLimits =
          chunks.length === 0
            ? { chars: firstChars, bytes: firstBytes }
            : { chars: bodyChars, bytes: bodyBytes };

        if (
          sentence.length <= nextLimits.chars &&
          utf8ByteLength(sentence) <= nextLimits.bytes
        ) {
          current = sentence;
        } else {
          const splitParts = splitLongSegment(sentence, nextLimits.chars, nextLimits.bytes);
          for (let k = 0; k < splitParts.length; k++) {
            const isLastPart = k === splitParts.length - 1;
            const isLastSentence = sIdx === sentences.length - 1;
            if (!isLastPart) {
              pushChunk(splitParts[k], false);
            } else if (isLastSentence) {
              current = splitParts[k];
            } else {
              current = splitParts[k];
            }
          }
        }
      }
    }

    if (current) {
      pushChunk(current, !isLastParagraph);
      current = '';
    }
  }

  return chunks;
}

/**
 * Adaptive fallback: split a single chunk roughly in half along a sentence,
 * clause, or word boundary when an upstream API rejects it as too large.
 */
export function splitChunkInHalf(text: string): [string, string] | null {
  const cleaned = text.trim();
  const words = cleaned.split(/\s+/).filter(Boolean);
  if (words.length < 2) return null;

  // Prefer splitting near the middle on a sentence end
  const sentences = splitIntoSentences(cleaned);
  if (sentences.length >= 2) {
    const mid = Math.floor(cleaned.length / 2);
    let bestIdx = 1;
    let bestDist = Infinity;
    let runningLen = 0;
    for (let i = 0; i < sentences.length - 1; i++) {
      runningLen += sentences[i].length + 1;
      const dist = Math.abs(runningLen - mid);
      if (dist < bestDist) {
        bestDist = dist;
        bestIdx = i + 1;
      }
    }
    const left = sentences.slice(0, bestIdx).join(' ').trim();
    const right = sentences.slice(bestIdx).join(' ').trim();
    if (left && right) return [left, right];
  }

  // Fallback: split near the middle on a clause punctuation or word boundary
  const halfChars = cleaned.length / 2;
  let bestSplit = -1;
  let bestScore = Infinity;
  let pos = 0;
  for (let i = 0; i < words.length - 1; i++) {
    pos += words[i].length;
    const endsWithClause = /[,;:—–]$/.test(words[i]);
    const dist = Math.abs(pos - halfChars);
    const score = endsWithClause ? dist * 0.45 : dist;
    if (score < bestScore) {
      bestScore = score;
      bestSplit = i + 1;
    }
    pos += 1;
  }

  if (bestSplit <= 0 || bestSplit >= words.length) {
    bestSplit = Math.floor(words.length / 2);
  }
  const left = words.slice(0, bestSplit).join(' ').trim();
  const right = words.slice(bestSplit).join(' ').trim();
  return left && right ? [left, right] : null;
}
