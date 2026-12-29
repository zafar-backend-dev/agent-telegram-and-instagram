import type { DashboardState } from '../types';

export const AVATAR_GALLERY = [
  {
    id: 'core',
    label: 'Obsidian yadro',
    query: 'dark geometric glass',
    url: '/src/assets/images/jarvis_bot_avatar_1798435434982.jpg',
  },
  {
    id: 'city',
    label: 'Tungi shahar',
    query: 'midnight city rain',
    url: '/src/assets/images/pexels_preview_city_1798435433851.jpg',
  },
  {
    id: 'workspace',
    label: 'Minimal ish stoli',
    query: 'dark desk setup',
    url: '/src/assets/images/pexels_preview_workspace_1798435434670.jpg',
  },
  {
    id: 'abstract',
    label: 'Shisha to‘lqin',
    query: 'dark liquid glass',
    url: '/src/assets/images/pexels_preview_abstract_1798435435873.jpg',
  },
];

export const MODEL_PRESETS = [
  'smart-coder',
  'omni/gpt-4o-mini',
  'omni/claude-3.7-sonnet',
  'omni/deepseek-r1',
  'omni/llama-3.3-70b',
  'gemini-helium',
];

export const GEMINI_MODEL_PRESETS = [
  'gemini-helium',
  'gemini-3.5-flash-lite',
  'gemini-4-neon',
];

export const PROMPT_TEMPLATES = [
  {
    id: 'assistant',
    name: 'Samimiy yordamchi',
    prompt:
      "Sen Agent — ko‘p kanalli AI yordamchisan (Telegram). O'zbek tilida tabiiy, qisqa va aniq javob ber. Keraksiz rasmiyatchiliksiz, foydalanuvchining ohangiga moslashib muloqot qil. Agar savol murakkab bo'lsa, bosqichma-bosqich tushuntir.",
  },
  {
    id: 'concise',
    name: 'Qisqa va lo‘nda',
    prompt:
      "Sen Agent. Har doim 1-3 jumlada, aniq va foydali javob qaytar. Emoji va ortiqcha kirish so'zlarini kam ishlat. Foydalanuvchi qaysi tilda yozsa, o'sha tilda javob ber.",
  },
  {
    id: 'dev',
    name: 'Dasturchi rejimi',
    prompt:
      "Sen tajribali senior dasturchi sifatida yordam berasan. TypeScript, Node.js, PostgreSQL, Telegram API va Linux savollariga amaliy kod misollari bilan javob ber. Xatolarni tushuntirganda sabab va yechimni alohida ko'rsat.",
  },
];

const EMPTY_HOURLY_ACTIVITY = [
  '00',
  '02',
  '04',
  '06',
  '08',
  '10',
  '12',
  '14',
  '16',
  '18',
  '20',
  '22',
].map((hour) => ({ hour, messages: 0, reactions: 0 }));

export const INITIAL_STATE: DashboardState = {
  status: {
    running: false,
    connectedAccount: '',
    phoneMasked: '',
    uptimeSeconds: 0,
    messagesToday: 0,
    messagesTotal: 0,
    reactionsToday: 0,
    reactionsTotal: 0,
    activeGroups: 0,
    avgResponseMs: 0,
    lastActivityAt: '—',
    hourlyActivity: EMPTY_HOURLY_ACTIVITY,
  },
  profile: {
    firstName: '',
    lastName: '',
    username: '',
    bio: '',
    autoAvatarEnabled: false,
    pexelsKeywords: [],
    changeIntervalMinutes: 60,
    currentAvatarUrl: AVATAR_GALLERY[0].url,
    lastChangedAt: '—',
    rotationStyle: 'random',
  },
  ai: {
    omniRouteUrl: '',
    apiKey: '',
    modelName: 'smart-coder',
    systemPrompt: PROMPT_TEMPLATES[0].prompt,
    temperature: 0.7,
    maxTokens: 1024,
    contextWindow: 12,
    typingSimulation: true,
  },
  reactions: {
    enabled: false,
    globalDelaySeconds: 2,
    cooldownSeconds: 8,
    quietHoursEnabled: false,
    quietStart: '01:00',
    quietEnd: '07:00',
    rules: [],
  },
  groups: {
    enabled: true,
    defaultMentionRule: 'mention_or_reply',
    triggerKeywords: [],
    ignoreBots: true,
    maxReplyPerMinute: 6,
    groups: [],
  },
  media: [
    {
      key: 'image',
      title: 'Rasm',
      description: 'Skrinshot, hujjat, mem va fotosuratlardagi matn hamda mazmunni tahlil qiladi.',
      enabled: true,
      autoTranscribeOrDescribe: true,
      maxSizeMb: 12,
      engine: 'Vision OCR + Tavsif',
      processedCount: 0,
    },
    {
      key: 'gif',
      title: 'GIF animatsiya',
      description: 'Asosiy kadrlarni ajratib olib, hissiyot va kontekstni tushunib javob beradi.',
      enabled: true,
      autoTranscribeOrDescribe: true,
      maxSizeMb: 10,
      maxDurationSec: 15,
      engine: 'Keyframe Analyzer',
      processedCount: 0,
    },
    {
      key: 'sticker',
      title: 'Stiker',
      description: 'Statik va animatsion stikerlardagi emoji, yozuv va kayfiyatni aniqlaydi.',
      enabled: true,
      autoTranscribeOrDescribe: false,
      maxSizeMb: 5,
      engine: 'Emoji + Sticker Vision',
      processedCount: 0,
    },
    {
      key: 'voice',
      title: 'Ovozli xabar',
      description: 'O‘zbek, rus va ingliz tilidagi ovozli xabarlarni matnga aylantirib javob tayyorlaydi.',
      enabled: true,
      autoTranscribeOrDescribe: true,
      maxSizeMb: 18,
      maxDurationSec: 180,
      engine: 'Speech-to-Text',
      processedCount: 0,
    },
    {
      key: 'video',
      title: 'Video va yumaloq xabar',
      description: 'Videodan audio trek va muhim kadrlarni olib qisqa xulosa chiqaradi.',
      enabled: false,
      autoTranscribeOrDescribe: true,
      maxSizeMb: 25,
      maxDurationSec: 120,
      engine: 'Audio + Frame Pipeline',
      processedCount: 0,
    },
  ],
  conversations: [],
  reactionMemory: [],
  logs: [],
};
