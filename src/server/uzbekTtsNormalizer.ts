/**
 * Uzbek (Latin) Phonetic & Text Normalizer for Neural Text-to-Speech.
 *
 * Goals:
 * - Unify all apostrophe variants for Oʻ, Gʻ, and tutuq belgisi (ʼ) without altering meaning.
 * - Convert numbers, ordinals, dates, times, percentages, currency, phone numbers, URLs,
 *   and emails into natural spoken Uzbek.
 * - Preserve English/Russian technical loanwords cleanly instead of corrupting them.
 * - Generate prosody & native Tashkent Uzbek phonetic guidance for Gemini 3.8 TTS.
 */

export type UzbekAgentId = 'commander' | 'analyst' | 'scout' | 'sentinel';

const ONES = ['', 'bir', 'ikki', 'uch', 'toʻrt', 'besh', 'olti', 'yetti', 'sakkiz', 'toʻqqiz'];
const TENS = ['', 'oʻn', 'yigirma', 'oʻttiz', 'qirq', 'ellik', 'oltmish', 'yetmish', 'sakson', 'toʻqson'];

const UZBEK_MONTHS =
  'yanvar|fevral|mart|aprel|may|iyun|iyul|avgust|sentabr|sentyabr|oktabr|oktyabr|noyabr|dekabr';

function convertBelowThousand(n: number): string {
  const parts: string[] = [];
  const hundreds = Math.floor(n / 100);
  const rem = n % 100;
  if (hundreds > 0) {
    parts.push(hundreds === 1 ? 'yuz' : `${ONES[hundreds]} yuz`);
  }
  const tens = Math.floor(rem / 10);
  const ones = rem % 10;
  if (tens > 0) parts.push(TENS[tens]);
  if (ones > 0) parts.push(ONES[ones]);
  return parts.join(' ');
}

export function numberToUzbekWords(raw: number): string {
  if (!Number.isFinite(raw)) return String(raw);
  if (raw < 0) return `minus ${numberToUzbekWords(Math.abs(raw))}`;
  const n = Math.floor(raw);
  if (n === 0) return 'nol';
  if (n > 999_999_999_999) return String(n).split('').join(' ');

  const scales: Array<{ value: number; label: string }> = [
    { value: 1_000_000_000, label: 'milliard' },
    { value: 1_000_000, label: 'million' },
    { value: 1_000, label: 'ming' },
  ];

  const parts: string[] = [];
  let remaining = n;
  for (const scale of scales) {
    if (remaining >= scale.value) {
      const chunk = Math.floor(remaining / scale.value);
      remaining %= scale.value;
      if (chunk === 1 && scale.value === 1_000 && parts.length === 0) {
        parts.push('ming');
      } else {
        parts.push(`${convertBelowThousand(chunk)} ${scale.label}`);
      }
    }
  }
  if (remaining > 0) {
    parts.push(convertBelowThousand(remaining));
  }
  return parts.join(' ').trim();
}

export function numberToUzbekOrdinal(raw: number): string {
  const words = numberToUzbekWords(raw);
  if (!words) return '';
  // Uzbek ordinal harmony: vowel-ending words take "-nchi", consonant-ending take "-inchi"
  const lastChar = words[words.length - 1];
  if (/[aeiouAEIOU]/.test(lastChar)) {
    return `${words}nchi`;
  }
  return `${words}inchi`;
}

function normalizeApostrophes(input: string): string {
  let text = input;
  // Convert O'/o'/O‘/o‘/Oʻ/oʻ and G'/g'/G‘/g‘/Gʻ/gʻ to official Uzbek U+02BB (ʻ)
  const anyApos = `['‘’ʻʼ′\`]`;
  text = text.replace(new RegExp(`O${anyApos}`, 'g'), 'Oʻ');
  text = text.replace(new RegExp(`o${anyApos}`, 'g'), 'oʻ');
  text = text.replace(new RegExp(`G${anyApos}`, 'g'), 'Gʻ');
  text = text.replace(new RegExp(`g${anyApos}`, 'g'), 'gʻ');
  // Remaining inter-letter glottal stops (tutuq belgisi) -> U+02BC (ʼ), never touching U+02BB
  const nonOkinaApos = `['‘’ʼ′\`]`;
  text = text.replace(new RegExp(`([A-Za-z])${nonOkinaApos}([A-Za-z])`, 'g'), '$1ʼ$2');
  return text;
}

function normalizePhoneNumber(match: string): string {
  const digitsOnly = match.replace(/\D/g, '');
  if (digitsOnly.length < 7) return match;
  if (digitsOnly.startsWith('998') && digitsOnly.length === 12) {
    const code = digitsOnly.slice(3, 5);
    const p1 = digitsOnly.slice(5, 8);
    const p2 = digitsOnly.slice(8, 10);
    const p3 = digitsOnly.slice(10, 12);
    return `plyus toʻqqiz toʻqqiz sakkiz, ${numberToUzbekWords(Number(code))}, ${numberToUzbekWords(
      Number(p1)
    )}, ${numberToUzbekWords(Number(p2))}, ${numberToUzbekWords(Number(p3))}`;
  }
  return digitsOnly
    .split('')
    .map((d) => numberToUzbekWords(Number(d)))
    .join(' ');
}

function stripMarkdownAndNoise(input: string): string {
  let text = input;
  // Replace fenced code blocks with concise spoken label
  text = text.replace(/```[\s\S]*?```/g, ', kod bloki keltirilgan, ');
  // Remove inline backticks while preserving the term inside
  text = text.replace(/`([^`]+)`/g, '$1');
  // Convert markdown links [label](url) -> label
  text = text.replace(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g, '$1');
  // Strip heading hashes, bold/italic markers, blockquote symbols
  text = text.replace(/^\s{0,3}#{1,6}\s+/gm, '');
  text = text.replace(/\*\*([^*]+)\*\*/g, '$1');
  text = text.replace(/\*([^*]+)\*/g, '$1');
  text = text.replace(/__([^_]+)__/g, '$1');
  text = text.replace(/~~([^~]+)~~/g, '$1');
  text = text.replace(/^\s*[-*•]\s+/gm, '');
  text = text.replace(/^\s*>\s?/gm, '');
  // Replace checklist boxes
  text = text.replace(/[✅☑✔]/g, '');
  text = text.replace(/[❌⚠ℹ️🔴🟢🟡🟣📊📈📉🔍🛡️🚀✨💡🤖🔥❤️👍]/g, '');
  // Strip remaining emoji symbols that confuse TTS
  text = text.replace(/[\u{1F300}-\u{1FAFF}]/gu, '');
  return text;
}

export function normalizeUzbekForTts(
  rawText: string,
  options: { preserveParagraphs?: boolean; maxLength?: number } = {}
): string {
  let text = stripMarkdownAndNoise(String(rawText || ''));
  text = normalizeApostrophes(text);

  // Emails -> spoken Uzbek
  text = text.replace(
    /\b([A-Za-z0-9._%+-]+)@([A-Za-z0-9.-]+\.[A-Za-z]{2,})\b/g,
    (_m, user: string, domain: string) =>
      `${user.replace(/\./g, ' nuqta ')} kuchukcha ${domain.replace(/\./g, ' nuqta ')}`
  );

  // URLs -> concise spoken domain
  text = text.replace(/https?:\/\/(?:www\.)?([A-Za-z0-9.-]+)(?:\/\S*)?/gi, (_m, host: string) => {
    return `${host.replace(/\./g, ' nuqta ')} sayti`;
  });

  // Phone numbers (+998 90 123 45 67)
  text = text.replace(/\+998[\s\-()]?\d{2}[\s\-()]?\d{3}[\s\-()]?\d{2}[\s\-()]?\d{2}/g, (m) =>
    normalizePhoneNumber(m)
  );

  // Dates: "29-dekabr" -> "yigirma toʻqqizinchi dekabr"
  text = text.replace(
    new RegExp(`\\b(\\d{1,2})\\s*-\\s*(${UZBEK_MONTHS})\\b`, 'gi'),
    (_m, dayStr: string, month: string) => {
      const d = Number(dayStr);
      if (d >= 1 && d <= 31) {
        return `${numberToUzbekOrdinal(d)} ${month.toLowerCase()}`;
      }
      return `${dayStr} ${month}`;
    }
  );

  // Full numeric dates: "15.05.2026" -> "oʻn beshinchi may, ikki ming yigirma olti"
  const monthNames = [
    '',
    'yanvar',
    'fevral',
    'mart',
    'aprel',
    'may',
    'iyun',
    'iyul',
    'avgust',
    'sentabr',
    'oktabr',
    'noyabr',
    'dekabr',
  ];
  text = text.replace(/\b(\d{1,2})[./](\d{1,2})[./](\d{4})\b/g, (_m, dStr: string, mStr: string, yStr: string) => {
    const d = Number(dStr);
    const mo = Number(mStr);
    const y = Number(yStr);
    if (d >= 1 && d <= 31 && mo >= 1 && mo <= 12 && y >= 1000 && y <= 2999) {
      return `${numberToUzbekOrdinal(d)} ${monthNames[mo]}, ${numberToUzbekWords(y)}`;
    }
    return _m;
  });

  // Years: "2026-yil" -> "ikki ming yigirma oltinchi yil"
  text = text.replace(/\b(\d{4})\s*-\s*yil\b/gi, (_m, yearStr: string) => {
    const y = Number(yearStr);
    if (y >= 1000 && y <= 2999) {
      return `${numberToUzbekOrdinal(y)} yil`;
    }
    return `${yearStr} yil`;
  });

  // Temperatures: "+8°C" / "-5°C" / "22 °C"
  text = text.replace(/([+-])?\s*(\d{1,2})\s*°\s*C\b/gi, (_m, sign: string | undefined, numStr: string) => {
    const prefix = sign === '+' ? 'plyus ' : sign === '-' ? 'minus ' : '';
    return `${prefix}${numberToUzbekWords(Number(numStr))} gradus`;
  });

  // Generic Uzbek ordinal: "1-qadam", "2-boʻlim"
  text = text.replace(/\b(\d{1,4})-([a-zA-Zʻʼ]{2,})/g, (_m, numStr: string, suffix: string) => {
    const num = Number(numStr);
    if (num >= 1 && num <= 9999) {
      return `${numberToUzbekOrdinal(num)} ${suffix}`;
    }
    return `${numStr} ${suffix}`;
  });

  // Times: "10:30" -> "oʻn yarim" ("10:30 da" -> "oʻn yarimda"), "14:00" -> "soat oʻn toʻrt"
  text = text.replace(/\b(\d{1,2}):(\d{2})(\s+da)?\b/gi, (_m, hStr: string, mStr: string, daSuffix?: string) => {
    const h = Number(hStr);
    const min = Number(mStr);
    if (h < 0 || h > 23 || min < 0 || min > 59) return _m;
    const da = daSuffix ? 'da' : '';
    if (min === 0) return `soat ${numberToUzbekWords(h)}${da}`;
    if (min === 30) return `${numberToUzbekWords(h)} yarim${da}`;
    const minWords = min < 10 ? `nol ${numberToUzbekWords(min)}` : numberToUzbekWords(min);
    return `${numberToUzbekWords(h)} ${minWords}${da}`;
  });

  // Currency with space- or comma-separated thousands: "1,250,000 so‘m" / "100 000 so‘m"
  text = text.replace(
    /\b(\d{1,3}(?:[,\s\u00A0]\d{3})+|\d+)\s*(soʻm|som|UZS)\b/gi,
    (_m, numStr: string) => `${numberToUzbekWords(Number(numStr.replace(/[,\s\u00A0]/g, '')))} soʻm`
  );

  // Dollar currency: "$250", "$1,250.50" or "250 USD"
  text = text.replace(/\$\s*(\d{1,3}(?:[,\s]\d{3})+|\d+)(?:\.(\d{1,2}))?/g, (_m, intStr: string, decStr?: string) => {
    const intWords = numberToUzbekWords(Number(intStr.replace(/[,\s]/g, '')));
    if (decStr) {
      return `${intWords} butun ${numberToUzbekWords(Number(decStr))} dollar`;
    }
    return `${intWords} dollar`;
  });
  text = text.replace(/\b(\d{1,3}(?:[,\s]\d{3})+|\d+)\s*USD\b/gi, (_m, numStr: string) => {
    return `${numberToUzbekWords(Number(numStr.replace(/[,\s]/g, '')))} dollar`;
  });

  // Signed & plain percentages: "+14.8%" -> "plyus oʻn toʻrt butun sakkiz foiz", "50%" -> "ellik foiz"
  text = text.replace(/([+-])?\s*\b(\d+(?:[.,]\d+)?)\s*%/g, (_m, sign: string | undefined, numStr: string) => {
    const prefix = sign === '+' ? 'plyus ' : sign === '-' ? 'minus ' : '';
    const normalized = numStr.replace(',', '.');
    if (normalized.includes('.')) {
      const [intP, decP] = normalized.split('.');
      return `${prefix}${numberToUzbekWords(Number(intP))} butun ${numberToUzbekWords(Number(decP))} foiz`;
    }
    return `${prefix}${numberToUzbekWords(Number(normalized))} foiz`;
  });

  // Multipliers for analytics KPIs: "2x" -> "ikki baravar", "3.5x" -> "uch butun besh baravar"
  text = text.replace(/\b(\d+(?:[.,]\d+)?)\s*[x×]\b/gi, (_m, numStr: string) => {
    const normalized = numStr.replace(',', '.');
    if (normalized.includes('.')) {
      const [intP, decP] = normalized.split('.');
      return `${numberToUzbekWords(Number(intP))} butun ${numberToUzbekWords(Number(decP))} baravar`;
    }
    return `${numberToUzbekWords(Number(normalized))} baravar`;
  });

  // Comma-separated thousands integers: "1,250,000" -> "bir million ikki yuz ellik ming"
  text = text.replace(/\b\d{1,3}(?:,\d{3})+\b/g, (m) =>
    numberToUzbekWords(Number(m.replace(/,/g, '')))
  );

  // Spaced thousands integers: "100 000" -> "yuz ming"
  text = text.replace(/\b\d{1,3}(?:[\s\u00A0]\d{3})+\b/g, (m) =>
    numberToUzbekWords(Number(m.replace(/[\s\u00A0]/g, '')))
  );

  // Decimal numbers: "3.14", "0.125", or "2,5"
  text = text.replace(/\b(\d+)[.,](\d{1,4})\b/g, (_m, intP: string, decP: string) => {
    return `${numberToUzbekWords(Number(intP))} butun ${numberToUzbekWords(Number(decP))}`;
  });

  // Standalone integers: "0" -> "nol", "25" -> "yigirma besh", "2026" -> "ikki ming yigirma olti"
  text = text.replace(/\b\d{1,9}\b/g, (m) => numberToUzbekWords(Number(m)));

  // Normalize dashes for natural pause cadence
  text = text.replace(/\s*[—–]\s*/g, ', ');

  if (options.preserveParagraphs) {
    text = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    text = text.replace(/[ \t]*\n{2,}[ \t]*/g, '\n\n');
    text = text.replace(/[ \t]*\n[ \t]*/g, ' ');
    text = text.replace(/([.!?])\s*\./g, '$1');
    text = text.replace(/[ \t]+([,.!?;:])/g, '$1');
    text = text.replace(/,\s*,+/g, ',');
    text = text.replace(/[ \t]{2,}/g, ' ').trim();
  } else {
    // Normalize line breaks into sentence pauses
    text = text.replace(/\n{2,}/g, '. ');
    text = text.replace(/\n/g, '. ');
    text = text.replace(/([.!?])\s*\./g, '$1');
    text = text.replace(/\s+([,.!?;:])/g, '$1');
    text = text.replace(/,\s*,+/g, ',');
    text = text.replace(/\s{2,}/g, ' ').trim();
  }

  // Only trim when caller explicitly sets a maxLength (long texts are chunked instead).
  if (options.maxLength && options.maxLength > 0 && text.length > options.maxLength) {
    const cut = text.slice(0, options.maxLength);
    const lastEnd = Math.max(cut.lastIndexOf('.'), cut.lastIndexOf('!'), cut.lastIndexOf('?'));
    text = lastEnd > options.maxLength * 0.35 ? cut.slice(0, lastEnd + 1) : `${cut}...`;
  }

  // Re-run apostrophe canonicalization in case any replacement introduced straight quotes
  return normalizeApostrophes(text);
}

/**
 * Builds elite native Uzbek phonetic, character, and prosodic style instructions for Gemini 3.8 TTS.
 */
export function buildUzbekSpeechStyle(text: string, agentId: UzbekAgentId): string {
  const personaTone: Record<UzbekAgentId, string> = {
    commander:
      'warm, pleasant, intelligent, confident, calm, respectful, deep and moderately resonant naturally masculine voice of a highly educated Uzbek male executive director in a premium corporate office',
    scout:
      'warm, capable, naturally masculine, confident yet approachable educated Uzbek male marketing specialist voice, friendly without sounding overly cheerful',
    analyst:
      'a 20-year-old native Uzbek young woman (yigirma yoshli oʻzbek qiz) — youthful, light, soft, warm, polite, lively, modern, confident, and articulate female business analyst voice; naturally youthful energy without sounding childish, overly high-pitched, heavy, or older; speaking at a balanced medium 1.0x pace (neither too fast nor too slow)',
    sentinel:
      'composed, crisp, calm, confident, trustworthy, naturally masculine educated native Uzbek male software engineer voice',
  };

  const hasGreeting = /assalomu alaykum|xush kelibsiz|yaxshimisiz|labbay|salom/i.test(text);
  const hasQuestion = /\?/.test(text);
  const hasConfirm = /albatta|xoʻp boʻladi|tushundim|tekshirib chiqaman|bajaraman/i.test(text);
  const hasReport = /hisobot|tayyor|natija|bajarildi|statistika|tahlil/i.test(text);
  const hasWarning = /diqqat|xatolik|muammo|ogohlantirish|kechikish|tugadi|xavf/i.test(text);
  const hasSuccess = /tabriklayman|muvaffaqiyatli|ajoyib|aʼlo|zoʻr|oshdi/i.test(text);

  const emotionCues: string[] = [];
  if (hasGreeting) emotionCues.push('Greeting: warm, calm and genuinely respectful');
  if (hasReport) emotionCues.push('Reporting: confident, clear and composed');
  if (hasConfirm) emotionCues.push('Confirming tasks: professional, concise and reassuring');
  if (hasWarning) emotionCues.push('Warning: serious, focused and attentive');
  if (hasSuccess) emotionCues.push('Success: naturally pleased without exaggerated enthusiasm');
  if (hasQuestion) emotionCues.push('Asking questions: polite, curious with natural rising Uzbek interrogative intonation');
  if (emotionCues.length === 0) {
    emotionCues.push('Explaining: calm, intelligent, natural conversational cadence with realistic variation, never monotone');
  }

  return [
    'You are a professional native Uzbek speaker and an elite-quality voice actor for an advanced AI virtual office assistant.',
    'YOUR PRIMARY LANGUAGE IS PURE, STANDARD UZBEK (OʻZBEK TILI), using the Latin alphabet and authentic Uzbek pronunciation.',
    'Speak with a completely natural native Uzbek accent like an educated native Uzbek speaker from Uzbekistan using modern standard literary Uzbek (native urban Tashkent Uzbek accent).',
    'STRICT REQUIREMENTS: Never sound Russian. Never sound Turkish. Never use an English accent. Never mix foreign pronunciation patterns into Uzbek words. Never pronounce Uzbek words using Russian phonetics. Never use artificial or robotic pronunciation. Do not exaggerate regional dialects.',
    'Pay special attention to these Uzbek letters and sounds: Oʻ, Gʻ, Q, X, H, SH, CH, NG. Clearly distinguish Q from K, X from H, O from Oʻ, and G from Gʻ.',
    'Use authentic Uzbek vowel and consonant articulation, correct word stress, natural sentence rhythm, connected speech, smooth word transitions, natural breathing patterns and realistic pauses.',
    'Avoid excessively slow or excessively fast speech, monotonous delivery, artificial enthusiasm, exaggerated dramatic acting, submissive theatrical tone or mechanical sentence endings.',
    'Communicate respectfully and professionally as if speaking face-to-face with the company owner (xoʻjayin).',
    'Do not translate, paraphrase or omit words. Do not read punctuation marks aloud. Read numbers, dates, abbreviations and technical terms naturally in Uzbek.',
    'The highest priority is authentic Uzbek pronunciation, natural intonation, clear articulation and human-like speech.',
    `Voice character: ${personaTone[agentId]}.`,
    `Situational emotional expression: ${emotionCues.join('; ')}.`,
  ].join(' ');
}
