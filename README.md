# Agent

Telegram AI agent uchun yagona boshqaruv paneli (React + Vite + Express + Cloud SQL PostgreSQL + GramJS MTProto).

## Ishga tushirish

```bash
npm i
npm run dev
```

Ishlab chiqarish (production) uchun:

```bash
npm run build
npm start
```

## Tekshiruv

```bash
npm run lint
npm run build
```

## Asosiy imkoniyatlar
- Google orqali kirish (Firebase Auth)
- Shaxsiy Telegram akkaunt ulanishi (`Sozlamalar → Telegram`)
- OmniRoute va cheksiz Gemini API kalitlar rotatsiyasi (`Sozlamalar → AI va Kalitlar`)
- Barcha sozlamalar, guruhlar, reaksiyalar, suhbat xotirasi va loglar Cloud SQL (PostgreSQL) bazasida saqlanadi
