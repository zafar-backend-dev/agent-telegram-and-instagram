import farhodImg from '../../assets/images/op_farhod_commander_v2_1798502464196.jpg';
import shaxnozaImg from '../../assets/images/op_shaxnoza_analyst_1798502446060.jpg';
import diyorbekImg from '../../assets/images/op_diyorbek_scout_1798502447423.jpg';
import madinaImg from '../../assets/images/op_madina_sentinel_1798502446987.jpg';
import hubSceneImg from '../../assets/images/hub_universe_scene_1798519080298.jpg';
import roomCommanderImg from '../../assets/images/room_commander_farhod_1798519082060.jpg';
import roomAnalystImg from '../../assets/images/room_analyst_shahnoza_1798519082755.jpg';
import roomScoutImg from '../../assets/images/room_scout_diyorbek_1798519084272.jpg';
import roomSentinelImg from '../../assets/images/room_sentinel_madina_1798519083573.jpg';
import type { AgentChatMessage, AgentPersonaId } from '../../types';

export const HUB_UNIVERSE_BACKDROP = hubSceneImg;

export type AgentActivityState =
  | 'online'
  | 'offline'
  | 'listening'
  | 'thinking'
  | 'working'
  | 'speaking';

export interface AgentWorkspaceProfile {
  id: AgentPersonaId;
  codeName: string;
  fullName: string;
  initials: string;
  role: string;
  shortStatus: string;
  workspaceName: string;
  workspaceDesc: string;
  description: string;
  avatar: string;
  /** Full 16:9 photorealistic UE5 virtual office scene matching the agent's seat */
  roomBackdrop: string;
  /** Which side of the viewport the agent naturally occupies in the 16:9 shot */
  subjectSide: 'left' | 'right';
  /** Best CSS object-position to keep face fully clear of the hologram panel */
  focalPoint: string;
  /** Primary & secondary accent colors for 3D scene, borders, and highlights */
  accentHex: string;
  secondaryHex: string;
  cardBorder: string;
  cardGlow: string;
  cardActiveBg: string;
  iconBg: string;
  iconText: string;
  accentText: string;
  dotClass: string;
  cameraPos: [number, number, number];
  cameraTarget: [number, number, number];
  starters: string[];
}

export const UNIVERSE_AGENTS: AgentWorkspaceProfile[] = [
  {
    id: 'commander',
    codeName: 'Commander',
    fullName: 'Farhod Karimov',
    initials: 'FK',
    role: 'Strategik lider · Jamoa boshlig‘i',
    shortStatus: 'Strategik reja ustida ishlayapti',
    workspaceName: 'Strategik boshqaruv xonasi',
    workspaceDesc: 'Umumiy hisobotlar, vazifalarni taqsimlash va jamoa koordinatsiyasi',
    description:
      'Barcha jarayonlar bo‘yicha strategik tahlil, umumiy kunlik hisobot va boshqa agentlarni koordinatsiya qilish.',
    avatar: farhodImg,
    roomBackdrop: roomCommanderImg,
    subjectSide: 'left',
    focalPoint: '48% 22%',
    accentHex: '#38bdf8',
    secondaryHex: '#6366f1',
    cardBorder: 'rgba(56, 189, 248, 0.52)',
    cardGlow: '0 0 28px -10px rgba(56, 189, 248, 0.65)',
    cardActiveBg: 'linear-gradient(135deg, rgba(14, 116, 144, 0.28) 0%, rgba(15, 23, 42, 0.72) 100%)',
    iconBg: 'rgba(56, 189, 248, 0.16)',
    iconText: '#7dd3fc',
    accentText: '#7dd3fc',
    dotClass: 'bg-emerald-400',
    cameraPos: [-1.15, 0.35, 4.9],
    cameraTarget: [-0.35, 0.1, 0],
    starters: [
      'Bugun va oxirgi davrda tizimda nimalar bo‘ldi? Umumiy hisobot ber.',
      'Eng muhim voqealar va keyingi qadamlar bo‘yicha strategik reja tuz.',
      'Analyst va Scout bilan birgalikda qisqa brifing tayyorla.',
    ],
  },
  {
    id: 'analyst',
    codeName: 'Analyst',
    fullName: 'Shahnoza Rahimova',
    initials: 'SR',
    role: 'Suhbat va ma’lumotlar tahlilchisi',
    shortStatus: 'Ma’lumotlarni tahlil qilmoqda',
    workspaceName: 'Ma’lumotlar va grafiklar tahlil xonasi',
    workspaceDesc: 'Guruhlar, shaxsiy chatlar va xabar oqimlarining chuqur tahlili',
    description:
      'Guruhlar, chatlar va yozishmalar mazmunini tahlil qilib, aniq jadvallar va tendensiyalarni chiqarib beradi.',
    avatar: shaxnozaImg,
    roomBackdrop: roomAnalystImg,
    subjectSide: 'right',
    focalPoint: '72% 24%',
    accentHex: '#a855f7',
    secondaryHex: '#38bdf8',
    cardBorder: 'rgba(168, 85, 247, 0.52)',
    cardGlow: '0 0 28px -10px rgba(168, 85, 247, 0.65)',
    cardActiveBg: 'linear-gradient(135deg, rgba(126, 34, 206, 0.28) 0%, rgba(15, 23, 42, 0.72) 100%)',
    iconBg: 'rgba(168, 85, 247, 0.16)',
    iconText: '#d8b4fe',
    accentText: '#d8b4fe',
    dotClass: 'bg-emerald-400',
    cameraPos: [1.15, 0.42, 4.8],
    cameraTarget: [0.35, 0.12, 0],
    starters: [
      'Eng faol chatlar va guruhlar jadvalini chiqarib ber.',
      'Oxirgi yozishmalarda qaysi mavzular ko‘proq muhokama qilingan?',
      'Xabarlar faolligi bo‘yicha qisqa xulosa va tavsiyalar ber.',
    ],
  },
  {
    id: 'scout',
    codeName: 'Scout',
    fullName: 'Diyorbek Aliev',
    initials: 'DA',
    role: 'Reaksiya va media skauti',
    shortStatus: 'Yangi ma’lumot qidiryapti',
    workspaceName: 'Monitoring va qidiruv laboratoriyasi',
    workspaceDesc: 'Emoji reaksiyalar, stikerlar, rasm, video va ovozli oqim monitoringi',
    description:
      'Emoji reaksiyalar, rasm, GIF, stiker, video va ovozli xabarlar bo‘yicha jonli monitoring va statistika olib boradi.',
    avatar: diyorbekImg,
    roomBackdrop: roomScoutImg,
    subjectSide: 'right',
    focalPoint: '72% 24%',
    accentHex: '#f59e0b',
    secondaryHex: '#22d3ee',
    cardBorder: 'rgba(245, 158, 11, 0.52)',
    cardGlow: '0 0 28px -10px rgba(245, 158, 11, 0.55)',
    cardActiveBg: 'linear-gradient(135deg, rgba(180, 83, 9, 0.25) 0%, rgba(15, 23, 42, 0.72) 100%)',
    iconBg: 'rgba(245, 158, 11, 0.16)',
    iconText: '#fcd34d',
    accentText: '#fcd34d',
    dotClass: 'bg-amber-400',
    cameraPos: [0.95, 0.2, 5.1],
    cameraTarget: [0.25, 0.05, 0],
    starters: [
      'Eng ko‘p ishlatilgan emoji reaksiyalarni ro‘yxat qilib ber.',
      'Media fayllar (rasm, video, ovoz, stiker) taqsimotini ko‘rsat.',
      'Reaksiya qoidalari qay darajada samarali ishlayapti?',
    ],
  },
  {
    id: 'sentinel',
    codeName: 'Sentinel',
    fullName: 'Madina Umarova',
    initials: 'MU',
    role: 'Xavfsizlik va tizim nazoratchisi',
    shortStatus: 'Xavfsizlikni tekshiryapti',
    workspaceName: 'Xavfsizlik va tizim nazorati markazi',
    workspaceDesc: 'Telegram API, Gemini kalitlar rotatsiyasi va xatoliklar auditi',
    description:
      'Loglar, xatoliklar, Gemini kalitlar pooli va Telegram ulanish barqarorligini doimiy nazorat qiladi.',
    avatar: madinaImg,
    roomBackdrop: roomSentinelImg,
    subjectSide: 'right',
    focalPoint: '70% 22%',
    accentHex: '#8b5cf6',
    secondaryHex: '#34d399',
    cardBorder: 'rgba(139, 92, 246, 0.54)',
    cardGlow: '0 0 28px -10px rgba(139, 92, 246, 0.65)',
    cardActiveBg: 'linear-gradient(135deg, rgba(109, 40, 217, 0.28) 0%, rgba(15, 23, 42, 0.72) 100%)',
    iconBg: 'rgba(139, 92, 246, 0.16)',
    iconText: '#c4b5fd',
    accentText: '#c4b5fd',
    dotClass: 'bg-emerald-400',
    cameraPos: [1.05, 0.3, 4.95],
    cameraTarget: [0.3, 0.08, 0],
    starters: [
      'So‘nggi loglarda xatolik yoki ogohlantirish bormi?',
      'Gemini API kalitlar pooli va rotatsiya qanday holatda?',
      'Telegram ulanishi va xavfsizlik bo‘yicha qisqa audit o‘tkaz.',
    ],
  },
];

export const UNIVERSE_AGENT_MAP: Record<AgentPersonaId, AgentWorkspaceProfile> = {
  commander: UNIVERSE_AGENTS[0],
  analyst: UNIVERSE_AGENTS[1],
  scout: UNIVERSE_AGENTS[2],
  sentinel: UNIVERSE_AGENTS[3],
};

export const ACTIVITY_LABELS: Record<AgentActivityState, { label: string; tone: string }> = {
  online: { label: 'Onlayn', tone: 'text-emerald-300' },
  offline: { label: 'Oflayn', tone: 'text-slate-400' },
  listening: { label: 'Tinglamoqda...', tone: 'text-sky-300' },
  thinking: { label: 'O‘ylamoqda...', tone: 'text-violet-300' },
  working: { label: 'Ishlamoqda...', tone: 'text-amber-300' },
  speaking: { label: 'Javob bermoqda...', tone: 'text-cyan-300' },
};

export function isAgentPersonaId(value?: string | null): value is AgentPersonaId {
  return (
    value === 'commander' ||
    value === 'analyst' ||
    value === 'scout' ||
    value === 'sentinel'
  );
}

export function createEmptyAgentThreads(): Record<AgentPersonaId, AgentChatMessage[]> {
  return {
    commander: [],
    analyst: [],
    scout: [],
    sentinel: [],
  };
}

export function groupMessagesByAgent(
  messages: AgentChatMessage[]
): Record<AgentPersonaId, AgentChatMessage[]> {
  const threads = createEmptyAgentThreads();
  const pendingLegacyUsers: AgentChatMessage[] = [];

  for (const msg of messages) {
    if (msg.agentId && isAgentPersonaId(msg.agentId)) {
      if (pendingLegacyUsers.length > 0) {
        threads[msg.agentId].push(...pendingLegacyUsers);
        pendingLegacyUsers.length = 0;
      }
      threads[msg.agentId].push(msg);
      continue;
    }

    if (msg.role === 'user') {
      pendingLegacyUsers.push(msg);
    } else {
      if (pendingLegacyUsers.length > 0) {
        threads.commander.push(...pendingLegacyUsers);
        pendingLegacyUsers.length = 0;
      }
      threads.commander.push(msg);
    }
  }

  if (pendingLegacyUsers.length > 0) {
    threads.commander.push(...pendingLegacyUsers);
  }

  return threads;
}

/** Detects real teammate mentions inside a prompt or agent reply for collaboration handoff */
export function detectMentionedAgents(
  text: string,
  excludeId: AgentPersonaId
): AgentPersonaId[] {
  const q = text.toLowerCase();
  const hits: AgentPersonaId[] = [];
  if (excludeId !== 'commander' && /\bcommander\b|farhod/.test(q)) {
    hits.push('commander');
  }
  if (excludeId !== 'analyst' && /\banalyst\b|shahnoza|shaxnoza/.test(q)) {
    hits.push('analyst');
  }
  if (excludeId !== 'scout' && /\bscout\b|diyorbek/.test(q)) {
    hits.push('scout');
  }
  if (excludeId !== 'sentinel' && /\bsentinel\b|madina/.test(q)) {
    hits.push('sentinel');
  }
  return hits;
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
