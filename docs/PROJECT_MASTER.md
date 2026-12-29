# AGENT — AI Virtual Office (Project Master)

## Overview
**AGENT** is an interactive 3D virtual company office built inside the `/agent-chat` section using React 19, TypeScript, Tailwind CSS, and Three.js. Four initial AI employees (expandable up to 10 via the Admin modal) work autonomously inside a modern twilight architectural office with panoramic skyline views, dark veined marble logo wall (`AGENT — Innovate. Create. Grow.`), double LED halo ceiling lights, walnut wood slats, lounge area, indoor plants, and dual-monitor workstations.

## Brand Identity
- Brand name: **AGENT**
- Product name: **AGENT AI Virtual Office**
- Palette: deep navy / charcoal, electric blue (`#38bdf8` / `#3b82f6`), subtle violet accents, frosted glassmorphism HUD panels.

## Key Modules
- `src/views/AgentChatView.tsx` — orchestrates 3D scene, HUD, modals, microphone voice detection, live weather (Open-Meteo), AI requests, TTS lip-sync, and `localStorage` persistence.
- `src/components/virtual-office/VirtualOffice3D.tsx` — Three.js environment, PBR procedural textures, articulated human rigs, autonomous non-synchronized animations, selective voice-call swivel/eye-contact interrupt, colleague arc visual, raycasting, and `OrbitControls`.
- `src/components/virtual-office/VirtualOfficeHUD.tsx` — dark glassmorphism overlay matching the office command layout.
- `src/components/virtual-office/OfficeModals.tsx` — Notifications, History & Team Dialogue, Tasks CRUD, Employee Admin (up to 10), Settings, and Analytics.
- `src/components/virtual-office/officeTextures.ts` — procedural canvas textures for skyline, marble, `AGENT` wall sign, wood slats, floor, bookshelf, and monitor screens.
- `src/components/virtual-office/officeVoice.ts` — Latin/Cyrillic wake-name matcher, `/api/agent-chat/tts` integration with browser `speechSynthesis` fallback, and Web Speech API listener.
- `src/components/virtual-office/types.ts` — shared TypeScript interfaces, initial 4 employees, initial tasks, multilingual greetings, and formatters.

## Security & APIs
- AI chat requests route exclusively through the authenticated backend endpoint `POST /api/agent-chat` using the server-side Gemini key pool (no client-side API keys).
- Uzbek neural speech routes through `POST /api/agent-chat/tts` with automatic browser synthesis fallback.
- Weather uses Open-Meteo public geocoding and forecast APIs with no credentials required.
