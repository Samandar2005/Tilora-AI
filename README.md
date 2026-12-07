# Tilora-AI

**Tilora AI v4.0 — Zero-Budget ($0 Start) & O'zbekiston Edition**

O'zbekistondagi ingliz tili o'rganuvchilar (DTM B2/C1, IELTS, US Logistics/Dispatch, Elchixona Viza, IT va B2B o'quv markazlar) uchun mo'ljallangan Telegram-First aksent va og'zaki nutq murabbiyi.

Loyiha arxitekturasi va 16 haftalik reja [Tilora_AI_Loyiha_Instruksiyasi-v4.docx](./Tilora_AI_Loyiha_Instruksiyasi-v4.docx) asosida qurilmoqda.

## Hozirgi Holat: 1-Bosqich Yakunlandi (Backend API, Prisma DB, Go Voice Gateway, Kokoro-82M & Oracle Compose)

* **Backend REST API (`apps/api`):** Fastify + TypeScript, Telegram `initData` HMAC-SHA256 Auth + HS256 JWT, Toshkent (`UTC+5`) kunlik kvota guard (1 aksent testi + 180s suhbat/kun), RAM-only audio tahlili, 14 ta mahalliylashtirilgan ssenariy va Waitlist API.
* **PostgreSQL & Prisma (`apps/api/prisma`):** `User`, `ConversationSession`, `DailyQuota`, `Subscription`, `PhonemeStat`, `Scenario`, `WaitlistEntry` modellari va `202612070001_init` migratsiyasi.
* **Self-Hosted TTS (`apps/kokoro-tts`):** ARM64/x86_64 mos ONNX Kokoro-82M FastAPI konteyneri (`$0` cheksiz US/UK ovoz) + Cloudflare R2 statik audio kesh (`r2Cache.ts`).
* **Go WebSocket Voice Gateway (`apps/voice-gateway`):** RAM-only audio buferi (diskka 0 MB) + Redis kvota guard.
* **Oracle Always Free Steki (`infra/docker-compose.oracle.yml`):** Bitta 24 GB RAM / 4 ARM OCPU VM da PostgreSQL, Redis, Kokoro-82M, Node API va Go Voice Gateway.

* **Multi-Provider Fallback LLM (`zeroBudgetRouter.ts`):** `Gemini` <-> `Groq` -> `Cerebras` -> `OpenRouter (:free)`
* **RAM-Only Audio Pipeline (`sttRouter.ts`, `ttsRouter.ts`, `accentAnalyzer.ts`):**
  * **STT:** `Deepgram Nova` -> `Groq Whisper-v3-turbo` -> `Azure F0` -> `Gemini Transcribe`
  * **Aksent:** `Azure Speech F0` (85% kvota chegarasida avtomatik almashuv) -> `Gemini Native Audio` (Prompt #4)
  * **TTS:** `Kokoro-82M` -> `Azure F0` -> `Deepgram Aura` -> `Gemini TTS`
* **Maxfiylik (`piiFilter.ts`):** Tashqi bepul API larga yuboriladigan matnlardan email, telefon raqamlari, `@handle` va `telegramId` tozalanadi; faqat anonim `session_uuid` ishlatiladi.
* **CI/CD (`.github/workflows/`):**
  * `ci.yml` — `.env` sirlar tekshiruvi (`secret-guard`), TypeScript `typecheck`, `build` va `Vitest` testlari har push/PR da ishlaydi.
  * `deploy.yml` — 1-bosqichdan boshlab Oracle Cloud Always Free (Docker Compose) va 3-bosqichdan Cloudflare Pages (TMA) uchun tayyor deploy pipeline.

## Ishga Tushirish

1. Muhit o'zgaruvchilarini sozlang:
   ```bash
   cp .env.example .env
   ```
2. Paketlarni o'rnating va tekshiring:
   ```bash
   npm ci
   npm run typecheck
   npm run build
   npm test
   ```
3. Jonli `$0` AI PoC va brauzer audio recorderini ishga tushiring:
   ```bash
   npm run poc:verify
   npm run poc:recorder
   ```
4. Backend API serverini lokal ishga tushirish (DB/Redis ixtiyoriy, bo'lmasa InMemory rejimda):
   ```bash
   npm --workspace @tilora/api run dev
   ```
5. Oracle Cloud Always Free VM da to'liq stekni ko'tarish:
   ```bash
   docker compose -f infra/docker-compose.oracle.yml --env-file .env up -d --build
   ```
