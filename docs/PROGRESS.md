# AGENT — Progress Log

Last updated: 2026-12-29

## Completed

### 1. 3D AI Virtual Office (`/agent-chat`)
- Replaced `/agent-chat` and `/agent-chat/:agentId` with the full-bleed **AGENT AI Virtual Office**.
- Built the interactive Three.js 3D office environment with twilight city skyline, concentric LED halo ceiling rings, marble `AGENT` logo wall, wood slats, bookshelf, lounge L-sofa, chrome globe sculpture, plants, dual-monitor desks, and blue-lit ergonomic chairs.
- Generated 4 corporate studio portrait avatars for **Javlon**, **Madina**, **Sardor**, and **Aziz**.
- Implemented autonomous non-synchronized employee animations (typing, reading, thinking, drinking coffee, looking around, posture shifts, walking) with individual eye-contact swivel interrupt when called.
- Built the dark glassmorphism HUD matching the exact layout (top-left brand/clock/weather bar, top-right utility buttons, right-side `Agentlar` panel with toggle switch, bottom-right `Bugungi vazifalar` checklist, bottom-left `Ofis holati` card, center-bottom `Labbay, xo‘jayin!` voice card with live waveform & quick input, and 5-button navigation dock).
- Wired real microphone level visualization (`AnalyserNode`), Web Speech API wake-name detection, server-side `/api/agent-chat` AI replies with `customEmployee` context, `/api/agent-chat/tts` neural Uzbek TTS with browser fallback, live Open-Meteo weather, fullscreen mode, colleague dialogue logs, task CRUD, and employee admin (up to 10).
- Updated `src/App.tsx` for full-bleed `/agent-chat` rendering and employee breadcrumbs.

### 2. Brevo-Only Email Verification & 2-Minute Code TTL
- Set verification and password reset code lifetime to **2 minutes (120 seconds)** (`VERIFICATION_CODE_TTL_MINUTES = 2` in `src/server/brevo.ts`).
- Removed all Supabase built-in email sending calls (`signUp`, `resetPasswordForEmail`, `signInWithOtp`) to eliminate Supabase `429` email rate-limit errors.
- Sign Up now creates users exclusively through Supabase Admin API (`adminClient.auth.admin.createUser` with `email_confirm: false`) so Supabase never sends its own emails; only Brevo API sends 6-digit codes stored in `email_verification_codes` / `password_reset_codes`.
- Forgot Password flow runs fully server-side via Brevo 6-digit code + single-use SHA-256 reset session token + `adminClient.auth.admin.updateUserById`.

### 3. DB-First Global Environment Variables & Caching
- Updated `src/db/envVariablesStore.ts` to read global keys (`SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `BREVO_API_KEY`, `BREVO_SENDER_EMAIL`, `BREVO_SENDER_NAME`) from `public.enviroment_variables` first, falling back to `.env` / `process.env`.
- Added in-memory caching with **5-minute TTL** (`CACHE_TTL_MS = 5 * 60 * 1000`), **10-second error retry backoff** (`ERROR_RETRY_BACKOFF_MS = 10 * 1000`), sync/async getters (`getGlobalEnvValueSync`, `getGlobalEnvValue`, `getGlobalEnvValueSource`), and reload listeners (`onEnvVariablesReloaded`).
- Fixed race condition on `activeLoadPromise` in memory mode.
- Updated `src/server/supabaseServer.ts` to cache clients by `${url}::${key}` and invalidate caches on env reload (`ensureSupabaseAdminClient`, `ensureSupabasePublicClient`).
- Updated `src/server/brevo.ts` to resolve keys DB-first and report `missingKey: 'BREVO_API_KEY'` when missing.
- Updated `src/server/authRoutes.ts` with RLS-bypassing username/email lookup (`lookupProfileByUsernameViaAdminOrDb` using escaped `ilike` + exact case-insensitive match, and `lookupProfileByEmailViaAdminOrDb`), clear missing-key error messages (`SUPABASE_SERVICE_ROLE_KEY topilmadi. Admin panelda sozlang.` / `Tizim sozlamalari to'liq emas. Administrator bilan bog'laning.`), and missing-key logging to `auth_logs`.
- Fixed `src/server/envRoutes.ts` duplicate `ok` property bug (TS2783).
- Verified DB-first env priority (`compile_applet`, `lint_applet`, `DB_ENV_PRIORITY_OK`, `restart_dev_server`).

### 4. Admin UI Removal from User Panel & Endpoint Hardening
- Updated `src/components/Sidebar.tsx` to remove `Auth Loglar` and `Env Sozlamalar` (and unused `ShieldAlert` / `Database` icons). Only user-facing sections remain: **3D Ofis**, **Vazifalar**, **Sozlamalar**.
- Updated `src/App.tsx` to remove `AdminAuthLogsView` / `AdminEnvVariablesView` imports, breadcrumbs, and routes; direct navigation to `/admin*`, `/auth-logs*`, `/env-settings*`, or `/env*` redirects to `/agent-chat`.
- Deleted unused user-panel admin files: `src/views/AdminAuthLogsView.tsx`, `src/views/AdminEnvVariablesView.tsx`, `src/services/envApi.ts`.
- Locked `/api/admin/env-variables*` (`src/server/envRoutes.ts`) and `/api/admin/auth-logs*` (`src/server/authRoutes.ts`) strictly to timing-safe `ADMIN_API_TOKEN` verification only (no email bypass; returns `403 Forbidden` to regular users).

### 5. Verification Code Countdown Timer & Full Uzbek Auth Validation Overhaul
- Created `src/components/auth/CodeCountdownTimer.tsx` with:
  - 120-second (`VERIFICATION_CODE_TOTAL_SEC = 120`) real-time `MM:SS` countdown (`Kod 1:59 daqiqa amal qiladi`).
  - Visual progress bar transitioning cyan → amber (`<= 30s`) → rose (expired).
  - Expiry message: `Kod muddati tugadi. Qayta yuborish`.
- Updated `src/components/auth/VerificationCodeInput.tsx` so expired/disabled digit boxes are clearly dimmed (`disabled:cursor-not-allowed disabled:opacity-40`).
- Updated `src/components/auth/UsernameField.tsx` to separate invalid characters (`Faqat harflar, raqamlar va _ ishlatilishi mumkin`) from short length (`Username kamida 3 belgi bo‘lishi kerak`), with real-time availability feedback (`Bu username allaqachon band` / `Bu username mavjud`).
- Updated `src/views/LoginView.tsx`:
  - `noValidate` + live 2-minute code timer + expiry disable + 60s resend cooldown.
  - Field-level Uzbek validation: empty identifier, invalid email format, empty password, password `< 8` chars.
  - Generic security-safe error (`Email/username yoki parol noto‘g‘ri`), unverified email prompt (`Email tasdiqlanmagan. Tasdiqlash kodini qayta yuboring`) with resend action, server error (`Server band, keyinroq urinib ko‘ring`), network error (`Internet aloqasini tekshiring`), and `Yuklanmoqda...` loading state.
- Updated `src/views/SignUpView.tsx`:
  - `noValidate` + live 2-minute code timer + expiry disable + 60s resend cooldown.
  - Full Uzbek validation for first name, last name, birth date (empty/future), username (empty/chars/length/real-time availability), email (empty/format/`EMAIL_EXISTS` with `/login` link), password (empty/length/letter+digit), and confirm password (empty/mismatch).
  - Submit button stays clickable to reveal all inline errors and shows `Yuklanmoqda...` with spinner while submitting.
- Updated `src/views/ForgotPasswordView.tsx`:
  - `noValidate` + live 2-minute code timer + expiry disable on step 2 + 60s resend cooldown.
  - Full Uzbek validation for email (empty/format/not registered), wrong/expired code, new password (empty/length/letter+digit), confirm password (empty/mismatch), and `Yuklanmoqda...` loading state.
- Updated `src/server/authRoutes.ts`:
  - Added granular helpers: `getPasswordValidationError`, `getBirthDateValidationError`, `getUsernameValidationError` (and removed unused `isValidBirthDate`).
  - Standardized `mapSupabaseAuthError` messages (`Email/username yoki parol noto‘g‘ri`, `Email tasdiqlanmagan. Tasdiqlash kodini qayta yuboring`, `Bu email allaqachon ro‘yxatdan o‘tgan. Kirish sahifasiga o‘ting`, `Server band, keyinroq urinib ko‘ring`, `Internet aloqasini tekshiring`).
  - `POST /api/auth/login` now returns generic `401` (`INVALID_CREDENTIALS` / `Email/username yoki parol noto‘g‘ri`) for unknown usernames to prevent username enumeration, while logging exact reason (`Bunday username topilmadi`) inside `auth_logs`.
  - Added `expiresInSec: VERIFICATION_CODE_TTL_MINUTES * 60` (`120`) to signup, resend-code, forgot-password, and forgot-password/send-code responses.
  - Sanitized catch-block `500` responses to return `Server band, keyinroq urinib ko‘ring` while storing the real error message in `auth_logs` (never logging passwords or codes).
  - Verified build (`compile_applet`), TypeScript check (`lint_applet` / `tsc --noEmit`), and restarted dev server (`restart_dev_server`).

### 6. Diagnostics & Explanations Completed
- Diagnosed Supabase `429` email rate limit screenshot (`image_6dd229cb.png`) → fixed by removing Supabase email calls and switching 100% to Brevo.
- Diagnosed missing `SUPABASE_SERVICE_ROLE_KEY` error (`image_baafa04d.png`) → implemented DB-first `public.enviroment_variables` → `.env` loading with caching.
- Diagnosed pgAdmin row #19 (`image_687aaf69.png`, `image_d59b0894.png`): AI Studio Preview container has no `.env` and zero DB env vars (`DB_URL`, `DB_USER`, `DB_PASSWORD`, `SQL_PORT`, `SQL_SSL`, `BREVO_API_KEY`, `SUPABASE_SERVICE_ROLE_KEY`), so Preview runs in memory mode and cannot read row #19 (`envv1:` AES-256-GCM encrypted with `DB_PASSWORD` + `agent-enviroment-variables-v1`).
- Provided full unabbreviated PostgreSQL connection code documentation from `const.js` and `src/db/index.ts`.
- Diagnosed `user_profiles` insert error (`gRTyzmRMlCa9Qnvk1KXoJeujpCZ2`): PostgreSQL `public.user_profiles.id` column is `uuid`, incompatible with Firebase Auth UID strings during Google Sign-In.

### 7. Fixed Google Sign-In `/complete-profile` `user_profiles.id` (`uuid` vs Firebase UID) Error
- Updated `src/db/schema.ts`: changed `userProfiles.id` from `uuid` to `text` so Drizzle supports both UUIDs and Firebase Auth UID strings.
- Updated `src/db/index.ts`: changed fresh `public.user_profiles` DDL `"id"` column to `text` and added a safe idempotent `DO $$` migration that converts `"id"` from `uuid` to `text` when no foreign key constraint is attached (wrapped in `EXCEPTION WHEN others` so Supabase RLS policies never block startup).
- Updated `src/db/authStore.ts`: added `isPgInvalidUuidError` (`22P02`) and updated `getUserProfileById(id, fallbackEmail?)` to handle `22P02` gracefully and fall back to verified email lookup.
- Updated `src/server/authRoutes.ts`: added `resolveProfileIdForCompleteProfile` to bridge non-UUID Firebase UIDs on `POST /api/auth/complete-profile` — (1) reuses existing profile matched by verified email, (2) finds or creates an email-confirmed Supabase `auth.users` record via Admin API (zero emails sent) when `SUPABASE_SERVICE_ROLE_KEY` is configured so FK & RLS policies remain intact, (3) falls back to the raw UID for `text` schemas / memory mode. Sanitized catch-block error responses so raw SQL queries and params are never exposed to the browser (logged only in `auth_logs` / server console).
- Updated `src/server/app.ts`: `GET /api/auth/me` passes verified email fallback to `getUserProfileById` so Google users stay signed in after completing their profile.

### 8. 3D Virtual Office Performance & Persistent Scene Optimization
- Updated `src/components/virtual-office/gltfAssetLoader.ts`:
  - Added Cache API persistence (`agent-vo-models-v1`) alongside IndexedDB (`agent_vo_models_db_v1`) and module memory cache so the 4 agent models (`Javlon`, `Madina`, `Sardor`, `Aziz`) are downloaded once and served instantly across visits and reloads.
  - Reused a single shared `openDbPromise` instead of calling `indexedDB.open()` per model.
  - Added `localStorage` persistence flag (`agent_vo_models_persisted_v1`), `isAgentModelPersisted(url)`, and `areAllAgentModelsWarm(entries)` helpers.
  - Changed `preloadAgentModels()` to parse models sequentially with a `120ms` yield between heavy FBX/GLB parses so the main thread no longer freezes on startup.
- Updated `src/components/virtual-office/VirtualOffice3D.tsx`:
  - Moved software WebGL detection (`probeSoftwareGl()` with cached probe + `loseContext()`) before `new THREE.WebGLRenderer(...)` and added `isLowPowerViewport()`.
  - Disabled antialiasing, shadow maps, and PMREM environment on low-power/mobile/software WebGL devices; capped desktop shadow map at `512x512` (radius `1.5`) and lowered torus/chrome globe geometry segments.
  - Added `afterDraw()` fence-sync pacing for software WebGL, clean `softTimerId` cancellation on pause/stop, and `onResize()` when resuming from pause.
  - Added session-level `sessionModelsLoadedOnce` + persisted-cache checks so `"3D agentlar yuklanmoqda 0/4"` only appears on the very first uncached download and stays hidden on cache hits and subsequent visits.
  - Switched camera toggle and loading overlays from `fixed` to `absolute`, hid them when `paused`, and removed `backdrop-blur-md` over WebGL in favor of translucent solid backgrounds.
- Updated `src/views/AgentChatView.tsx`:
  - Added `isRouteActive` and `routeAgentId` props to support persistent mounting across routes.
  - Paused `VirtualOffice3D`, stopped active TTS speech, paused the 15s live clock interval, and hid HUD/error banner/modals while `!isRouteActive` so nothing leaks onto `/vazifalar` or `/sozlamalar`.
- Updated `src/App.tsx`:
  - Gated `preloadAgentModels()` behind `authenticated` so login/signup screens do not download 12.8 MB of 3D assets unnecessarily.
  - Mounted `AgentChatView` persistently once `/agent-chat` is visited, hiding it with `invisible pointer-events-none absolute inset-0 -z-10` (preserving canvas dimensions and WebGL context without remounting) when navigating to `/vazifalar` or `/sozlamalar`.

## Known Open Issues / Pending Decisions
- **Environment variables in Preview / Production**: DB credentials (`DB_URL`, `DB_USER`, `DB_PASSWORD`, `SQL_PORT`, `SQL_SSL`) and encryption-matching `DB_PASSWORD` must be set in deployment/preview secrets for live DB connectivity and decryption of `envv1:` rows in `public.enviroment_variables`. (Note: if Supabase `public.user_profiles.id` has a strict FK to `auth.users(id)`, `SUPABASE_SERVICE_ROLE_KEY` allows automatic Supabase user creation for Google/Firebase Sign-In without altering table constraints.)

## Remaining / Future
- Optional persistent cloud storage sync for virtual office tasks and employee rosters via PostgreSQL/Firestore.
- Expanded 3D animations (standing whiteboard presentation, sitting on lounge sofa during break mode).

