# Changelog

Loyihani Supabase PostgreSQL (Session Pooler) bilan barqaror integratsiya qilish, serverless/VPS mosligini kuchaytirish va hujjatlashtirish bo‘yicha bajarilgan barcha o‘zgarishlar jurnali.

---

## Yaratilgan fayllar

- `const.js` — Barcha umumiy konfiguratsiya qiymatlari (Supabase ref/URL/publishable key, Session Pooler defaultlari, production domenlar, `API_BASE_PATH = '/api'`, OmniRoute defaultlari), `resolveApiUrl`/`normalizeApiBaseOrigin`/`sanitizeApiRequestPath` URL normalizatsiya yordamchilari va server uchun `getServerConfig()` (parol va maxfiy kalitlar faqat `process.env` dan o‘qiladi).
- `const.d.ts` — `const.js` uchun TypeScript tip deklaratsiyalari.
- `src/db/init.ts` — PostgreSQL ulanishini tekshirish (`db:check`) hamda barcha 10 ta jadval, unique index va RLS qoidalarini idempotent yaratish (`db:init`) uchun xavfsiz CLI skript (parol yoki URI ni konsolga chiqarmaydi).
- `docs/DATABASE_SETUP.md` — Supabase Session Pooler (IPv4) ulanish qo‘llanmasi, pooler vs direct farqlari, SSL sozlamalari, Drizzle/CLI buyruqlari va pgAdmin 4 ulanish qadamlari.
- `docs/DEPLOYMENT.md` — Vercel va VPS deploy qo‘llanmasi, majburiy/ixtiyoriy Environment Variables ro‘yxati, `.env` shablon, deploydan keyingi checklist va xatolar yechimi.
- `docs/CHANGELOG.md` — Ushbu o‘zgarishlar jurnali.

---

## O‘zgartirilgan fayllar

- `src/db/index.ts`
  - `resolveShouldUseSsl()` ichiga `sslmode=verify-ca` va `sslmode=verify-full` tekshiruvlari qo‘shildi.
  - Serverless muhitini aniqlash (`VERCEL || AWS_LAMBDA_FUNCTION_NAME`) qo‘shildi: serverless’da `max: 3`, `idleTimeoutMillis: 10000`, `allowExitOnIdle: true`; doimiy serverda `max: 10`, `idleTimeoutMillis: 30000`.
  - `SQL_HOST`, `SQL_DB_NAME`, `SQL_USER`, `SQL_PASSWORD` to‘liq berilgan bo‘lsa, strukturalangan parametrlar `DATABASE_URL` dan ustun qo‘yiladi (paroldagi `$()_` kabi maxsus belgilar buzilmasligi uchun).
- `src/db/drizzle.config.ts`
  - `DATABASE_URL` bilan `ssl: { rejectUnauthorized: false }` birga kelganda yuzaga keladigan SSL to‘qnashuvini oldini olish uchun `stripSslMode()` qo‘shildi.
  - `SQL_SSL=disable` qiymati to‘g‘ri hurmat qilinadigan qilindi.
  - Strukturalangan `SQL_*` o‘zgaruvchilari mavjud bo‘lsa, ular `DATABASE_URL` dan ustun ishlatiladi.
- `src/server/envManager.ts`
  - `isReadOnlyRuntime()` yordamchi funksiyasi qo‘shildi (`VERCEL`, `AWS_LAMBDA_FUNCTION_NAME`).
  - Fayl tizimi read-only bo‘lgan holatlar (`EROFS`, `EACCES`, `EPERM`) ushlanib, foydalanuvchiga Environment Variables panelidan foydalanish haqida aniq xabar qaytariladi.
- `src/server/app.ts`
  - `parseDatabaseInputFromBody()` `connectionString` ichidagi `sslmode` parametri hamda `.pooler.supabase.com` / `.supabase.co` / `.neon.tech` domenlari bo‘yicha SSL rejimini avtomatik `require` ga o‘tkazadigan qilindi.
  - `/api/database/test` so‘rovida parol qayta kiritilmaganda `DATABASE_URL` hosti mos kelsa ham paroldan xavfsiz foydalanish qo‘shildi.
  - `/api/database/save` route’i `isReadOnlyRuntime()` orqali himoyalandi.
- `src/views/DatabaseView.tsx`
  - `parsePgUriClient()` ichida `.pooler.supabase.com` domeni avtomatik SSL (`require`) sifatida aniqlanadigan qilindi.
  - Forma placeholderlari IPv6 direct host o‘rniga IPv4 Session Pooler formatiga (`aws-0-eu-west-1.pooler.supabase.com`, `postgres.YOUR_PROJECT_REF`) yangilandi (haqiqiy qiymatlarsiz).
- `package.json`
  - Qo‘shilgan buyruqlar: `db:check`, `db:init`, `db:push`, `db:generate`.
  - `firebase-admin` versiyasi `^14.7.0` dan `^13.10.0` ga tushirildi (`jwks-rsa@3.2.2` -> `jose@4.15.9`), `bun.lock` ham shunga mos yangilandi.
- `.env.example`
  - `src/server/aiRouter.ts` da ishlatiladigan `GEMINI_API_KEY=` placeholderi qo‘shildi. Hech qanday real kalit/parol kiritilmadi.

---

## Bartaraf etilgan muammolar va tekshiruvlar

- **SSL to‘qnashuvi (`drizzle-kit` / `pg`):** `DATABASE_URL` dagi `sslmode=require` bilan `ssl: { rejectUnauthorized: false }` o‘rtasidagi ziddiyat `stripSslMode()` / `normalizeConnectionStringForSsl()` orqali bartaraf etildi.
- **Session Pooler aniqlash:** UI (`DatabaseView.tsx`) va backend (`app.ts`) da `.pooler.supabase.com` hosti SSL uchun avtomatik aniqlanadi.
- **Read-only `.env` xatosi:** Vercel / AWS Lambda va `EROFS`/`EACCES`/`EPERM` xatolari graceful boshqariladi.
- **`ENOTFOUND tenant/user postgres.YOUR_PROJECT_REF not found`:** Konteyner muhitida oldindan kiritilgan `SQL_USER` placeholder qiymati `.env` faylini bosib qo‘yayotgani aniqlandi. Real `SQL_USER` qiymati bilan tekshirilganda Supabase PostgreSQL 17.12 ga **331 ms** da muvaffaqiyatli ulanib, **10 / 10 jadval (barchasida RLS: ON)** tasdiqlandi. Production/preview Environment Variables panelida `SQL_USER=postgres.<PROJECT_REF>` qiymati yangilanishi kerak.
- **`ERR_REQUIRE_ESM` (`jwks-rsa` -> `jose` on Vercel):** `firebase-admin@14.7.0` bog‘langan `jwks-rsa@4.1.0` CJS moduli ESM-only `jose@6.3.1` ni `require()` qilib yiqilayotgani aniqlandi. `firebase-admin` `^13.10.0` ga tushirilgach, `jwks-rsa@3.2.2` va CJS qo‘llab-quvvatlovchi `jose@4.15.9` o‘rnatildi; `node --no-experimental-require-module` tekshiruvida `api/index.ts` va `/api/config`, `/api/logs`, `/api/database/save` route’lari xatosiz (`401` JSON) yuklandi.
- **Build & Type Check:** `npm run build` va `npm run lint` (`tsc --noEmit`) tekshiruvlaridan xatosiz o‘tdi.

---

## Uzun matnli o‘zbekcha TTS (Long-Text TTS) arxitekturasi

- `src/server/uzbekTtsChunker.ts` — Gemini 3.8 TTS limitlariga (`8 192` input token, Cloud/Vertex per-field `4 000` bayt) moslashtirilgan aqlli o‘zbekcha bo‘laklagich:
  - Birinchi qism tez start uchun ixcham (`~280` belgi / `~480` bayt), keyingi qismlar `~720` belgi / `~1 250` bayt, xavfsiz yuqori chegara `2 200` bayt.
  - Paragraf → gap (o‘nlik sonlar va qisqartmalarni buzmasdan) → vergul/nuqta-vergul → so‘z chegarasi bo‘yicha bo‘ladi, so‘zni o‘rtasidan hech qachon kesmaydi.
  - `splitChunkInHalf()` yordamchisi yirik chunk API tomonidan rad etilganda uni moslashtirilgan tarzda ikkiga bo‘lib qayta sintez qilish uchun.
- `src/server/uzbekTtsNormalizer.ts` — `1400` belgidagi yashirin kesish olib tashlandi; `preserveParagraphs` va ixtiyoriy `maxLength` rejimlari qo‘shildi. `Oʻ`/`Gʻ`/`ʼ`, raqam, sana, soat, valyuta, foiz va Markdown tozalash to‘liq saqlandi.
- `src/server/uzbekTts.ts`:
  - Foydalanuvchi bo‘yicha qat'iy ajratilgan LRU/TTL audio kesh (`userId` + model + til versiyasi + ovoz + stil + normalizatsiya qilingan matn; `30` daqiqa TTL, `120` ta yozuv / `48 MB` limit, avtomatik tozalash).
  - Har bir foydalanuvchi uchun bir vaqtdagi upstream so‘rovlar chegarasi (`2` ta).
  - `AbortSignal` bekor qilish, `25s` timeout, vaqtinchalik xatolarda exponential backoff retry, limit/yaroqsiz kalitda cheksiz retry ni to‘xtatish.
  - `24 kHz` mono `16-bit` PCM WAV parchalash, RMS ovoz balandligini tenglashtirish va bo‘shliqsiz birlashtirish (`concatWavBuffers`).
- `src/server/app.ts` — Yangi autentifikatsiyalangan endpointlar:
  - `POST /api/agent-chat/tts/plan` (`250 000` belgigacha rejalash va kesh hitlarini qaytarish).
  - `POST /api/agent-chat/tts/chunk` (bitta qismni bekor qilish va adaptiv bo‘lish bilan sintez qilish).
  - `POST /api/agent-chat/tts/stream` (haqiqiy SSE progress oqimi: `progress`, `plan`, `chunk`, `error`, `done`).
  - Eski `POST /api/agent-chat/tts` endpointidagi `2 400` belgi cheklovi olib tashlandi (`50 000` belgigacha avtomatik qismlarga ajratib birlashtirilgan WAV qaytaradi).
- `src/services/ttsPlayer.ts` & `src/components/agent-chat/TtsPlayerDock.tsx`:
  - Web Audio API asosidagi uzluksiz, bo‘shliqsiz pleyer (birinchi qism tayyor bo‘lishi bilan ijroni boshlaydi, fonda `2–3` ta keyingi qismni oldindan yuklaydi).
  - `Play`, `Pause`, `Resume` (aniq to‘xtagan joyidan), `Stop` (faol so‘rovlarni bekor qiladi), `Restart`, `Oldingi/Keyingi qism`, `1.0x / 1.25x / 1.5x / 2.0x` tezlik.
  - Haqiqiy backend holatiga tayangan segmentli progress bar (bosib istalgan qismga o‘tish) va xatolikda tayyor qismlarni saqlab `Qayta urinish`.
- `src/components/agent-chat/UzbekVoiceLabModal.tsx` — `100 / 500 / 2 000 / 10 000 / 50 000` belgilik o‘zbekcha namunalar bilan **Uzun matn testi** qo‘shildi.
- `src/server/uzbekTts.test.ts` — `100`, `500`, `2 000`, `10 000`, `50 000`, `100 000` belgili bo‘laklash, normalizatsiya, WAV birlashtirish, kesh izolyatsiyasi va xatolarni tasniflash bo‘yicha 15/15 avtomatik test muvaffaqiyatli o‘tdi.

