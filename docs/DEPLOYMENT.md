# Deployment Qo‘llanmasi — Vercel va VPS

Ushbu qo‘llanma loyihani **Vercel Serverless** yoki doimiy **VPS (Node.js 22)** serveriga joylashtirish, Environment Variables ni sozlash va deploydan keyingi tekshiruvlarni bajarish bo‘yicha to‘liq yo‘riqnomadir.

> **Xavfsizlik qoidasi:** Hech qachon real parol, Telegram sessiya yoki API kalitlarini git repozitoriysiga, frontend kodga yoki `VITE_` o‘zgaruvchilariga yozmang.

---

## 1. Environment Variables ro‘yxati

### Majburiy o‘zgaruvchilar

| O‘zgaruvchi | Tavsif | Namuna qiymat |
|---|---|---|
| `SQL_HOST` | Supabase Session Pooler host (IPv4) | `aws-0-eu-west-1.pooler.supabase.com` |
| `SQL_PORT` | Session Pooler port | `5432` |
| `SQL_DB_NAME` | Ma’lumotlar bazasi nomi | `postgres` |
| `SQL_USER` | Pooler foydalanuvchi nomi | `postgres.YOUR_PROJECT_REF` |
| `SQL_PASSWORD` | Ma’lumotlar bazasi paroli | `YOUR_DB_PASSWORD` |
| `SQL_SSL` | SSL rejimi (`require` tavsiya etiladi) | `require` |
| `SUPABASE_URL` | Supabase loyiha URL manzili | `https://YOUR_PROJECT_REF.supabase.co` |
| `SECRETS_ENCRYPTION_KEY` | DB da saqlanadigan kalit/sessiyalarni AES-256-GCM shifrlash kaliti | `openssl rand -hex 32` natijasi |

> `SECRETS_ENCRYPTION_KEY` yaratish buyrug‘i:
> ```bash
> openssl rand -hex 32
> ```

### Ixtiyoriy o‘zgaruvchilar

| O‘zgaruvchi | Tavsif |
|---|---|
| `DATABASE_URL` | To‘liq PostgreSQL URI (agar `SQL_*` o‘rniga ishlatmoqchi bo‘lsangiz) |
| `GEMINI_API_KEY` | Server-side Gemini fallback kaliti (pool bo‘sh bo‘lganda) |
| `OMNIROUTE_URL` | Tashqi OmniRoute / OpenAI-mos endpoint |
| `OMNIROUTE_API_KEY` | OmniRoute API kaliti |
| `OMNIROUTE_MODEL` | Standart OmniRoute model nomi |
| `TELEGRAM_API_ID` | Telegram API ID (`my.telegram.org`) |
| `TELEGRAM_API_HASH` | Telegram API Hash (`my.telegram.org`) |
| `TELEGRAM_SESSION` | Telegram GramJS `StringSession` |
| `PEXELS_API_KEY` | Pexels API kaliti |
| `CORS_ORIGIN` | Ruxsat etilgan frontend domenlar (vergul bilan, masalan: `https://example.com`) |
| `VITE_API_URL` | Faqat frontend va backend alohida domenlarda bo‘lganda kerak (same-origin bo‘lsa bo‘sh qoldiring) |
| `ALLOW_LOCAL_BACKEND` | Faqat lokal ishlab chiqishda `true` (production’da bo‘sh qoldiring) |

### `.env` shablon (VPS yoki lokal uchun)

```env
# Majburiy
SQL_HOST=aws-0-eu-west-1.pooler.supabase.com
SQL_PORT=5432
SQL_DB_NAME=postgres
SQL_USER=postgres.YOUR_PROJECT_REF
SQL_PASSWORD='YOUR_DB_PASSWORD'
SQL_SSL=require
SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
SECRETS_ENCRYPTION_KEY=YOUR_64_HEX_ENCRYPTION_KEY

# Ixtiyoriy
GEMINI_API_KEY=
OMNIROUTE_URL=
OMNIROUTE_API_KEY=
OMNIROUTE_MODEL=
TELEGRAM_API_ID=
TELEGRAM_API_HASH=
TELEGRAM_SESSION=
PEXELS_API_KEY=
CORS_ORIGIN=
VITE_API_URL=
```

---

## 2. Vercel’ga deploy qilish

Loyihada `vercel.json` va `api/index.ts` allaqachon sozlangan:
- Frontend build: `npm run build` → `dist/`
- Backend API: `/api/(.*)` → `api/index.ts` (`maxDuration: 30`)
- SPA fallback: qolgan barcha yo‘llar → `/index.html`

### Qadamlar
1. GitHub repozitoriyingizni **Vercel** ga ulang (`Import Project`).
2. **Settings → Environment Variables** bo‘limiga yuqoridagi **Majburiy** va kerakli **Ixtiyoriy** o‘zgaruvchilarni kiriting (`Production`, `Preview`, `Development` uchun).
   - `SQL_PASSWORD` ni Vercel UI ga URL-encode qilmasdan, **qo‘shtirnoqsiz** asl holicha kiriting.
3. Agar o‘zgaruvchilar keyinroq qo‘shilgan yoki o‘zgartirilgan bo‘lsa, **Deployments → ... → Redeploy** tugmasini bosing.

### Vercel muhiti bo‘yicha muhim eslatmalar
- Serverless rejimda fayl tizimi **read-only** bo‘ladi — shuning uchun `/database` sahifasidagi «Saqlash va ulanish» tugmasi `.env` fayliga yozmaydi va tushunarli ogohlantirish qaytaradi. O‘zgaruvchilarni Vercel Dashboard’da kiriting.
- `src/db/index.ts` `VERCEL` env o‘zgaruvchisini aniqlab, avtomatik ravishda `max: 3`, `idleTimeoutMillis: 10000`, `allowExitOnIdle: true` rejimiga o‘tadi.
- **Telegram doimiy tinglash (Userbot):** Vercel serverless funksiyalar qisqa muddatli (30s) bo‘lgani uchun Telegram MTProto uzoq muddatli ulanish (userbot listener) **doimiy VPS/Node server** da barqaror ishlaydi.

---

## 3. VPS (Ubuntu / Linux) ga deploy qilish

1. **Node.js 22** va **npm** o‘rnating.
2. Loyihani serverga yuklang va paketlarni o‘rnating:
   ```bash
   npm install
   ```
3. `.env` faylini yarating va huquqlarni cheklang:
   ```bash
   cp .env.example .env
   nano .env
   chmod 600 .env
   ```
4. Bazaga ulanish va jadvallarni tekshiring:
   ```bash
   npm run db:check
   npm run db:init
   ```
5. Frontendni build qiling va TypeScript tekshiruvidan o‘tkazing:
   ```bash
   npm run lint
   npm run build
   ```
6. Serverni ishga tushiring (`PORT=3000`, `NODE_ENV=production`):
   ```bash
   NODE_ENV=production npm start
   ```
   Doimiy ishlashi uchun **PM2** tavsiya etiladi:
   ```bash
   pm2 start "NODE_ENV=production npm start" --name agent-dashboard
   pm2 save
   ```
7. **Nginx** orqali HTTPS domen bilan `http://127.0.0.1:3000` ga reverse proxy qiling.

---

## 4. Deploydan keyingi tekshiruvlar (Checklist)

- [ ] **Redeploy**: Environment Variables o‘zgartirilgandan keyin qayta deploy qilindi.
- [ ] **Auth / Login**: Ilovaga Google hisob bilan kirish muvaffaqiyatli ishlayapti (Firebase Authorized Domains ichida server domeni qo‘shilgan).
- [ ] **`/database` sahifasi**:
  - [ ] Holat banneri **«Baza ulangan»** ko‘rsatyapti.
  - [ ] **«Ulanishni tekshirish»** tugmasi PostgreSQL versiyasi va latency (`ms`) ni qaytaryapti.
  - [ ] **Jadvallar holati** da `10 / 10` jadval va RLS qalqon belgisi ko‘rinyapti (agar yetishmasa — **«Jadvallarni yaratish»** tugmasini bosing).
- [ ] **Xavfsizlik**:
  - [ ] `.env` fayl git’ga tushmagan (`.gitignore` da `.env*` mavjud).
  - [ ] `SECRETS_ENCRYPTION_KEY` production muhitida o‘rnatilgan.
  - [ ] Browser DevTools → Network javoblarida DB parol yoki shifrlanmagan API kalitlar qaytmaydi.
- [ ] **API & Loglar**: Dashboard sahifalari (`/`, `/agent-chat`, `/groups`, `/reactions`, `/logs`, `/report`) xatosiz (`200 OK`) yuklanmoqda.

---

## 5. Tez-tez uchraydigan xatolar va yechimlar

| Xato | Sabab | Yechim |
|---|---|---|
| `ENOTFOUND tenant/user postgres.YOUR_PROJECT_REF not found` | `SQL_USER` da placeholder qolgan yoki eski env o‘zgaruvchi override qilmoqda | `SQL_USER=postgres.<PROJECT_REF>` ekanini tekshiring va serverni qayta ishga tushiring / Redeploy qiling |
| `SELF_SIGNED_CERT_IN_CHAIN` | `DATABASE_URL` da `sslmode=require` `rejectUnauthorized: false` ni bosib qo‘ygan | `SQL_*` alohida parametrlaridan foydalaning (`SQL_SSL=require`); loyiha `stripSslMode` bilan himoyalangan |
| `ENETUNREACH` | Direct host (`db.*.supabase.co`) IPv6 talab qiladi | `aws-0-eu-west-1.pooler.supabase.com` (**Session Pooler**, port `5432`) dan foydalaning |
| `Serverless muhitida .env fayliga yozib bo‘lmaydi` | Read-only filesystem (Vercel / Lambda) | O‘zgaruvchilarni platforma Environment Variables panelida kiriting |
| `401 Unauthorized` | Firebase domen ro‘yxatida yo‘q yoki token muddati tugagan | Firebase Console → Authentication → Settings → Authorized Domains ga domenni qo‘shing |
| `404` / `500` API xatolari | `DATABASE_URL`/`SQL_*` noto‘g‘ri yoki `npm run build` qilinmagan | Server loglarini tekshiring, `npm run db:check` va `npm run build` ishga tushiring |
