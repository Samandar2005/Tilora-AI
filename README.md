# Tilora-AI

**Tilora AI v4.0 — Zero-Budget ($0 Start) & O'zbekiston Edition**

O'zbekistondagi ingliz tili o'rganuvchilar (DTM B2/C1, IELTS, US Logistics/Dispatch, Elchixona Viza, IT va B2B o'quv markazlar) uchun mo'ljallangan Telegram-First aksent va og'zaki nutq murabbiyi.

Loyiha arxitekturasi va 16 haftalik reja [Tilora_AI_Loyiha_Instruksiyasi-v4.docx](./Tilora_AI_Loyiha_Instruksiyasi-v4.docx) asosida qurilmoqda.

## Hozirgi Holat: 0-Bosqich ($0 AI PoC + CI/CD)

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
