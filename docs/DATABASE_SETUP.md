# Database Setup — Supabase PostgreSQL (Session Pooler)

Ushbu qo‘llanma loyihani **Supabase PostgreSQL (Session Pooler — IPv4)** ma’lumotlar bazasiga ulash, SSL sozlamalarini to‘g‘ri boshqarish, jadvallarni tekshirish/yaratish va **pgAdmin 4** orqali ulanish tartibini tushuntiradi.

> **Xavfsizlik eslatmasi:** Bu hujjatda haqiqiy parol yoki kalitlar ishlatilmagan. Haqiqiy qiymatlarni faqat git’ga chiqmaydigan lokal `.env` faylida (`.gitignore` da `.env*` mavjud) yoki server Environment Variables bo‘limida saqlang.

---

## 1. Ulanish parametrlari (Session Pooler — IPv4)

| Parametr | Env nomi | Qiymat (namuna) |
|---|---|---|
| Host | `SQL_HOST` | `aws-0-eu-west-1.pooler.supabase.com` |
| Port | `SQL_PORT` | `5432` |
| Database | `SQL_DB_NAME` | `postgres` |
| User | `SQL_USER` | `postgres.YOUR_PROJECT_REF` |
| Password | `SQL_PASSWORD` | `YOUR_DB_PASSWORD` |
| SSL | `SQL_SSL` | `require` |
| Supabase Project URL | `SUPABASE_URL` | `https://YOUR_PROJECT_REF.supabase.co` |
| Connection URI (ixtiyoriy) | `DATABASE_URL` | `postgresql://postgres.YOUR_PROJECT_REF:YOUR_URL_ENCODED_PASSWORD@aws-0-eu-west-1.pooler.supabase.com:5432/postgres?sslmode=require` |

### Parolda maxsus belgilar bo‘lsa
- `.env` faylida `SQL_PASSWORD` qiymatini **yakka qo‘shtirnoq** (`'...'`) ichida yozing, shunda `$()`, `#` kabi belgilar shell yoki dotenv tomonidan buzilmaydi:
  ```env
  SQL_PASSWORD='YOUR_DB_PASSWORD'
  ```
- Agar `DATABASE_URL` ishlatsangiz, paroldagi maxsus belgilarni URL-encode qiling (`$` → `%24`, `(` → `%28`, `)` → `%29`, `@` → `%40`).
- Loyiha `SQL_HOST`, `SQL_DB_NAME`, `SQL_USER`, `SQL_PASSWORD` alohida berilganida ularni `DATABASE_URL` dan ustun qo‘yadi — bu URL-encoding bilan bog‘liq xatolarning oldini oladi.

---

## 2. Session Pooler vs Transaction Pooler vs Direct ulanish

| Xususiyat | Direct (`db.<ref>.supabase.co:5432`) | Session Pooler (`*.pooler.supabase.com:5432`) | Transaction Pooler (`*.pooler.supabase.com:6543`) |
|---|---|---|---|
| Tarmoq (IP) | Odatda faqat IPv6 | **IPv4 + IPv6** | IPv4 + IPv6 |
| Vercel / Ko‘pchilik VPS | Ko‘pincha ishlamaydi (`ENETUNREACH`) | **Tavsiya etiladi** | Serverless uchun ham mos |
| Prepared statements | Qo‘llab-quvvatlaydi | **Qo‘llab-quvvatlaydi** | Cheklangan (Drizzle/pg ehtiyotkorlik talab qiladi) |
| Drizzle Kit migrations / push | Ishlaydi (IPv6 bo‘lsa) | **To‘liq ishlaydi** | Tavsiya etilmaydi |
| User formati | `postgres` | `postgres.YOUR_PROJECT_REF` | `postgres.YOUR_PROJECT_REF` |

Shu sababli ushbu loyiha uchun **Session Pooler (`port: 5432`)** eng barqaror tanlovdir.

---

## 3. SSL sozlamalari va to‘qnashuvni oldini olish

Node.js `pg` (`node-postgres`) va `drizzle-kit` da keng tarqalgan muammo: agar `DATABASE_URL` oxirida `?sslmode=require` bo‘lsa va kodda `ssl: { rejectUnauthorized: false }` ham berilsa, `pg` URL ichidagi `sslmode` ni ustun qo‘yib, qat’iy sertifikat tekshiruviga o‘tib ketadi va `SELF_SIGNED_CERT_IN_CHAIN` xatosi chiqishi mumkin.

Loyihada bu muammo quyidagicha hal qilingan:
1. `src/db/index.ts`:
   - `resolveShouldUseSsl()` `.supabase.co`, `.pooler.supabase.com`, `sslmode=require`, `sslmode=verify-ca`, `sslmode=verify-full` va `.neon.tech` manzillarini avtomatik aniqlaydi.
   - `normalizeConnectionStringForSsl()` `useSsl = true` bo‘lganda `DATABASE_URL` dan `sslmode` parametrini olib tashlaydi va `ssl: { rejectUnauthorized: false }` ni aniq qo‘llaydi.
   - Serverless muhitida (`VERCEL` / `AWS_LAMBDA_FUNCTION_NAME`): `max: 3`, `idleTimeoutMillis: 10000`, `allowExitOnIdle: true`.
   - Doimiy VPS/Node serverda (`server.ts`): `max: 10`, `idleTimeoutMillis: 30000`, `allowExitOnIdle: false`.
2. `src/db/drizzle.config.ts`:
   - Xuddi shu `stripSslMode()` mantiqidan foydalanadi va `SQL_*` maydonlari to‘liq bo‘lsa, `DATABASE_URL` o‘rniga strukturalangan parametrlarni ishlatadi.
3. `src/views/DatabaseView.tsx` va `src/server/app.ts`:
   - Connection URI kiritilganda `.pooler.supabase.com` domeni avtomatik ravishda `SQL_SSL=require` deb aniqlanadi.

---

## 4. Jadvallarni tekshirish va yaratish buyruqlari

Loyiha root papkasida `.env` tayyor bo‘lgach quyidagi buyruqlardan foydalaning:

```bash
# 1. Bazaga ulanish, PostgreSQL versiyasi, jadvallar va RLS holatini tekshirish
npm run db:check

# 2. Barcha 10 ta jadval, unique index va RLS qoidalarini idempotent yaratish/yangilash
npm run db:init

# 3. (Ixtiyoriy) Drizzle schema orqali tekshirish va migratsiya fayllarini yaratish
npm run db:generate

# 4. (Ixtiyoriy) Drizzle Kit push orqali schema sinxronlash
npm run db:push
```

> **Muhim:** `npm run db:init` mavjud ma’lumotlarni o‘chirmaydi (`CREATE TABLE IF NOT EXISTS`, `CREATE UNIQUE INDEX IF NOT EXISTS`, `ALTER TABLE ... ENABLE ROW LEVEL SECURITY`).

### Boshqariladigan 10 ta jadval (barchasida RLS ON)

1. `users`
2. `agent_settings`
3. `gemini_api_keys`
4. `dashboard_configs`
5. `reaction_rules`
6. `telegram_groups`
7. `conversations`
8. `reaction_memory`
9. `app_logs`
10. `agent_chat_messages`

---

## 5. pgAdmin 4 orqali ulanish qadamlari

1. **pgAdmin 4** ni oching.
2. Chap panelda **Servers** ustiga o‘ng tugma bosing → **Register** → **Server...**
3. **General** bo‘limida:
   - **Name:** `Supabase Session Pooler`
4. **Connection** bo‘limida:
   - **Host name/address:** `aws-0-eu-west-1.pooler.supabase.com`
   - **Port:** `5432`
   - **Maintenance database:** `postgres`
   - **Username:** `postgres.YOUR_PROJECT_REF`
   - **Password:** `YOUR_DB_PASSWORD`
   - **Save password?** — shaxsiy kompyuterda ixtiyoriy
5. **Parameters** (yoki **SSL**) bo‘limida:
   - **SSL mode:** `require`
6. **Save** tugmasini bosing.
7. Ulangandan so‘ng **Databases → postgres → Schemas → public → Tables** bo‘limida barcha 10 ta jadvalni ko‘rasiz.

> **Eslatma:** Agar pgAdmin 4 da `tenant/user not found` xatosi chiqsa, **Username** oddiy `postgres` emas, balki `postgres.YOUR_PROJECT_REF` formatida kiritilganini tekshiring.
