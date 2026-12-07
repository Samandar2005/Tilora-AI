# Tilora-AI

**Tilora AI** — O'zbekistondagi ingliz tili o'rganuvchilar (DTM B2/C1, IELTS, US Logistics/Dispatch, Elchixona Viza, IT va B2B o'quv markazlar) uchun mo'ljallangan **Telegram-First** aksent va og'zaki nutq murabbiyi.

## Asosiy Imkoniyatlar
* **60 Soniyalik Aksent Rentgeni:** O'zbek tilidan kelib chiqadigan Top-12 fonetik xatolar (`/θ/`, `/ð/`, `/w-v/`, `/h-x/`, `/p-f/`, `/r/`, oxirgi jarangsizlanish, `/ŋ/`, `/æ-e/`, `/ɪ-i:/`, urg'u, `schwa/linking`) bo'yicha so'zma-so'z rangli tahlil va artikulyatsion tavsiyalar.
* **4 Alifbo va Til Qo'llab-quvvatlashi:** O'zbek (Lotin va Kirill), Rus va Ingliz interfeyslari, US va UK aksent standartlari.
* **Hyper-Localized Ssenariylar:** DTM Milliy Sertifikat, IELTS Part 1–2–3, US Freight Dispatch, Elchixona viza suhbatlari, IT intervyular va kundalik muloqot.
* **Multi-Provider AI & Audio Arxitekturasi:**
  * **Multi-Provider LLM Router:** Avtomatik zaxira o'tish (`Gemini` <-> `Groq` -> `Cerebras` -> `OpenRouter`).
  * **RAM-Only Audio Pipeline:** Foydalanuvchi ovozlari diskka saqlanmaydi; faqat tezkor xotirada qayta ishlanib tozalanadi.
  * **STT / Aksent / TTS:** Deepgram Nova, Groq Whisper, Azure Speech Pronunciation Assessment, Gemini Multimodal Audio, self-hosted Kokoro-82M TTS va Cloudflare R2 statik audio keshi.
* **Go WebSocket Voice Gateway (`apps/voice-gateway`):** Real-vaqt audio oqimi va Toshkent (`UTC+5`) bo'yicha kunlik kvota nazorati.
* **CI/CD (`.github/workflows/`):**
  * `ci.yml` — `.env` xavfsizlik tekshiruvi (`secret-guard`), TypeScript `typecheck`/`build`, `Vitest` testlari, Python sintaksis va Go `vet`/`build`.
  * `deploy.yml` — Docker Compose va Cloudflare Pages uchun avtomatlashtirilgan deploy pipeline.

## Loyiha Tuzilmasi
```text
├── apps/
│   ├── api/            # Node.js (Fastify + TypeScript + Prisma + Bot + AI Integrations)
│   ├── tma-web/        # React + Vite Telegram Mini App (Cloudflare Pages)
│   ├── mobile/         # Flutter 3.47+ Mobil Ilova (Android/iOS, Oflayn SM-2, Opus 16kbps)
│   ├── voice-gateway/  # Go WebSocket Audio Splitter & Redis Quota Guard
│   └── kokoro-tts/     # Self-hosted Kokoro-82M ONNX TTS (FastAPI)
├── infra/
│   └── docker-compose.oracle.yml
└── .github/workflows/
```

## Ishga Tushirish

1. Muhit o'zgaruvchilarini sozlang:
   ```bash
   cp .env.example .env
   ```
2. Paketlarni o'rnating va tekshiring:
   ```bash
   npm ci
   npm --workspace @tilora/api run prisma:generate
   npm run typecheck
   npm run build
   npm test
   npm run stress:50
   ```
3. Backend API, Bot va Telegram Mini App ni lokal ishga tushirish:
   ```bash
   npm run dev:api
   npm run dev:tma
   npm run bot:poll
   ```
4. Flutter mobil ilovani tekshirish (`apps/mobile`):
   ```bash
   cd apps/mobile
   flutter analyze
   flutter test
   ```
4. Docker Compose orqali barcha servislarni ko'tarish:
   ```bash
   docker compose -f infra/docker-compose.oracle.yml --env-file .env up -d --build
   ```
