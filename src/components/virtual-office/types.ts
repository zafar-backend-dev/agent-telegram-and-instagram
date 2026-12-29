import javlonAvatar from '../../assets/images/real_javlon_director_1798549408801.jpg';
import madinaAvatar from '../../assets/images/real_madina_analyst_1798549409015.jpg';
import sardorAvatar from '../../assets/images/real_sardor_developer_1798549407693.jpg';
import azizAvatar from '../../assets/images/real_aziz_marketing_1798549409270.jpg';
import type { AgentPersonaId } from '../../types';

export type SupportedLang = 'uz' | 'tr' | 'ru' | 'en';

export type EmployeeStatusKind = 'working' | 'computer' | 'waiting';

export type EmployeeActivity =
  | 'typing'
  | 'reading'
  | 'thinking'
  | 'drinking'
  | 'looking_around'
  | 'posture'
  | 'walking'
  | 'talking_colleague'
  | 'listening'
  | 'speaking';

export type EmployeeIconKind = 'wave' | 'monitor' | 'code' | 'megaphone';

export type EmployeeOutfitKind = 'suit' | 'blouse' | 'hoodie' | 'shirt';

export interface VirtualEmployee {
  id: string;
  personaId: AgentPersonaId;
  name: string;
  role: string;
  statusKind: EmployeeStatusKind;
  statusLabel: string;
  iconKind: EmployeeIconKind;
  avatar: string;
  personality: string;
  systemPrompt: string;
  voiceName: 'Charon' | 'Kore' | 'Puck' | 'Zephyr' | 'Fenrir';
  voicePitch: number;
  voiceRate: number;
  gender: 'male' | 'female';
  outfit: EmployeeOutfitKind;
  outfitColor: string;
  accentColor: string;
  hairColor: string;
  skinColor: string;
  hasGlasses?: boolean;
  screenTheme: 'executive' | 'analytics' | 'code' | 'marketing';
  /** Workstation position & facing inside 3D office */
  seatPos: [number, number, number];
  /** Yaw in radians for the desk/chair facing the monitors (0 = facing -Z) */
  deskYaw: number;
  /** Optional default resting gaze toward boss/camera */
  defaultLookAtBoss?: boolean;
  /** Real 3D character model URL (.fbx or .glb/.gltf) */
  glbUrl?: string;
  /** Target real-world height in meters (default ~1.75m) */
  modelHeight?: number;
  /** Preferred default resting animation role */
  defaultActivity?: 'idle' | 'typing' | 'talking';
  /** Only Javlon actively handles Telegram messages for now */
  telegramActive?: boolean;
  memory: string[];
}

export type EmployeePosture = 'seated' | 'standing' | 'walking_to_boss' | 'returning';

export interface OfficeTask {
  id: string;
  title: string;
  completed: boolean;
  assigneeId: string;
  priority: 'high' | 'medium' | 'low';
  dueLabel: string;
  createdAt: string;
}

export interface OfficeChatMessage {
  id: string;
  cursorId?: number;
  employeeId: string;
  role: 'user' | 'assistant';
  text: string;
  timestamp: string;
  source?: 'voice' | 'text' | 'team';
  isError?: boolean;
}

export interface ColleagueDialogue {
  id: string;
  fromId: string;
  toId: string;
  text: string;
  timestamp: string;
}

export interface OfficeNotification {
  id: string;
  title: string;
  detail: string;
  timestamp: string;
  read: boolean;
  tone: 'info' | 'success' | 'warning';
}

export interface OfficeSettings {
  language: SupportedLang;
  city: string;
  fpsTarget: 30 | 60;
  lowQuality: boolean;
  ttsEngine: 'gemini' | 'off';
  autoSpeakReply: boolean;
  officeActive: boolean;
  visualMode: 'photoreal' | 'threejs';
}

function detectLowPowerDevice(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const isNarrow = window.innerWidth < 900;
    const cores = navigator.hardwareConcurrency || 4;
    const mem = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
    return isNarrow || cores <= 4 || (typeof mem === 'number' && mem <= 4);
  } catch {
    return false;
  }
}

export const INITIAL_EMPLOYEES: VirtualEmployee[] = [
  {
    id: 'javlon',
    personaId: 'commander',
    name: 'Javlon',
    role: 'Rahbar',
    statusKind: 'working',
    statusLabel: 'Faol',
    iconKind: 'wave',
    avatar: javlonAvatar,
    personality:
      'Ishonchli, vazmin, strategik fikrlaydigan boshqaruvchi. Qisqa, aniq va hurmat bilan javob beradi.',
    systemPrompt:
      'Sen AGENT kompaniyasining direktori Javlonsan. Foydalanuvchi — kompaniya egasi (Xo‘jayin). Har doim hurmat bilan "Xo‘jayin" deb murojaat qil, jamoa holati, bugungi vazifalar va strategik rejalar haqida qisqa va aniq sof o‘zbek tilida javob ber.',
    voiceName: 'Charon',
    voicePitch: 0.96,
    voiceRate: 1.0,
    gender: 'male',
    outfit: 'suit',
    outfitColor: '#1f304d',
    accentColor: '#93c5fd',
    hairColor: '#1b1715',
    skinColor: '#e0b394',
    hasGlasses: false,
    screenTheme: 'executive',
    seatPos: [0.65, 0, 1.35],
    deskYaw: 0.08,
    defaultLookAtBoss: true,
    glbUrl: '/agents/agent-javlon.fbx',
    modelHeight: 1.76,
    defaultActivity: 'idle',
    telegramActive: true,
    memory: ['Telegram xabarlariga to‘liq javob beruvchi faol agent', 'Haftalik sprint nazoratda'],
  },
  {
    id: 'madina',
    personaId: 'analyst',
    name: 'Madina',
    role: 'Analitik',
    statusKind: 'waiting',
    statusLabel: 'Passiv (ofisda)',
    iconKind: 'monitor',
    avatar: madinaAvatar,
    personality:
      'Ziyrak, sinchkov, raqamlar va ma’lumotlar bilan aniq ishlaydigan biznes tahlilchi.',
    systemPrompt:
      'Sen AGENT kompaniyasining biznes analitigi Madinasan. Foydalanuvchi — kompaniya egasi (Xo‘jayin). Ma’lumotlar, statistika, konversiya va hisobotlar bo‘yicha aniq va lo‘nda sof o‘zbek tilida javob ber.',
    voiceName: 'Zephyr',
    voicePitch: 1.0,
    voiceRate: 1.0,
    gender: 'female',
    outfit: 'blouse',
    outfitColor: '#eae6de',
    accentColor: '#6b7a8c',
    hairColor: '#231a16',
    skinColor: '#e6bfa2',
    hasGlasses: false,
    screenTheme: 'analytics',
    seatPos: [-1.45, 0, -1.65],
    deskYaw: -0.06,
    glbUrl: '/agents/agent-madina.glb',
    modelHeight: 1.71,
    defaultActivity: 'typing',
    telegramActive: false,
    memory: ['Hozircha ofisda o‘z stolida ishlamoqda'],
  },
  {
    id: 'sardor',
    personaId: 'sentinel',
    name: 'Sardor',
    role: 'Dasturchi',
    statusKind: 'waiting',
    statusLabel: 'Passiv (ofisda)',
    iconKind: 'code',
    avatar: sardorAvatar,
    personality:
      'Texnik jihatdan chuqur bilimga ega, xotirjam va yechimga yo‘naltirilgan dasturchi.',
    systemPrompt:
      'Sen AGENT kompaniyasining senior dasturchisi Sardorsan. Foydalanuvchi — kompaniya egasi (Xo‘jayin). Backend, frontend, API, xavfsizlik va server holati haqida amaliy va lo‘nda sof o‘zbek tilida javob ber.',
    voiceName: 'Fenrir',
    voicePitch: 0.9,
    voiceRate: 1.02,
    gender: 'male',
    outfit: 'hoodie',
    outfitColor: '#2f343d',
    accentColor: '#e2e8f0',
    hairColor: '#1a1919',
    skinColor: '#deb292',
    hasGlasses: true,
    screenTheme: 'code',
    seatPos: [-2.25, 0, 1.55],
    deskYaw: -0.18,
    glbUrl: '/agents/agent-sardor.glb',
    modelHeight: 1.76,
    defaultActivity: 'typing',
    telegramActive: false,
    memory: ['Hozircha ofisda o‘z stolida ishlamoqda'],
  },
  {
    id: 'aziz',
    personaId: 'scout',
    name: 'Aziz',
    role: 'Marketing',
    statusKind: 'waiting',
    statusLabel: 'Passiv (ofisda)',
    iconKind: 'megaphone',
    avatar: azizAvatar,
    personality:
      'Kreativ, g‘oyalarga boy, ijtimoiy tarmoqlar va brend o‘sishi bo‘yicha mutaxassis.',
    systemPrompt:
      'Sen AGENT kompaniyasining marketing mutaxassisi Azizsan. Foydalanuvchi — kompaniya egasi (Xo‘jayin). Kampaniyalar, reklama strategiyasi, ijtimoiy tarmoqlar va brend o‘sishi haqida jonli va qisqa sof o‘zbek tilida javob ber.',
    voiceName: 'Puck',
    voicePitch: 1.02,
    voiceRate: 1.04,
    gender: 'male',
    outfit: 'shirt',
    outfitColor: '#5c2635',
    accentColor: '#d1d5db',
    hairColor: '#1d1816',
    skinColor: '#dfb08f',
    hasGlasses: false,
    screenTheme: 'marketing',
    seatPos: [2.65, 0, -1.55],
    deskYaw: 0.14,
    glbUrl: '/agents/agent-aziz.glb',
    modelHeight: 1.75,
    defaultActivity: 'talking',
    telegramActive: false,
    memory: ['Hozircha ofisda o‘z stolida ishlamoqda'],
  },
];

export const INITIAL_TASKS: OfficeTask[] = [
  {
    id: 'task-1',
    title: 'Telegram xabarlariga javob berish',
    completed: false,
    assigneeId: 'javlon',
    priority: 'high',
    dueLabel: 'Faol',
    createdAt: '09:00',
  },
];

export const INITIAL_NOTIFICATIONS: OfficeNotification[] = [
  {
    id: 'notif-1',
    title: 'Sayt API tekshirildi',
    detail: 'Sardor asosiy API endpointlar barqaror ishlayotganini tasdiqladi.',
    timestamp: '15:18',
    read: false,
    tone: 'success',
  },
  {
    id: 'notif-2',
    title: 'Yangi vazifa kutilmoqda',
    detail: 'Marketing kampaniyasi va kunlik hisobot tasdiqlash uchun tayyor.',
    timestamp: '15:24',
    read: false,
    tone: 'warning',
  },
];

export const INITIAL_COLLOQUIES: ColleagueDialogue[] = [
  {
    id: 'col-1',
    fromId: 'javlon',
    toId: 'sardor',
    text: 'Sardor, sayt API holatini tekshirib chiq.',
    timestamp: '15:10',
  },
  {
    id: 'col-2',
    fromId: 'sardor',
    toId: 'javlon',
    text: 'Xo‘p, tekshiryapman. Asosiy marshrutlar barqaror, faqat token yangilashni sinab ko‘ryapman.',
    timestamp: '15:14',
  },
  {
    id: 'col-3',
    fromId: 'madina',
    toId: 'aziz',
    text: 'Aziz, oxirgi kampaniya bo‘yicha konversiya raqamlari 14% o‘sdi.',
    timestamp: '15:21',
  },
];

export const DEFAULT_SETTINGS: OfficeSettings = {
  language: 'uz',
  city: 'Toshkent',
  fpsTarget: 30,
  lowQuality: detectLowPowerDevice(),
  ttsEngine: 'gemini',
  autoSpeakReply: true,
  officeActive: true,
  visualMode: 'threejs',
};

export const EXTRA_SEAT_SLOTS: Array<{ pos: [number, number, number]; yaw: number }> = [
  { pos: [-4.2, 0, -1.65], yaw: -0.25 },
  { pos: [4.35, 0, 1.55], yaw: 0.35 },
  { pos: [-4.4, 0, 1.55], yaw: -0.35 },
  { pos: [0.8, 0, -3.5], yaw: 0 },
  { pos: [-0.9, 0, -3.5], yaw: 0 },
  { pos: [4.55, 0, -1.65], yaw: 0.28 },
];

export const GREETING_BY_LANG: Record<SupportedLang, { title: string; subtitle: string; spoken: string }> = {
  uz: {
    title: 'Labbay, xo‘jayin!',
    subtitle: 'Sizni eshitaman...',
    spoken: 'Labbay, xo‘jayin! Sizni eshitaman.',
  },
  tr: {
    title: 'Efendim, patron!',
    subtitle: 'Sizi dinliyorum...',
    spoken: 'Efendim, patron! Sizi dinliyorum.',
  },
  ru: {
    title: 'Слушаю вас, босс!',
    subtitle: 'Я вас слушаю...',
    spoken: 'Слушаю вас, босс! Чем могу помочь?',
  },
  en: {
    title: 'Yes, boss!',
    subtitle: 'I am listening...',
    spoken: 'Yes, boss! I am listening.',
  },
};

export const UZBEK_MONTHS = [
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

export const UZBEK_WEEKDAYS = [
  'Yakshanba',
  'Dushanba',
  'Seshanba',
  'Chorshanba',
  'Payshanba',
  'Juma',
  'Shanba',
];

export function formatOfficeTime(date: Date): string {
  return date.toLocaleTimeString('uz-UZ', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

export function formatOfficeDate(date: Date): { dateLine: string; weekday: string } {
  return {
    dateLine: `${date.getDate()}-${UZBEK_MONTHS[date.getMonth()]}, ${date.getFullYear()}`,
    weekday: UZBEK_WEEKDAYS[date.getDay()],
  };
}

export function buildLocalGreetingReply(
  employee: VirtualEmployee,
  tasks: OfficeTask[],
  employees: VirtualEmployee[],
  lang: SupportedLang
): string {
  const empTasks = tasks.filter((t) => t.assigneeId === employee.id);
  const doneCount = tasks.filter((t) => t.completed).length;
  const openTasks = tasks.filter((t) => !t.completed);
  const others = employees.filter((e) => e.id !== employee.id).map((e) => `${e.name} (${e.role.toLowerCase()})`);

  if (lang === 'en') {
    return `Boss, we have ${doneCount} of ${tasks.length} tasks completed today. ${others.slice(0, 2).join(' and ')} are working actively right now.`;
  }
  if (lang === 'ru') {
    return `Босс, сегодня выполнено ${doneCount} из ${tasks.length} задач. Коллеги активно работают.`;
  }
  if (lang === 'tr') {
    return `Patron, bugün ${tasks.length} görevden ${doneCount} tanesi tamamlandı. Ekip aktif çalışıyor.`;
  }

  if (employee.id === 'javlon') {
    const openTitles = openTasks.map((t) => t.title).join(', ');
    return `Xo‘jayin, bugungi ${tasks.length} ta vazifadan ${doneCount} tasi bajarildi. ${openTitles ? `Navbatda: ${openTitles}.` : 'Barcha vazifalar yakunlangan.'} Jamoa barqaror ishlamoqda.`;
  }
  if (empTasks.length > 0) {
    const list = empTasks.map((t) => `${t.title} (${t.completed ? 'tayyor' : 'jarayonda'})`).join(', ');
    return `Xo‘jayin, mening bugungi vazifalarim: ${list}. Davom ettiryapman.`;
  }
  return `Labbay, xo‘jayin! Hozircha menga alohida yangi vazifa biriktirilmagan, jamoaga yordam beryapman.`;
}

export const AVATAR_POOL = [javlonAvatar, madinaAvatar, sardorAvatar, azizAvatar];
