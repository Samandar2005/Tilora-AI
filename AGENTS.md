# Tilora AI — AI Dasturlash Agentlari Uchun Loyiha Yo'riqnomasi (`AGENTS.md`)

> **Maqsad:** Ushbu hujjat `Tilora-AI` repozitoriyasida ishlaydigan har qanday AI assistent uchun yagona kontekst, qat'iy texnik/xavfsizlik qoidalari va joriy holat xaritasidir. Har bir bosqich yoki muhim o'zgarishdan keyin ushbu fayl yangilanishi va GitHub'ga push qilinishi shart.

---

## 1. Loyiha Maqsadi va Manba Hujjat
* **Asosiy texnik-biznes spetsifikatsiya:** `Tilora_AI_Loyiha_Instruksiyasi-v4.docx`
* **Telegram Bot:** `@tiloraAi_bot`
* **Qo'llab-quvvatlanadigan tillar (`UiLang`):** `uz_latn`, `uz_cyrl`, `ru`, `en`
* **Aksent standartlari (`AccentTarget`):** `US`, `UK`
* **Segmentlar:** DTM Milliy Sertifikat (B2/C1), IELTS Speaking, US Logistics/Dispatch, Elchixona Viza (F1/J1/B1/B2), IT/Upwork/Turizm, B2B O'quv Markazlari.

---

## 2. Qat'iy Qoidalar (Hech Qachon Buzilmasin!)
1. **Maxfiylik va Sirlar (Git Safety):**
   * `.env` fayllari va hech qanday API kalit/token Gitga qo'shilmaydi (`.gitignore` + CI `secret-guard`).
   * Har bir commit/push dan oldin `git diff --cached` va `git grep --cached` bilan sirlar yo'qligini tekshiring.
2. **Gemini Kalitlarini Rotatsiya Qilmaslik (`3.3`-bo'lim):**
   * `APP_ENV` (`development`, `staging`, `production`, `content`) ga qarab `getActiveGeminiKey()` faqat bitta kalitni tanlaydi.
   * Production'da `429` xatosi chiqqanda boshqa Gemini kalitga emas, boshqa provayderlarga (`Groq -> Cerebras -> OpenRouter`) o'tiladi.
3. **PII Filtri va O'RQ-547 (`6.2`-bo'lim):**
   * Tashqi bepul AI API larga foydalanuvchining ismi, telefoni, emaili yoki `telegramId` si **ASLO yuborilmaydi** — `apps/api/src/security/piiFilter.ts` orqali tozalanib, faqat anonim `sessionUuid` uzatiladi. Yangi AI endpoint yozganda foydalanuvchini `server.ts` dagi `loadUser()` orqali oling (filtr ismni shundan biladi).
   * Gemini so'rovlarida `store: false` belgilanadi.
4. **RAM-Only Audio (`4.3`-bo'lim):**
   * Foydalanuvchi ovoz fayllari diskka yoki bulutga saqlanmaydi; faqat RAM/`tmpfs` da ishlanib darhol tozalanadi (`Buffer.fill(0)` / Go `clear(raw)`).
5. **Ommaviy `README.md` Qoidasi:**
   * `README.md` da loyihaning ichki "zero-budget / $0 start" moliyaviy strategiyasi haqida yozilmasin — `README.md` faqat texnik arxitektura va ishga tushirish hujjati sifatida yuritiladi.
6. **GitHub Auto-Push va Hujjatni Yangilash:**
   * Har bir tasdiqlangan o'zgarishdan keyin `typecheck`, `build` va `test` ni yurgizing, ushbu `AGENTS.md` dagi joriy holatni yangilang, commit qiling va `origin master` (`https://github.com/Samandar2005/Tilora-AI.git`) ga push qiling.

---

## 3. Hozirgi Texnik Stek va Faol Modellar
* **Monorepo:** npm workspaces (`apps/api`, `apps/tma-web`) + Flutter (`apps/mobile`) + Go (`apps/voice-gateway`) + Python (`apps/kokoro-tts`, `training/`) + `infra/`.
* **Backend API (`apps/api`):** Node.js 22/24, TypeScript, Fastify v5, Prisma v6 (PostgreSQL), ioredis, `@google/genai` v3.7.0, Zod, Vitest.
* **Telegram Mini App (`apps/tma-web`):** React 19, Vite 6, TypeScript, 4-alifbo i18n, WebAudio 16kHz PCM WAV & continuous VAD hands-free yozuvchi, dual-voice ijro, HTML5 1080×1920 Canvas Stories generatori.
* **Flutter Mobile (`apps/mobile`):** Flutter 3.47.7 / Dart 3.13.5 MVVM arxitekturasi; mikrofondan xotirada 16kHz PCM yozish (`record`), serverdan kelgan ovozni ijro etish (`audioplayers`), token Keychain/Keystore'da (`flutter_secure_storage`), oflayn qoidalar, imtihon topshiriqlari va so'z takrorlash (`shared_preferences`), 4 alifbo.
* **Faol LLM/Audio Modellar (`.env.example` & `env.ts`):**
  * Google AI Studio (bitta kalit ichida model zanjiri): `gemini-4-hydrogen` / `gemini-3.5-flash-lite` / `gemma-4-31b-it` | STT: `gemini-3.5-transcribe` | TTS: `gemini-3.8-flash-lite-tts`
  * 1-Qator (Speaking): `Groq` (`openai/gpt-oss-120b` -> `llama-3.3-70b-versatile`, Whisper `whisper-large-v3-turbo`) -> `Cerebras` (`gpt-oss-120b` -> `qwen-3.8-27b`, 5 RPM guard) -> `SambaNova`
  * 3-Qator (Kunlik/Haftalik Zaxira): `OpenRouter` (`:free` / `openrouter/free`), `Z.ai` (`glm-4.7-flash`), `Cloudflare Workers AI` (`10k neuron/kun` + Whisper), `GitHub Models`, `Token Harbor` (7 kunlik), `NVIDIA NIM` (faqat `dev/staging/content`)
  * 4-Qator (Bir Martalik Kredit Buferi): `Tooken Club`, `Baseten`, `Alibaba Qwen` (90 kun), `Scaleway`, `Fireworks AI`, `Nebius AI`, `Unikey`, `OpenCode Zen`
  * Self-Hosted TTS: `Kokoro-82M` (`kokoro-onnx`, ARM64/x86_64 Docker)

---

## 4. Kataloglar va Asosiy Fayllar Xaritasi
* `apps/api/prisma/schema.prisma` & `migrations/` — `User` (`username`, `email`, `displayName`, `passwordHash`, `avatarUrl`, `cefrScore`, `sessionsCount`, `avgIntelligibility`), `ChatThread`, `UserVocabWord`, `UserMemoryProfile`, `ConversationSession`, `DailyQuota`, `Subscription`, `PhonemeStat`, `Scenario`, `WaitlistEntry` (`202612070001_init`, `202612070002_accounts_and_threads`, `202612070003_vocab_and_memory`, `202612180001_daily_streak`, `202612250001_daily_usage_metrics`, `202612250002_session_version`, `202612250003_exams`, `202612250004_personal_coach`, `202612250005_talk_summary`, `202612250006_bot_reminders`, `202612250007_sound_courses`, `202612250008_own_scenes`, `202612250009_live_talks`, `202612250010_study_groups`)
* `apps/api/src/config/env.ts` — Zod env validatsiyasi va rol bo'yicha bitta Gemini kalit tanlash
* `apps/api/src/config/startupGuard.ts` — Ochiq dev sirlar, qisqa sir, webhook sirisiz bot yoki production build ichida `APP_ENV=development` bo'lsa serverni ishga tushirmaydi
* `apps/api/src/auth/passwordAuth.ts` & `telegramAuth.ts` — `scrypt` parol xeshlash + Telegram `initData` HMAC-SHA256 + 30 kunlik HS256 JWT
* `apps/api/src/auth/passwordReset.ts` & `services/mailer.ts` — Bazaga yozilmaydigan, bir martalik parol tiklash havolasi (parol xeshiga bog'langan imzo, 30 daqiqa) va SMTP orqali xat (`SMTP_URL`, `MAIL_FROM`)
* `apps/api/src/store/openStore.ts` — API va alohida bot uchun umumiy baza ulanishi (Postgres yoki lokal fayl)
* `apps/api/src/domain/cefrProgress.ts` & `vocabEngine.ts` — Suhbatlar asosida dinamik CEFR (`A1`..`C2`), kuniga 10 ta so'z va har so'zga 10 tadan gap tuzuvchi + chatda ishlatilishini aniqlovchi dvigatel
* `apps/api/src/domain/learnerText.ts` — Matn uchun nutq soniyasi bahosi va gap o'quvchining o'ziniki ekanini (CEFR uchun yaroqliligini) aniqlash
* `apps/api/src/integrations/learnerMemoryAi.ts` — Chatlar, fonetik xatolar va lug'at asosida foydalanuvchi xotirasini (`UserMemoryProfile`, PII-tozalangan) tahlil qilib, keyingi barcha chatlarga uzatuvchi alohida AI agent
* `apps/api/src/security/piiFilter.ts` & `personNames.ts` — PII ni `[NAME]` kabi belgilarga almashtiruvchi va javobda serverning o'zida qaytaruvchi filtr, anonim `sessionUuid`
* `apps/api/src/services/attemptLimiter.ts` — Kirish va ro'yxatdan o'tish urinishlarini cheklovchi (Redis yoki xotira)
* `apps/api/src/domain/phonetics.ts` — Top-12 O'zbek L1 fonetik qoidalar (4 tilda), 15 ta test gapi va har kuni boshqa 3 tasini (avval eng zaif tovushga) tanlash
* `apps/api/src/domain/sounds.ts` — Azure tovush kodlarini 12 qoidaga bog'lash, so'zni buzgan tovushni topish, tovush bo'yicha oxirgi ~10 natija o'rtachasi
* `apps/api/src/domain/soundCourse.ts` & `routes/soundRoutes.ts` — 12 tovushning har biriga 5 bosqichli kurs: juft so'zlar, so'zlar, gaplar, savollar, o'tish chegaralari (`/api/v1/sounds/:ruleId/course|steps|say`)
* `apps/api/src/domain/voices.ts` — 4 ta so'zlovchi (`woman`, `man`, `woman2`, `man2`) va ularning har bir TTS xizmatidagi ovozi
* `apps/api/src/routes/wordRoutes.ts` & `integrations/sentenceCheck.ts` — O'z so'zini qo'shish va u bilan tuzilgan gapni tekshirish (`/vocab/words/:id/sentence`)
* `apps/api/src/domain/levelGuide.ts` & `talkMemory.ts` — Suhbatdosh har CEFR darajasida qanday gapirishi va uzun suhbatdan nimani eslashi (oxirgi 12 qator to'liq, oldingilari qisqa)
* `apps/api/src/domain/uzbekAccentCalibration.ts` — 12 juft O'zbek-L1 akustik chalg'ish matritsasi (`UZ_L1_CONFUSION_MATRIX`), real-hayot suhbat kontekstlari, so'z qismi xatosini ko'rsatish (`pinpoint_fixes`), yangi variantlar (`alternative_variants`) va maqtovsiz tabiiy mentor prompti
* `apps/api/src/domain/scenarios.ts` & `seedScenarios.ts` — 14 ta mahalliylashtirilgan ssenariy
* `apps/api/src/domain/scenes.ts` (rol ovozi, birinchi gap, maqsadlar, iboralar; katalogdagi 14 ta va o'quvchi o'zi tuzgan vaziyatlar), `integrations/sceneMaker.ts` (yozilgan matndan vaziyat tuzuvchi AI), `services/sceneBook.ts` & `routes/sceneRoutes.ts` — `/scenarios`, `/scenes`, `/chat/turn`, `/chat/voice-turn` va Go shlyuz uchun `/internal/voice-turn`
* `apps/api/src/prompts/tiloraPrompts.ts` — 4 ta System Prompt (Roleplay, DTM/IELTS, Azure Coach, Gemini Native Audio)
* `apps/api/src/integrations/zeroBudgetRouter.ts`, `smartCostRouter.ts`, `providerCooldown.ts` & `jsonExtractor.ts` — 18 ta provayderli 4-qatorli Task-Aware LLM fallback router, `402`/`400` himoya, `<think>`/JSON tozalovchi, Cerebras RPM va Cloudflare neuron limiterlari, Redis-gibrid cooldown va `/api/v1/internal/providers/status` telemetriyasi
* `apps/api/src/routes/talkRoutes.ts`, `integrations/talkPartner.ts` & `services/talkThread.ts` — Suhbat navbati: `/api/v1/coach/turn` oqim bilan (NDJSON: `heard`, `reply`, `analysis`), "Nega?" (`/coach/explain`), suhbat xulosasi (`/coach/conversations/:id/summary`), iborani saqlash (`POST /vocab/words`). Bitta suhbatdagi yozuvlar `inThreadOrder` orqali navbat bilan saqlanadi
* `apps/api/src/routes/liveRoutes.ts` (WebSocket `/api/v1/live`), `services/liveTalk.ts` (bitta qo'ng'iroq: chegara, jimlik, saqlash), `integrations/geminiLive.ts` (`gemini-live-1`) & `prompts/livePrompt.ts` — Pro uchun telefondagidek jonli suhbat. Kalit va ovoz faqat server orqali o'tadi, ovoz saqlanmaydi
* `apps/api/src/routes/groupRoutes.ts`, `domain/homework.ts` (vazifa turlari, ball hisobi, guruh kodi), `services/homework.ts` (ilovada bajarilgan ishni vazifaga yozish, guruh hisoboti), `services/groups.ts` (taklif kodi), `integrations/homeworkMarker.ts` (ovozli javobni baholovchi va so'zlar ro'yxatini tushuntiruvchi AI) & `services/xlsx.ts` (kutubxonasiz Excel fayl) — O'qituvchi guruhlari va uy vazifasi (`/api/v1/groups`, `/api/v1/homework`)
* `apps/api/src/integrations/liveVoiceCoach.ts` — Variant B Real-Time Ikki Ovozli Yordamchi va Suhbatdosh (`better_native_variant`, `alternative_variants`, `pinpoint_fixes`, `turn_status`, `ai_partner_reply`, `next_reply_ideas` + `MadinaNeural`/`Kore` o'zbekcha ayol ovozi va `AriaNeural`/`SoniaNeural`/`Kore` inglizcha ayol ovozi)
* `apps/api/src/training/datasetCollector.ts` — Rozilik asosidagi (`optInDataset`) PII-tozalangan WAV + `manifest.jsonl` o'quv dataset yig'uvchisi
* `apps/api/src/audio/ramTranscoder.ts` — WebM/OGG/MP4 -> 16kHz PCM WAV RAM-pipe transkoderi (`0 MB` disk)
* `apps/api/src/bot/telegramBot.ts` (buyruqlar, ovozli va yozma suhbat, so'z testi), `botCopy.ts` (bot matnlari 4 tilda), `telegramApi.ts`, `reminders.ts` (kunlik eslatma) & `runPolling.ts` — `@tiloraAi_bot`. Webhook ham, long-polling ham bitta `app.tiloraBot` dan o'tadi (`index.ts` da dev rejimda avto-ishlaydi)
* `apps/api/src/services/talkTurn.ts` — Suhbatning bitta navbati (web, mobil va bot uchun umumiy) & `dailyWords.ts` — kunning 10 ta so'zi, qaysi mijoz birinchi so'rasa ham bir marta
* `apps/api/src/domain/exams.ts`, `integrations/examGrader.ts` & `routes/examRoutes.ts` — To'liq sinov imtihonlari: 6 tadan savollar to'plami, ballar hisobi, AI baholovchi va `/api/v1/exams` endpointlari
* `apps/api/src/domain/mistakes.ts`, `dailyPlan.ts`, `weekReport.ts`, `learnerFacts.ts`, `services/mistakeNotebook.ts` & `routes/coachRoutes.ts` — Shaxsiy ustoz: xatolar daftari, kunlik reja, haftalik hisobot, AI xotirasini tahrirlash (`/api/v1/mistakes`, `/plan/today`, `/report/week`, `PATCH /memory/profile`)
* `apps/api/src/audio/speechRhythm.ts` — Javobdagi pauzalar va gapirish tezligini ovozning o'zidan o'lchash
* `apps/api/src/services/spokenAnswer.ts` — Ovozli javobni matn, sur'at va tushunarlilikka aylantirish (imtihon va uy vazifasi uchun umumiy)
* `apps/api/src/routes/routeKit.ts` — Yangi endpointlar alohida `routes/*.ts` fayllarida yoziladi, umumiy narsalarni (kirish, kvota, AI zanjirlari) shu beradi
* `apps/api/src/integrations/azureF0.ts` & `accentAnalyzer.ts` — Azure F0 (85% chegarada Gemini Native Audio ga o'tadi). Ovozni eshitadigan xizmat bo'lmasa ball berilmaydi (`503 PRONUNCIATION_UNAVAILABLE`)
* `apps/api/src/integrations/sttRouter.ts`, `ttsRouter.ts`, `r2Cache.ts` — STT/TTS fallback (RAM kesh, `gemini-3.8-flash-lite-tts` <-> `gemini-3.8-flash-tts`, `401/403` cooldown) va Cloudflare R2 kesh
* `apps/api/src/services/quotaGuard.ts`, & `accountService.ts` — Toshkent (`UTC+5`) kunlik kvota guard, akkaunt/profil/CEFR progression va faqat lokal (`APP_ENV=development` + `SEED_PRO_PASSWORD`) seed PRO akkaunt (`samandar_pro`)
* `apps/api/src/store/tiloraStore.ts` — `PrismaTiloraStore`, `InMemoryTiloraStore` va zero-DB dev uchun diskka matnli chat/profil saqlovchi `FileBackedTiloraStore`
* `apps/api/src/server.ts` & `index.ts` — Fastify REST API serveri (`/api/v1/auth/register`, `/api/v1/auth/login`, `/api/v1/account/me`, `/api/v1/account/profile`, `/api/v1/coach/conversations`, `/api/v1/vocab/daily`, `/api/v1/vocab/words/:id/examples`, `/api/v1/memory/profile`, `/api/v1/memory/analyze`, `/api/v1/coach/live-voice-turn`, `/api/v1/chat/voice-turn`, `/api/v1/bot/webhook`)
* `apps/api/src/poc/stressTest50.ts` — 50 parallel sessiyali `429` stress-testi
* `apps/kokoro-tts/` — Self-hosted ONNX + Edge Neural (`uz-UZ-MadinaNeural`, `en-US-AriaNeural`, `en-GB-SoniaNeural`, `ru-RU-SvetlanaNeural`) ayol AI TTS servisi (`npm run dev:tts`, `:8001`)
* `apps/voice-gateway/` — Go WebSocket RAM-only audio shlyuzi va Redis kvota guard
* `apps/tma-web/` — React 19 + Vite 6 Web & Telegram Mini App. 5 bo'lim: `TodayView` (bugungi reja), `TalkView` (jonli suhbat), `WordsView` (lug'at, `MistakesPanel` xatolar daftari, ikkalasi `CardReview` kartochkalari bilan takrorlanadi), `SoundsView` (talaffuz testi + 12 tovush), `ScenesView` (roleplay va imtihon) hamda to'liq ekranli `ExamView` + `ExamReport` (sinov imtihoni va hisoboti). Umumiy qismlar: `components/ui.tsx` (Sheet, Segmented, ListenButton, Avatar), `VoiceDock.tsx` (mikrofon/yozish paneli), `Feedback.tsx`, `lib/gpu.ts` (butun ilovaning yagona WebGL2 kanvasi, chizish sikli, 3D narsani suratga olish), `Silk.tsx` + `lib/silk.ts` (abr ipagi; WebGL bo'lmasa `lib/abr.ts` yassi naqshi), `Model.tsx` + `lib/mouth.ts` (12 tovushni ko'rsatuvchi 3D og'iz) + `lib/solids.ts` (19 ta 3D buyum, faqat ma'lumot), `lib/pictures.ts` (imtihon savollari uchun 18 ta 3D sahna), `SoundCourse.tsx` (tovush kursi), `MelodyPractice.tsx` + `lib/pitch.ts` (ohangni qurilmaning o'zida o'lchash va solishtirish), `WordSentence.tsx` (o'z so'zi bilan gap), `LiveCallView.tsx` + `lib/liveCall.ts` (jonli suhbat ekrani, ovozni uzluksiz ijro etish va bo'lish), `SceneRoom.tsx` (bitta vaziyat: maqsadlar, iboralar, xulosa) + `OwnScene.tsx` (o'z vaziyatini tuzish), `TeacherView.tsx` (o'qituvchi sahifasi), `HomeworkList.tsx` + `HomeworkSpeak.tsx` (o'quvchining vazifalari), `GroupsSection.tsx` (guruhga kod bilan qo'shilish), `lib/motion.ts` (ekranlararo o'tish, kartani ushlash va otish, `celebrate`), `CountUp.tsx`, `lib/split.tsx` (bo'laklab yuklash), `i18n/` (har til alohida fayl, `loadLanguage`), `Icon.tsx`. 1000 px dan kengda chap yon panel, torda pastki navigatsiya
* `apps/mobile/` — Flutter mobil ilovasi: `lib/config/api_address.dart` (reliz faqat `https://`, `--dart-define=API_BASE_URL`), `lib/domain/use_cases/speech_capture.dart` (ovozni sezish, WAV xotirada), `lib/ui/features/coach` (jonli suhbat), `lib/ui/features/auth` (kirish, sessiya), `lib/l10n/app_strings.dart` (barcha matnlar 4 tilda). Reliz imzosi `android/key.properties` dan
* `training/` — 4-qatlamli O'zbek Aksent AI O'qitish quvuri (`spoken_labels.py` — yorliq faqat aslida aytilganidan olinadi, `fetch_public_datasets.py`, `train_whisper_lora.py`, `train_phoneme_gop.py`, `export_gemini_sft.ts`, `test_training_pipeline.py`, `requirements.txt`, `README.md`)
* `infra/docker-compose.oracle.yml` & `infra/caddy/Caddyfile` — Oracle VM uchun Docker Compose steki; tashqariga faqat Caddy (80/443, avtomatik HTTPS, `API_DOMAIN`) ochiq, `/api/v1/internal/*` yopiq
* `.github/workflows/ci.yml` & `deploy.yml` — CI/CD pipeline'lar

---

## 5. Tekshiruv Buyruqlari
```bash
npm --workspace @tilora/api run prisma:generate
npm run typecheck
npm run build
npm test
npm run stress:50
# PrismaTiloraStore testlari faqat migratsiya qilingan bo'sh Postgres bilan ishlaydi (CI'da avtomatik):
# TEST_DATABASE_URL=postgresql://... npm --workspace @tilora/api test
python -m py_compile apps/kokoro-tts/app.py training/fetch_public_datasets.py training/train_whisper_lora.py training/train_phoneme_gop.py training/spoken_labels.py training/test_training_pipeline.py
python -m unittest discover -s training -p "test_*.py" -v
npm run training:fetch-datasets
npm run training:export-sft
cd apps/mobile && flutter analyze && flutter test
# Reliz: avval android/key.properties (apps/mobile/README.md), usiz build ataylab to'xtaydi
flutter build appbundle --release --dart-define=API_BASE_URL=https://<API_DOMENI>
```

---

## 6. Bosqichlar Holati va Tarix
* **[Yakunlandi] 0-Bosqich:** Loyiha tahlili, monorepo karkasi, PII filtri, Top-12 fonetika, 4 ta System Prompt, Multi-provider LLM/STT/TTS/Accent routerlari, jonli API PoC (`poc:verify`, `poc:recorder`), GitHub CI/CD.
* **[Yakunlandi] 1-Bosqich:** Prisma sxemasi (`PhonemeStat`, `Scenario`, `WaitlistEntry` qo'shildi) va SQL migratsiya, 14 ta ssenariy seed, Telegram `initData` Auth + JWT, Toshkent (`UTC+5`) QuotaGuard, R2 kesh, Fastify API serveri, Kokoro-82M TTS konteyneri, Go Voice Gateway, `infra/docker-compose.oracle.yml` va `14/14` Vitest testlari.
* **[Yakunlandi] 2-Bosqich:** `ramTranscoder.ts` (WebM/OGG/MP4 -> 16kHz PCM WAV `ffmpeg` RAM pipe + `fill(0)` tozalash), `apps/api/Dockerfile` ga `ffmpeg`, Go `http.Transport` ulanish puli, `18/18` Vitest testlari va `50/50` parallel sessiyali `429` stress-testi (`max: 99ms`, `0 MB` disk).
* **[Yakunlandi] 3-Bosqich:** `apps/tma-web` (React 19 + Vite 6 Telegram Mini App: `#1B365D`/`#0D7377` brend dizayni, 4 alifbo i18n, 60s Aksent Rentgeni + 16kHz PCM WAV yozuvchi, Top-12 qoidalar kutubxonasi, 1080×1920 9:16 Viral Stories kartasi generatori, Roleplay & Imtihon arenasi, Pro Waitlist modali va `APP_ENV=development` uchun `/api/v1/auth/dev`).
* **[Yakunlandi — Server/To'lovsiz qismi] 4/5-Bosqich Kodi:** `@tiloraAi_bot` webhook & long-polling dvigateli (`telegramBot.ts`), TMA ovozli Roleplay + Imtihon Band Score UI (`/api/v1/chat/voice-turn`), `smartCostRouter.ts` (80/20 Pro routing), `b2bTeachers.ts` (UTF-8 BOM CSV eksport), hamda `apps/mobile` Flutter ilovasi (SM-2 lug'at, oflayn DTM/IELTS/Shadowing, Opus/VAD/RNNoise/Auto-Resume, 4 alifbo).
* **[Yakunlandi] 6-Bosqich (Variant B Dual-Voice Live Coach & O'zbek Aksent AI O'qitish):**
  * Backend `POST /api/v1/coach/live-voice-turn` (`liveVoiceCoach.ts` + `uzbekAccentCalibration.ts`): 12 juft O'zbek-L1 akustik chalg'ish matritsasi bilan tahlil qilib, parallel ravishda **Northern Uzbek (`gemini-3.8-flash-lite-tts`) tushuntirish audiosi** va **US/UK inglizcha talaffuz namunasi**ni yaratadi (`store: false`, PII-tozalangan).
  * 4-qatlamli O'zbek Aksent AI o'qitish quvuri: `datasetCollector.ts` (opt-in PII-siz `WAV` + `manifest.jsonl`), `training/fetch_public_datasets.py` (internetdan `changelinglab/speechaccentarchive-pr` `uzbek1..3` + qardosh L1 hamda `mispeech/speechocean762` `apache-2.0` -> 78 ta `16kHz` WAV / 24.05 MB bootstrap qilindi), `training/train_whisper_lora.py`, `training/train_phoneme_gop.py`, `training/export_gemini_sft.ts` (`78` ta umumiy va `60` ta tijorat SFT namunasi eksport qilindi).
  * `apps/tma-web` (`LiveVoiceCoach.tsx`, `speechFallback.ts`, tezkor 2-bosqichli `skipTts` + `/api/v1/coach/speak-uz` oqimi, 700ms VAD) va `apps/mobile` (`LiveCoachView`, `sendLiveVoiceCoachTurn`) da asosiy birinchi tab sifatida real-vaqt ikki ovozli interaktiv murabbiy + suhbatdosh (vaziyat sozlash, `better_native_variant` o'sish tavsiyasi, xatoni tuzatib suhbatni davom ettirish `needs_repair -> fixed_and_continue` oqimi, `next_reply_ideas` va `attempts: 1`/`maxRetries: 0` + model cooldown orqali 34s SDK kutishisiz ishlash) ishga tushirildi.
  * Tekshiruvlar (6-bosqich): API `28/28`, TMA `2/2`, Python training `4/4`, Flutter `4/4` (`flutter analyze` 0 xato), `stress:50` `50/50` (`0 MB` disk), `py_compile` muvaffaqiyatli.
* **[Yakunlandi] 7-Bosqich (Akkaunt Tizimi, Avatar, Dinamik CEFR Darajasi va Chatlarni Saqlab Davom Ettirish):**
  * Backend & DB: `User` profiliga `username`, `email`, `displayName`, `passwordHash` (`scrypt`), `avatarUrl`, `cefrScore`, `sessionsCount`, `avgIntelligibility` va saqlangan suhbatlar uchun `ChatThread` modeli/migratsiyasi (`202612070002_accounts_and_threads`) qo'shildi. Zero-DB dev rejimda audio fayllarni yozmasdan profil va suhbatlarni `.data/tilora-dev-store.json` da saqlovchi `FileBackedTiloraStore` va tayyor seed qilingan PRO akkaunt (`samandar_pro` / `samandar@tilora.uz`) yaratildi.
  * API Endpointlar: `POST /api/v1/auth/register`, `POST /api/v1/auth/login`, `GET /api/v1/account/me`, `PATCH /api/v1/account/profile` (avatar rasm yuklash), `GET/POST/DELETE /api/v1/coach/conversations`, hamda suhbatlardan `cefrProgress.ts` orqali dinamik CEFR o'sishi (`userProgress`).
  * `apps/tma-web`: `AccountModal.tsx` (ro'yxatdan o'tish, kirish, 220x220 rasm kesish/almashtirish, CEFR progress bar, Top-12 fonema statistikasi), brauzer yangilanganda ham token va faol chatni tiklab beruvchi `LiveVoiceCoach` + `RoleplayArena` saqlangan suhbatlar paneli (`Saqlangan suhbatlar` & `Davom ettirish`).
  * Tekshiruvlar: API `31/31`, TMA `2/2`, Python training `4/4`, Flutter `4/4` (`flutter analyze` 0 xato), `stress:50` `50/50` (`0 MB` disk), `py_compile` muvaffaqiyatli.
* **[Yakunlandi] 8-Bosqich (Kunlik 10 ta Yangi So'z & 10 ta Gap, Chat-Lug'at Halqasi va Alohida Shaxsiy AI Xotira Tahlilchisi):**
  * Backend & DB: `UserVocabWord` va `UserMemoryProfile` jadvallari/store metodlari qo'shildi (`202612070003_vocab_and_memory` hamda `FileBackedTiloraStore`).
  * `vocabEngine.ts`: Foydalanuvchining joriy `cefrLevel` darajasi va `learningGoal`/mavzusiga qarab kuniga **10 ta yangi so'z** yaratadi (`GET /api/v1/vocab/daily`, `POST /api/v1/vocab/daily/generate`), har bir so'zni ochganda unga mos **10 ta gap** (`POST /api/v1/vocab/words/:id/examples`) tuzib saqlaydi, hamda suhbatlarda shu so'zlar ishlatilganini aniqlab (`usageCountInChat` + `+6 XP`) chatda qo'llashni rag'batlantiradi.
  * `learnerMemoryAi.ts`: PII-tozalangan alohida AI agent barcha chatlar, fonetik xatolar va lug'atni tahlil qilib `UserMemoryProfile` (`personaSummary`, `knownFacts`, `strengths`, `weaknesses`, `recommendedFocus`, `coachDirective`) ni saqlaydi va yangi/davom etayotgan har bir chatga (`liveVoiceCoach` + `Roleplay`) avtomatik uzatadi (`GET /api/v1/memory/profile`, `POST /api/v1/memory/analyze`).
  * `apps/tma-web`: 5-tabli navigatsiyaga `VocabularyLab.tsx` (`So'zlar` — 10 so'z, 10 ta gap, "Ovozli AI da mashq"), `LiveVoiceCoach.tsx` ichida AI Xotira + nishon so'zlar paneli va `AccountModal.tsx` ichida shaxsiy AI tahlil kartasi ulandi.
  * Gemini API Barqarorligi (`400 <10s` & `503` Failover): Barcha `@google/genai` mijozlarida minimal `timeout >= 10_000ms` (`12s`) o'rnatildi hamda `liveVoiceCoach.ts` va `accentAnalyzer.ts` da Gemini `503 UNAVAILABLE` / `429` paytida 45s cooldown + `Groq whisper-large-v3-turbo` -> `Groq gpt-oss-120b / Cerebras / OpenRouter` zaxira zanjiriga avtomatik o'tish ishga tushirildi.
  * Tekshiruvlar: API `34/34`, TMA `2/2`, `stress:50` `50/50` (`0 MB` disk audio, `max: 122ms`).
* **[Yakunlandi] 9-Bosqich (18 ta Bepul va Bir Martalik Kreditli AI Provayderlarga Moslashtirish):**
  * `env.ts` & `.env.example`: barcha 18 ta provayder uchun konfiguratsiya, karta bilan ochiladigan `OpenRouter` (`1000 RPD`), `Cerebras` (`CEREBRAS_RPM_LIMIT` 5->30), `SambaNova` (`$5`) yo'riqnomalari, `NVIDIA_NIM_ALLOW_PROD=false` litsenziya himoyasi, `ALIBABA_QUOTA_EXPIRES_AT`, hamda Google AI Studio bitta kalit ichidagi model zanjiri (`GEMINI_ANALYSIS_MODEL` / `GEMINI_FLASH_MODEL` / `GEMINI_FLASH_LITE_MODEL` / `GEMINI_GEMMA_MODEL`) qo'shildi.
  * `providerCooldown.ts` + `index.ts`: ko'p darajali cooldown (`rpm_burst`, `daily_limit`, `weekly_limit`, `credit_exhausted`, `auth_or_retired`), ketma-ket `2` ta transient timeout karantini (`recordTransientFailure`), EWMA kechikish kuzatuvi (`avgLatencyMs`), Redis (`SCAN`/`SET PX`/`HINCRBY`) persistence, lokal RPM token-bucket (Cerebras/GitHub/OpenRouter/TokenHarbor) va Cloudflare kunlik neuron hisoblagichlari ishga tushirildi.
  * `zeroBudgetRouter.ts`, `jsonExtractor.ts`, `uzbekAccentCalibration.ts`, `vocabEngine.ts`, `learnerMemoryAi.ts`, `liveVoiceCoach.ts`, `accentAnalyzer.ts`, `sttRouter.ts`, `ttsRouter.ts`, `smartCostRouter.ts`, `server.ts`: 4-qatorli Task-Aware routing (`speaking_realtime`, `long_context_analysis`, `batch_vocab_uz`), umumiy wall-clock vaqt byudjeti (`totalBudgetMs`), `long_context_analysis` da ishonchsiz relay (`Tooken Club`, `Unikey`) / promo (`OpenCode Zen`) lardan shaxsiy xotira maxfiyligi himoyasi (`skipped_policy`), rasmiy/Yevropa kreditlar (`Baseten`, `Scaleway`, `Alibaba Qwen`) ustuvorligi, Gemini Native Audio multi-model fallback (`liveVoiceCoach` + `accentAnalyzer`), `402`/`400` himoya, `<think>` JSON tozalovchi, ixcham fallback prompt (`compact: true`), Cloudflare/Fireworks/Baseten STT & Baseten TTS zaxiralari hamda `/api/v1/internal/providers/status` & `/api/v1/internal/providers/reset` endpointlari qo'shildi.
  * Tekshiruvlar: API `42/42`, TMA `2/2`, `stress:50` `50/50` (`0 MB` disk audio).
* **[Yakunlandi] 10-Bosqich (PC Monitor va Mobil Uchun To'liq Yangi Adaptiv Web Dizayn):**
  * `apps/tma-web` (`index.html`, `App.tsx`, `NavIcons.tsx`, `styles.css`, `LiveVoiceCoach.tsx`, `VocabularyLab.tsx`, `AccentXRay.tsx`, `RoleplayArena.tsx`, `AccountModal.tsx`) oldingi `520px` mobil cheklovidan to'liq responsiv **Tilora Studio** tizimiga o'tkazildi:
    * Desktop/Noutbuk (`>= 960px`, `1380px+` gacha `1520px` kenglik): chap yon boshqaruv paneli (brend, SVG ikonli 5 ta bo'lim, jonli CEFR/XP kartasi, kunlik kvota, 4 alifbo, PRO CTA) + sticky desktop sarlavha + har bir sahifaga xos 2-ustunli Studio va Bento Grid maketlari (`LiveVoiceCoach` 2-ustunli ovoz studiyasi, `VocabularyLab` 2/3-ustunli lug'at va kengaytirilgan 10-gap gridi, `AccentXRay` diagnostika spliti, `PhoneticsLibrary` 12 qoida panjarasi, `RoleplayArena` missiya + chat spliti, `AccountModal` 2-ustunli profil dialogi).
    * Telefon / Telegram Mini App (`< 960px`): bir qo'lda boshqarishga mos mobil sarlavha va SVG ikonli pastki navigatsiya saqlandi.
  * **Gibrid Matn + Ovoz, 1-Bosishda Javob va Klaviatura Boshqaruvi (`LiveVoiceCoach`):**
    * Backend `POST /api/v1/coach/live-voice-turn` va `runDualVoiceCoachTurn` ga `textInput` qo'shildi (mikrofonsiz yoki shovqinli joyda kunlik ovoz soniyalarini sarflamasdan suhbatlashish imkoniyati).
    * `LiveVoiceCoach.tsx`: ovoz orb ostida ixcham matn yozish qatori, `next_reply_ideas` chip'larida `🔊 Tinglash` + 1-bosishda chatga `Yuborish →` tugmasi hamda PC’da `Space` (ovoz yozishni boshlash/yuborish) va `Esc` (to'xtatish) klaviatura yorliqlari qo'shildi.
  * Tekshiruvlar: `typecheck`, `vite build` va barcha testlar (`43/43` API + `2/2` TMA) muvaffaqiyatli o'tdi.
* **[Yakunlandi] 11-Bosqich (Kunlik Streak `currentStreak` — Toshkent UTC+5 va UI):**
  * Backend & DB: `User` modeliga `lastActiveDate` (`YYYY-MM-DD`, Toshkent UTC+5) maydoni hamda `202612180001_daily_streak` migratsiyasi qo'shildi (`tiloraStore.ts` barcha store turlariga ulandi). `cefrProgress.ts` (`resolveEffectiveDailyStreak`, `computeNextDailyStreak`) va `accountService.ts` (`applyUserTurnProgression`, `serializePublicUser`) ketma-ket kunlik mashqni sanab boradi, bir kunda qayta oshirmaydi va uzilgan kunlarda `0` ga qaytaradi.
  * `apps/tma-web`: Chap desktop yon panel (`.sidebar-learner-metrics`), yuqori/mobil profil pill (`.profile-pill-streak`) va `AccountModal.tsx` CEFR kartasida (`streak-pill` + 4-ustunli `.cefr-mini-stats`) 4 alifboda `🔥 Streak` ko'rsatkichi jonli yangilanadi.
  * Tekshiruvlar: `typecheck`, `vite build` va barcha testlar (`44/44` API + `2/2` TMA) muvaffaqiyatli o'tdi.
* **[Yakunlandi] 12-Bosqich (O'z Ovozini Qayta Eshitish "Mening Ovozimga Qiyos" va `0.75x` Sekin Talaffuz):**
  * Backend (`ttsRouter.ts`, `azureF0.ts`, `server.ts`): `/api/v1/tts/speak` va TTS fallback zanjiriga `speed` (`0.6..1.6`, xususan `0.75x`) qo'shildi (`Kokoro`/`edge_tts`, `Azure F0 <prosody>`, `Baseten`, `Gemini`), `0.75x` RAM/R2 kesh kalitlari alohida ajratildi va `X-TTS-Speed-Applied` CORS sarlavhasi eksport qilindi (Deepgram kabi tezliksiz provayderlarda mijoz tomonida `playbackRate` avtomatik qo'llanadi).
  * Frontend (`speechFallback.ts`, `apiClient.ts`, `LiveVoiceCoach.tsx`, `AccentXRay.tsx`, `translations.ts`, `styles.css`): audio faylni diskka/serverga saqlamasdan faqat brauzer RAM’ida `URL.createObjectURL` orqali saqlanadigan va unmount/yangi yozishda tozalanadigan `▶ Mening ovozim` vs `🔊 Native (1.0x)` vs `🐢 Sekin (0.75x)` solishtirish paneli, so'z/ibora darajasida `🐢 0.75x` tugmalari hamda tarixda o'z ovozini qayta eshitish (`▶`) qo'shildi.
  * Tekshiruvlar: `typecheck`, `vite build` va barcha testlar (`45/45` API + `2/2` TMA) muvaffaqiyatli o'tdi.
* **[Yakunlandi] 13-Bosqich (Dark Mode Studio Mavzusi va Lokal Port To'qnashuvi Tuzatishi):**
  * Lokal Dev (`env.ts`, `index.ts`, `vite.config.ts`, `.env.example`): `APP_ENV=development` va `PORT=3000` bo'lganda Tilora API va Vite proksisi `3000`-portdagi boshqa servislar bilan to'qnashmasligi uchun avtomatik `3010`-portga o'tkazildi (`TILORA_API_PORT` bilan sozlanadi; Docker/production esa `3000` da qoldi).
  * Dark Mode (`App.tsx`, `styles.css`, `translations.ts`, `apiClient.ts`): `localStorage` (`tilora_theme_v1`), Telegram `WebApp.colorScheme` va `prefers-color-scheme` ni qo'llab-quvvatlaydigan Dark/Light mavzu almashtirgichi (`🌙`/`☀️`), `meta[name="theme-color"]` hamda barcha karta/modal/input/chip'lar uchun `:root[data-theme='dark']` palitrasi qo'shildi.
  * Tekshiruvlar: `typecheck`, `vite build` va barcha testlar (`45/45` API + `2/2` TMA) muvaffaqiyatli o'tdi.
* **[Yakunlandi] 14-Bosqich (Web Lug'atda SM-2 Takrorlash Tizimi — `Due Today` & 3 Tugmali Baholash):**
  * Backend (`vocabEngine.ts`, `server.ts`): Mavjud `UserVocabWord` (`easeFactor`, `intervalDays`, `lastUsedAt`) maydonlari va Toshkent (`UTC+5`) sanasi asosida `computeSm2ReviewUpdate`, `isVocabWordDueToday` va `POST /api/v1/vocab/words/:id/review` (`hard | good | easy`) endpointi qo'shildi; `GET /api/v1/vocab/daily` `dueWords` va `stats.dueTodayCount` qaytaradi hamda chat nishon so'zlarida bugun takrorlanadigan so'zlar ustuvorlashtiriladi.
  * Frontend (`VocabularyLab.tsx`, `vocabSm2.ts`, `apiClient.ts`, `types.ts`, `translations.ts`, `styles.css`): `Bugun takrorlash` filtri, karta boshida keyingi takror muddati / EF nishonlari, har bir so'zda intervalli **3 tugmali SM-2 baholash paneli (`Qiyin` / `O'rta` / `Oson`)** va Dark Mode stillari qo'shildi.
  * Tekshiruvlar: `typecheck`, `vite build` va barcha testlar (`46/46` API + `3/3` TMA) muvaffaqiyatli o'tdi.
* **[Yakunlandi] 15-Bosqich (Auditdagi 4 ta Kritik Xavfsizlik Xatosi Tuzatildi):**
  * Umumiy PRO akkaunt olib tashlandi: `apiClient.ts` mehmonlarni `samandar_pro` ga avtomatik kiritmaydi, parol kodda va bundle'da yo'q. Sessiyasiz web mehmon uchun `AuthGate.tsx` kirish/ro'yxatdan o'tish sahifasi qo'shildi (`AuthForms.tsx` akkaunt oynasi bilan umumiy). `/auth/dev` preview faqat Vite dev serverida ishlatiladi. Saqlangan token faqat `401` da o'chiriladi.
  * `startupGuard.ts` va Go `validateSecrets`: `JWT_SECRET` / `INTERNAL_GATEWAY_SECRET` kiritilmagan, ochiq dev qiymatda yoki 32 belgidan qisqa bo'lsa server ishga tushmaydi. Go shlyuzni lokal ishga tushirish uchun `APP_ENV=development` kerak.
  * `infra/docker-compose.oracle.yml` sirlar uchun zaxira qiymatsiz (`:?`), muhit `DEPLOY_APP_ENV` dan olinadi (`.env` dagi `APP_ENV` ta'sir qilmaydi); `deploy.yml` `--env-file .env` uzatadi.
  * Tekshiruvlar: `typecheck`, `vite build`, API `59/59`, TMA `9/9`, Go gateway testlari (CI ga ham qo'shildi) muvaffaqiyatli o'tdi.
* **[Yakunlandi] 16-Bosqich (Kvota, AI Zaxira Zanjiri va CEFR Hisobi Tuzatildi):**
  * Kvota (`quotaGuard.ts`): hisob bazada atomik oshiriladi va natijaga qarab baholanadi, parallel so'rovlar limitdan o'ta olmaydi. Redis faqat Go shlyuz uchun nusxa. Audio uzunligini server o'lchaydi (`measureAudioSeconds`, bitta so'rovga ko'pi bilan 180 s), mijoz yuborgan `activeSpeechSec` ga ishonilmaydi. Shlyuz navbatlari ham API ichida hisoblanadi.
  * Yangi bepul limitlar (`.env`): `FREE_DAILY_TEXT_TURNS=40`, `FREE_DAILY_TTS_REQUESTS=300`, `FREE_DAILY_VOCAB_AI=40`, `FREE_DAILY_MEMORY_ANALYSES=5`. Fon xotira tahlili foydalanuvchiga 5 daqiqada bir marta. AI xato bersa kvota qaytariladi (kuniga ko'pi bilan 5 marta). Migratsiya: `202612250001_daily_usage_metrics`.
  * AI zanjiri: LLM/STT/TTS routerlari har qanday provayder xatosida (DNS, timeout, HTTP 4xx, JSON o'rniga HTML) keyingisiga o'tadi, butun zanjir uchun umumiy vaqt chegarasi bor. Jim audio uchun `422` qaytadi, bahosi o'ylab topilmaydi.
  * CEFR (`cefrProgress.ts`): ball faqat o'quvchining o'z gapi baholanganda o'zgaradi va baholangan darajadan oshmaydi; aniqlik, tuzatish va yangi so'zlar faqat daraja ichida ta'sir qiladi. Roleplay ssenariy darajasini emas, AI qaytargan `estimated_cefr` ni oladi. Tayyor gapni o'qish (Aksent Rentgeni, drill), taklif qilingan javobni bosish va 4 xil so'zdan qisqa xabar darajaga ta'sir qilmaydi.
  * Tekshiruvlar: API `94/94`, TMA `9/9`, Go testlari, `stress:50` `50/50`; migratsiyalar va `PrismaTiloraStore` kvota hisobi Postgres (PGlite) da sinaldi.
* **[Yakunlandi] 17-Bosqich (Roleplay Xotirasi, Shaxsiy Ma'lumot Himoyasi va Parol Cheklovi):**
  * Roleplay: matnli, ovozli va Go shlyuz navbatlari AI ga oldingi gaplarni (oxirgi 12 qator) va ssenariy `personaPrompt` ini yuboradi. Imtihonchi barcha javoblarni baholaydi va keyingi savolni beradi. Web suhbatning oxirgi 30 qatorini saqlaydi (`lib/roleplay.ts`), 30 xabardan keyin saqlash to'xtamaydi.
  * PII: o'quvchining o'z ismi (lotin/kirill), "My name is ..." bilan aytilgan ismlar, pasport, uy manzili, telefon va email AI ga `[NAME]` / `[REDACTED_*]` ko'rinishida ketadi, javobda asl qiymat serverning o'zida qaytariladi. TTS matnidan ism va kontaktlar olib tashlanadi. Saqlanadigan AI xotira profilida ism yo'q. Ishonchsiz relaylar faqat `allowUntrustedRelays` bilan, ya'ni o'quvchi xotirasi bo'lmagan so'rovlarda ishlatiladi.
  * AI xotira tahlili eng yangi suhbatlarni oladi va roleplay'da faqat o'quvchining gaplarini hisoblaydi.
  * Kirish: bitta manzildan bitta akkauntga 15 daqiqada 5, istalgan manzildan soatiga 30, bitta IP dan 15 daqiqada 100 urinish; ro'yxatdan o'tish bitta IP dan soatiga 60. Proksi ortida `TRUST_PROXY_HOPS` ni sozlash kerak. `scrypt` asinxron. Email va username alohida qidiriladi.
  * Tekshiruvlar: API `134/134`, TMA `12/12`, Go testlari, `stress:50` `50/50`, brauzerda soxta AI server bilan to'liq roleplay sinovi.
* **[Yakunlandi] 18-Bosqich (Serverga Chiqish Oldi Tuzatishlari):**
  * `deploy.yml`: Cloudflare Pages'dan oldin web ilova build qilinadi. API manzili GitHub `VITE_API_BASE_URL` o'zgaruvchisidan olinadi, `https://` bo'lmasa deploy to'xtaydi.
  * Go shlyuz: WebSocket kadri 2 MB dan katta bo'lsa, RAM'ga o'qilmasdan ulanish yopiladi (kod `1009`).
  * Telegram webhook: `TELEGRAM_WEBHOOK_SECRET` kiritilmagan bo'lsa endpoint yopiq, serverda esa sirsiz bot bilan API ishga tushmaydi. Barcha umumiy sirlar `matchesSharedSecret` orqali doimiy vaqtda solishtiriladi. `setWebhook` buyrug'i `README.md` 7-qadamda.
  * Tekshiruvlar: API `140/140`, TMA `12/12`, Go testlari, `stress:50` `50/50`.
* **[Yakunlandi] 19-Bosqich (Web Ilovaning Yangi Dizayni va UX — "Abr"):**
  * Dizayn tili: o'zbek abr (ikat) matosi ovoz to'lqini sifatida — mikrofon ortidagi naqsh foydalanuvchi ovoziga qarab ochiladi. Yagona harakat rangi lojuvard `#1E32B4`; zafar va anor ranglari faqat naqshda; yashil/sariq/qizil faqat talaffuz sifati uchun va har birining chizig'i ham har xil. Interfeys shrifti `Onest`, o'qiladigan inglizcha matn `Gentium Book Plus`. **Emoji o'rniga `Icon.tsx`, foydalanuvchi matnlarida texnik atama (SM-2, EF, 0.75x) ishlatilmaydi** (`test/translations.test.ts` tekshiradi).
  * UX: yangi "Bugun" ekrani (kunlik reja, oxirgi suhbatni davom ettirish, eng zaif tovush). Suhbatda AI savoli va mikrofon doim yonma-yon, batafsil izoh alohida oynada (kompyuterda o'ng panelda). So'zlarni takrorlash bittadan kartochka bilan (Space, 1-3). Talaffuz testi va 12 tovush bitta bo'limda. Ro'yxatdan o'tish 4 ta maydon, maqsad "Bugun"da bir marta so'raladi. Til, aksent, mavzu profil oynasida va hisobga saqlanadi. Hisobdan chiqish qo'shildi.
  * Xatolar `lib/errorText.ts` orqali foydalanuvchi tilida chiqadi, yuborilmagan matn yo'qolmaydi. Yozma navbat (`typed`) talaffuz bahosini ko'rsatmaydi va o'rtacha tushunarlilikka kirmaydi. Lug'atda iboralar oralig'i saqlanadi (`figure out`). AI xotira ro'yxatlarida ichki kodlar o'rniga tovush nomlari foydalanuvchi tilida.
  * Eski `LiveVoiceCoach`, `VocabularyLab`, `AccentXRay`, `PhoneticsLibrary`, `RoleplayArena`, `AccountModal`, `ProWaitlistModal`, `ViralStoryCard`, `NavIcons` o'chirildi.
  * Tekshiruvlar: API `143/143`, TMA `28/28`, `stress:50` `50/50`; brauzerda barcha ekranlar 360/390/1280/1440 px, 4 til, kunduzgi/tungi mavzu, klaviatura, kontrast va server o'chgan holatda sinaldi (soxta AI server bilan).
* **[Yakunlandi] 20-Bosqich (Auditdan Qolgan Server, Web, Infra va O'qitish Muammolari):**
  * Akkaunt: parolni email orqali tiklash (`/auth/password/forgot|reset`), almashtirish (`/account/password`), email qo'shish (`/account/email`) va akkauntni barcha ma'lumoti bilan o'chirish (`DELETE /account`). Parol o'zgarsa yoki akkaunt o'chirilsa, eski tokenlar darhol bekor bo'ladi (`User.sessionVersion`, tokenda `sv`, Go shlyuzda ham). `requireAuth` har so'rovda akkaunt holatini tekshiradi. SMTP sozlanmagan serverda tiklash `503` qaytaradi.
  * Telegram bot: tanlangan til hisobga saqlanadi (Mini App ham shuni oladi). `bot:poll` endi alohida xotira emas, API bilan bir xil bazani ishlatadi.
  * Tarmoq: Caddy HTTPS proksi, API va shlyuz portlari faqat `127.0.0.1` da, `TRUST_PROXY_HOPS=1` compose ichida (`DEPLOY_TRUST_PROXY_HOPS`). Server uchun `API_DOMAIN` majburiy.
  * Paketlar: `zod` 4, `vitest` 5, Prisma ichki paketlariga `overrides`; `npm audit` 0 zaiflik.
  * O'qitish: Whisper va fonema modeli kutilgan matn emas, aslida aytilganini o'rganadi; fonema modeli harflar o'rniga IPA tovushlarida o'qitiladi. Ikkala skript kichik modellar bilan haqiqiy yozuvlarda ishga tushirib tekshirildi.
  * CI: haqiqiy Postgres 16 da migratsiyalar, sxema mosligi va `storeContract.test.ts`; Compose va Caddyfile tekshiruvi.
  * Tekshiruvlar: API `186/186` (10 tasi Postgres 16 da), TMA `33/33`, Go va Python testlari, `stress:50` `50/50`; tiklash, parol almashtirish va o'chirish brauzerda sinaldi.
* **[Yakunlandi — qurilmada sinash qoldi] 21-Bosqich (Mobil Ilova Haqiqatan Ishlaydi):**
  * Audit aniqlagan holat: 4/5 va 6-bosqichlarda "yakunlandi" deyilgan mobil ovoz aslida ishlamas edi (mikrofon tugmasi soxta holatni almashtirardi, xolos). Opus, RNNoise va Auto-Resume ham yo'q edi, bu da'volar olib tashlandi.
  * Ovoz: 16kHz PCM faqat xotirada yoziladi, 900 ms jimlik / qayta bosish / 60 s da to'xtaydi, nutqsiz yozuv yuborilmaydi, yuborilgach ustidan yoziladi. Suhbat `threadId` bilan davom etadi, yozib javob berish ham bor.
  * Akkaunt: kirish, ro'yxatdan o'tish, parolni tiklash so'rovi, email qo'shish, parol almashtirish, chiqish, akkauntni o'chirish. Demo kirish faqat debug build'da. Server o'chiq bo'lsa sessiya saqlanadi, oflayn mashqlar ishlaydi.
  * Takrorlash natijalari, til va aksent telefonda saqlanadi. Reliz debug kalit bilan imzolanmaydi va ochiq HTTP'ga ulanmaydi.
  * Tekshiruvlar: `flutter analyze` 0, `flutter test` `88/88`; ilova klienti haqiqiy API kodi bilan, web build esa brauzerda sinaldi. **Haqiqiy telefon va iOS'da hali sinalmagan** (mikrofon ruxsati, ovoz sezgirligi, Bluetooth).
* **[Yakunlandi] 22-Bosqich (3D Ipak, Animatsiyalar va Yengillashtirish):**
  * `lib/silk.ts`: abr matosi haqiqiy 3D (bitta mesh + bitta shader, ~5 KB gzip, three.js yo'q). Ilova ochilganda mato to'pi yoyiladi, barmoq tekkan joy egiladi, ovoz mikrofondan to'lqin bo'lib tarqaladi, mikrofon tugmasi ipak ustidagi marvarid. Uch ko'rinish: `ribbon` (Bugun), `stage` (mikrofon osti), `curtain` (kirish sahifasi).
  * Harakat: ekran almashganda ipak yangi joyiga sirg'alib o'tadi (View Transitions), so'z kartochkasi 3D aylanadi va bahoga qarab uchadi, suhbatdosh gapi so'zma-so'z chiqadi. `prefers-reduced-motion` da hammasi tinch.
  * **Yengillik qoidalari (buzilmasin):** 3D/animatsiya uchun kutubxona qo'shilmaydi; butun ilovaga bitta WebGL canvas; ko'rinmaganda, oyna ochiq yoki sahifa fonda bo'lsa chizilmaydi; tinch holatda 30 kadr; kadr kechiksa aniqlik o'zi pasayadi; animatsiya faqat `transform`/`opacity`; ovoz balandligi React state'ga emas, `SilkSignal` ga yoziladi.
  * Yuklanish: ekranlar va tillar alohida bo'laklarda, shriftlar o'zimizda (`@fontsource`, Google'ga so'rov yo'q), Telegram skripti faqat Telegram ichida, akkaunt so'rovi JS yuklanishi bilan birga ketadi (`index.html`), `/assets/*` bir yil keshlanadi (`public/_headers`).
  * O'lchov (4x sekin protsessor, 1,6 Mbit/s, bir xil sharoit): birinchi ko'rinish kirishda 2,1-2,5 s -> 1,0 s, "Bugun"da 1,2-1,4 s -> 0,7 s; asosiy oqim yuki sekundiga 174-185 ms -> 89-106 ms; boshlang'ich JS 111 KB -> 86 KB (gzip).
  * Tekshiruvlar: TMA `40/40`; brauzerda haqiqiy GPU, GPU'siz, GPU yo'qolishi, sekin qurilma, 4 til, kunduzgi/tungi mavzu, 40 marta ekran almashtirish (xotira sizmaydi). Haqiqiy telefonda hali o'lchanmagan.
* **[Yakunlandi — haqiqiy kalit bilan sinash qoldi] 23-Bosqich (Baho To'g'ri Bo'lsin):**
  * Azure javobi noto'g'ri o'qilar edi: REST javobida ball elementning o'zida turadi, kod esa SDK shaklini kutgani uchun hammaga 75% chiqardi. Endi ikkala shakl o'qiladi, ball bo'lmasa xato qaytadi.
  * Tovush o'lchash (AQSh aksenti): Azure qaysi tovush eshitilganini aytadi (`NBestPhonemeCount`), natijada "/θ/ o'rniga /s/ eshitildi" chiqadi. Qoida va maslahat o'lchovdan olinadi, AI faqat Britaniya aksentida izoh yozadi. Tovush statistikasiga yaxshi aytilganlari ham kiradi va oxirgi ~10 natija hisoblanadi.
  * **Baho qoidasi (buzilmasin):** talaffuz bahosi faqat ovozni eshitgan modeldan yoki o'lchovdan olinadi. AI faqat matnni olgan bo'lsa (yozma javob, STT zaxirasi, imtihon) `intelligibility_pct` `null`, `words` bo'sh bo'ladi, statistikaga hech narsa yozilmaydi va foydalanuvchiga shunday deyiladi. AI bermagan ball yoki daraja o'rniga standart qiymat qo'yilmaydi.
  * Ovozsiz yozuv testga sarflanmaydi (`isSilentWav`, `422`). Azure oylik hisobi yangi oyda noldan boshlanadi, 30 soniyadan uzun yozuv unga yuborilmaydi.
  * Suhbatdosh o'quvchi darajasida gapiradi va butun suhbatni eslaydi (saqlangan suhbat mijoz yuborgan qatorlardan ustun). Matnli navbat uchun alohida ko'rsatma bor: til xatosi tuzatiladi, tovush haqida gapirilmaydi.
  * Imtihonchi imtihon qismi, mavzusi va vazifasini biladi (avval har doim "Part 1" edi), talaffuzni baholamaydi. Kartochka, rasm va taymer keyingi bosqichda.
  * Test gaplari har kuni almashadi (15 tasi 5 kunda), birinchisi eng zaif tovushga.
  * Tekshiruvlar: API `241/241` (10 tasi Postgres 16 da), TMA `42/42`, mobil `90/90`, `stress:50` `50/50`; brauzerda 4 til, kunduzgi/tungi mavzu, soxta Azure va Gemini bilan. **Haqiqiy Azure/Gemini kaliti bilan hali sinalmagan:** `.env` ga kalitlar qo'yilgach `npm run poc:verify`.
* **[Yakunlandi] 24-Bosqich (3D Og'iz, 3D Buyumlar va Jonliroq Harakatlar):**
  * "Talaffuz": 3D og'iz (lab, tish, til) har bir tovushni qanday aytishni ko'rsatadi, barmoq bilan aylantiriladi. Juft tovushlar (/w/ va /v/, /p/ va /f/, /æ/ va /e/, /ɪ/ va /i:/) navbat bilan yoki tanlab. Test natijasida og'iz aynan xato chiqqan tovushni aytadi.
  * "Vaziyatlar", suhbat mavzulari, "Bugun" rejasi va "So'zlar"da abr naqshli 3D buyumlar (yuk mashinasi, pasport, Registon, piyola va boshqalar). Telefonda vaziyatlar yonga suriladigan, burilib o'tadigan kartalar, kompyuterda panjara.
  * So'z kartochkasi barmoq bilan ushlanadi: bosilsa aylanadi, chapga "Qiyin", tepaga "O'rtacha", o'ngga "Oson" (tugmalar va klaviatura ham qoldi). Oynalar tepasidan pastga tortib yopiladi, yutuqda ipak iplari sochiladi, foizlar sanab chiqadi, pastki panel suzib turadi.
  * **3D qoidalari (22-bosqichdagilarga qo'shimcha):** ro'yxatlarda 3D narsa — surat (`Model`, `live`siz), bir vaqtda faqat bittasi jonli. Yangi buyum `SOLIDS` ga ma'lumot sifatida qo'shiladi (ko'pi bilan 25 qism, model fayli yo'q). 3D qismlar sahifa ishga tushgandan keyin yuklanadi. WebGL yo'q, xotira tejash rejimi yoki `prefers-reduced-motion` holatlari ishlashi shart.
  * O'lchov (4x sekin protsessor, 1,6 Mbit/s, eski va yangi yonma-yon): "Bugun" asosiy ko'rinishi 1,97 s -> 1,98 s, jami +15 KB (gzip); hamma ekranda 57-61 kadr.
  * Tekshiruvlar: TMA `51/51`; brauzerda 360/390/1280 px, 4 til, kunduzgi/tungi mavzu, haqiqiy surish harakatlari, GPU'siz, GPU yo'qolishi, kamaytirilgan harakat. Haqiqiy telefonda hali sinalmagan.
* **[Yakunlandi] 25-Bosqich (To'liq Sinov Imtihoni: Milliy Sertifikat va IELTS Speaking):**
  * "Vaziyatlar"da ikkita to'liq imtihon. Milliy sertifikat: 1.1 (3 ta savol, 30 s), 1.2 (2 ta rasm, 45/30/30 s), 2 (rasm va 3 ta savol, 1 daqiqa tayyorgarlik, 2 daqiqa) va 3-qism (tarafdor va qarshi, 1 + 2 daqiqa). IELTS: 8 ta savol, kartochka, 5 ta chuqur savol (11-14 daqiqa). Har biridan 6 ta to'plam, hammasi tugamaguncha takrorlanmaydi.
  * Format manbasi: uzbmb.uz ochilmadi (ulanishni uzadi), shuning uchun 2024-yilgi rasmiy nusxa 2026-yil dekabrida yangilangan uchta mustaqil sayt bilan solishtirildi, farq topilmadi. Xom ball (21) dan 75 ga o'tkazishning rasmiy jadvali ochiq emas: tekis shkala ishlatiladi va natija "taxminiy" deb ko'rsatiladi. IELTS qoidalari ielts.org dan.
  * Oqim: mikrofon bir marta ochiladi, savolni ovoz o'qiydi, signaldan keyin yozuv o'zi boshlanadi va vaqtida to'xtaydi. Javob fonda yuboriladi, internet uzilsa xotirada kutadi. Yarmida chiqilgan imtihon 3 soat ichida bepul davom ettiriladi. Baho faqat oxirida.
  * **Imtihon qoidasi (buzilmasin):** AI faqat tilni baholaydi; ballarni qo'shish, javobsiz savollar cheklovi, daraja va tezlik serverda hisoblanadi. Talaffuz uchta javobning 28 soniyagacha bo'lagidan o'lchanadi (Azure, keyin Gemini), eshitadigan xizmat bo'lmasa bahoga qo'shilmaydi va shunday deyiladi. AI topgan xato faqat o'quvchi haqiqatan aytgan so'zlarda bo'lsa ko'rsatiladi. Ovoz saqlanmaydi, bazada faqat matn va o'lchovlar.
  * Limit: bepul foydalanuvchiga kuniga 1 ta (`FREE_DAILY_EXAMS`). Rasmlar fotosurat emas, loyihaning o'z 3D sahnalari (gzip bilan ~9 KB); 3D bo'lmasa o'rniga tavsif matni chiqadi.
  * Tekshiruvlar: API `263/263` (11 tasi Postgres 16 da), TMA `63/63`, `stress:50` `50/50`; brauzerda ikkala imtihon 360/390/1280 px, 4 til, kunduzgi/tungi mavzu, uzilish va AI o'chgan holat bilan topshirildi. Haqiqiy AI kalitlari va telefonda hali sinalmagan.
* **[Yakunlandi] 26-Bosqich (Shaxsiy Ustoz: Xatolar Daftari, Kunlik Reja, Daraja Testi, Haftalik Hisobot):**
  * Xatolar daftari ("So'zlar" -> "Xatolarim"): suhbat va imtihondagi grammatika va so'z tanlash xatolari yig'iladi, so'zlar jadvali bilan takrorlanadi. Takrorlangan xato qayta uchrasa, ertaga yana chiqadi. O'quvchi aytmagan so'zlar, ilova bergan gaplar xato hisoblanmaydi; noto'g'ri topilganini o'quvchi o'chiradi. Eng ko'pi 300 ta yozuv.
  * Kunlik reja har kimga alohida: daraja, xatolar, so'zlar, eng zaif tovush, suhbat, sinov imtihoni (ko'pi bilan 4 qadam). Kun boshida tuziladi va kun davomida o'zgarmaydi (`DailyPlan`), bajarilgani hisoblagichlardan ko'rinadi. Imtihon kuni belgilansa, sinov imtihonlari yaqinlashgan sari tez-tez taklif qilinadi (14/7/3 kunda bir).
  * Daraja testi: 5 ta savol, 3 daqiqa, imtihon dvigatelida. Natija darajani to'g'ridan-to'g'ri belgilaydi. Haftada bir marta bepul, ko'prog'i kunlik imtihon hisobidan.
  * Haftalik hisobot: 7 kunlik ustunlar (Toshkent vaqti), o'tgan hafta bilan solishtirish, takrorlangan so'z va xatolar, tushunarlilik (o'lchanmagan bo'lsa ko'rsatilmaydi).
  * AI xotirasi: har bir fakt tuzatiladi yoki o'chiriladi, hammasini tozalash ham bor. O'chirilgan fakt `forgottenJson` da qoladi, AI uni boshqa so'zlar bilan ham qayta yoza olmaydi.
  * O'zbekcha sana va hafta kunlari ilovaning o'zida (`profileHelpers.ts`): Chrome'da o'zbekcha kalendar yo'q.
  * Tekshiruvlar: API `286/286` (12 tasi Postgres 16 da), TMA `70/70`; brauzerda yangi foydalanuvchining bir kuni telefon va kompyuterda, kunduzgi/tungi mavzuda o'tildi (soxta AI server bilan).
* **[Yakunlandi] 27-Bosqich (Suhbat: Tez Javob, "Nega?", Xulosa, Iborani Saqlash):**
  * Suhbatdosh va murabbiy ajratildi. Suhbatdosh qisqa so'rov bilan darhol javob beradi, xatolar tahlili parallel ketadi va keyin keladi (`/api/v1/coach/turn`). Navbatdagi gap oldingi tahlil tugashini kutmaydi, ikkalasi ham saqlanadi.
  * Zaxira: ovozni matnga o'girish ishlamasa, so'zlar tahlildan olinadi; tez suhbatdosh ishlamasa, eski usul javob beradi; faqat tahlil ishlamasa, suhbat davom etadi. Hech kim javob bera olmasa, soniyalar qaytariladi.
  * "Nega?": har bir tuzatish ostida sababi, ikkita misol va qo'shimcha savol berish. "Yakunlash": suhbat xulosasi, 3 ta asosiy xato (daftarga ham tushadi), foydali iboralar, keyingi qadam. Yangi gap aytilmaguncha xulosa qayta yozilmaydi.
  * Istalgan ibora bir bosishda "So'zlar"ga tushadi (`UserVocabWord.source = own`), ma'nosini AI topadi. O'quvchi qo'shgan so'zlar kunlik 10 ta so'z o'rnini egallamaydi.
  * Izohni ovozda aytish endi sukut bo'yicha o'chiq va suhbatdosh javobidan keyin keladi: oldin u javobni kechiktirardi. Mobil ilova eski `/coach/live-voice-turn` dan foydalanadi, u ham ishlaydi.
  * O'lchov (soxta AI, matn 0,5 s, ovoz tahlili 2,6 s): yozma javob 0,6 s da chiqadi, ovozli navbatda javob tahlildan 1,3-1,7 s oldin keladi. Haqiqiy AI bilan hali o'lchanmagan.
  * Tekshiruvlar: API `300/300` (12 tasi Postgres 16 da), TMA `76/76`; brauzerda telefon va kompyuterda sinaldi.
* **[Yakunlandi — haqiqiy Telegramda sinash qoldi] 28-Bosqich (Telegram Botda Ovozli Suhbat, So'z Testi va Eslatma):**
  * Ovozli yoki yozma xabarga bot suhbatdosh bo'lib ovoz bilan javob beradi, keyin alohida xabarda xatoni tuzatadi ("Nega?" tugmasi bilan). Suhbat, xatolar, so'zlar, daraja va limitlar ilova bilan umumiy: bot suhbati ilovada ham davom etadi. 6 soatdan keyingi xabar yoki `/talk` yangi suhbat ochadi. Guruhlarda bot javob bermaydi.
  * So'z testi (`/quiz`): avval bugun takrorlanadigan so'zlar, 4 ta tugma, natija so'zlar jadvaliga yoziladi. Ilovani ochmagan odamga ham kunning so'zlari tuziladi.
  * Kunlik eslatma faqat o'quvchi soat tanlasa keladi (`/remind` yoki ilovadagi profil): kuniga bitta, shu kuni mashq qilganlarga yuborilmaydi, bot bloklansa o'zi o'chadi. Bir nechta server ishlasa ham ikki marta ketmaydi (`claimReminder`).
  * Webhook darhol `200` qaytaradi, ish fonda bajariladi; bitta chatdagi xabarlar navbat bilan, takror kelgan `update_id` tashlab yuboriladi. Ovoz faqat xotirada (`ffmpeg` pipe, OGG/Opus), `ffmpeg` yoki TTS bo'lmasa javob matn bo'lib keladi.
  * Tekshiruvlar: API `323/323` (13 tasi Postgres 16 da), TMA `76/76`; bot soxta Telegram serveri va soxta AI bilan boshidan oxirigacha sinaldi. Haqiqiy token bilan va `ffmpeg` ovozi hali sinalmagan.
* **[Yakunlandi — haqiqiy AI bilan sinash qoldi] 29-Bosqich (Tovush Kursi, Ohang va O'z So'zi Bilan Gap):**
  * Har bir tovushga kurs, 5 bosqich: juft so'zlarni eshitish ("ship" va "sheep"), farqlash (8 savol, 4 xil odam ovozi navbat bilan), so'z, gap va erkin javob. Faqat mashq qilinayotgan tovush baholanadi, uning harflari matnda ajratib ko'rsatiladi. Birinchi ikki bosqich AI va limit sarflamaydi, qolganlari ovoz soniyalaridan oladi. Kurs mashqi kunlik rejadagi tovush qadamini ham bajaradi.
  * Tovushlar doim Amerika inglizchasi bo'yicha o'lchanadi: Azure tovush nomini faqat unda beradi, 12 tovush esa ikkala aksentda bir xil. Urg'u (11-qoida) alohida tovush emas, shuning uchun butun so'z bahosi olinadi.
  * Ohang: diktor ortidan aytiladi, ikkala ohang ikki chiziq bo'lib ustma-ust chiqadi va bitta maslahat beriladi (tekis, oxirini ko'tarish yoki tushirish, yaqin). Hammasi brauzerda o'lchanadi, ovoz serverga yuborilmaydi va foiz qo'yilmaydi.
  * "So'zlar"da o'z so'zini qo'shish va har bir so'z bilan yozma yoki ovozli gap tuzish. AI xatoni ko'rsatadi, xato daftarga tushadi, tekshirilgan gap takrorlash kartochkasida chiqadi.
  * Nutq qismlari sahifada bir marta yuklanadi (60 tasi xotirada), shuning uchun takror eshitish limitni sarflamaydi.
  * Tekshiruvlar: API `341/341` (14 tasi Postgres 16 da), TMA `93/93`; brauzerda telefon, kichik telefon va kompyuterda, 4 tilda, kunduzgi/tungi mavzuda o'tildi; ohang o'lchovi ikkita haqiqiy kompyuter ovozida sinaldi.
* **[Yakunlandi — haqiqiy AI bilan sinash qoldi] 30-Bosqich (O'z Vaziyati, Maqsadlar va Rollarning Ovozi):**
  * O'quvchi oldida turgan suhbatni o'z tilida yozadi ("Ertaga Upwork mijozi bilan gaplashaman"), AI undan rol, birinchi gap, 3-4 maqsad, 5-6 foydali ibora va mos 3D buyumni tuzadi. Suhbat bo'la olmaydigan yoki zararli so'rov rad etiladi va limitdan yechilmaydi. Eng yangi 20 ta vaziyat saqlanadi, o'chirilganda suhbati ham ketadi.
  * Suhbatni endi rol boshlaydi. Maqsadlar o'quvchining o'z gaplariga qarab belgilanadi, bajarilgani qayta ochilmaydi (`reachedGoals`), keyingisi mikrofon ustida turadi. Xulosada maqsadlar, xatolar (daftarga `scene` manbasi bilan), iboralar va keyingi qadam chiqadi, keyin vaziyatni qaytadan boshlash mumkin.
  * Katalogdagi 9 ta suhbat vaziyatiga ham maqsad va iboralar 4 tilda yozildi. Imtihon qismlarida maqsad yo'q.
  * Har bir rol 4 ta ovozdan birida gapiradi, sinov imtihonlarining imtihonchilari ham har xil.
  * `/chat/*` va shlyuz endpointlari `server.ts` dan `routes/sceneRoutes.ts` ga ko'chirildi, ikki marta yozilgan qismi birlashtirildi; javob shakli o'zgarmagan, faqat `goalsDone` qo'shildi.
  * Tekshiruvlar: API `354/354` (15 tasi Postgres 16 da), TMA `100/100`; brauzerda telefon, kichik telefon va kompyuterda, 4 tilda, kunduzgi/tungi mavzuda o'tildi (soxta AI server bilan).
* **[Yakunlandi — haqiqiy Gemini kaliti bilan sinash qoldi] 31-Bosqich (Pro: Telefondagidek Jonli Suhbat):**
  * "Suhbat"dagi "Jonli suhbat" va har bir vaziyatdagi telefon belgisi to'liq ekranli qo'ng'iroqni ochadi: ikkala tomon bir vaqtda gapira oladi, o'quvchi gapira boshlasa AI jim bo'ladi. Ovozi telefonning o'zida darhol pasayadi, server tasdiqlagach to'xtaydi (sinovda taxminan yarim soniya). Aytilganlar matn bo'lib yozilib boradi, parda ikkala ovozga qarab to'lqinlanadi.
  * Oqim: brauzer -> `/api/v1/live` (WebSocket, 16 kHz PCM) -> Google `gemini-live-1` -> 24 kHz PCM. Token manzilda emas, birinchi xabarda ketadi. Bitta o'quvchida bitta qo'ng'iroq, mikrofondan tez kelgan ovoz qabul qilinmaydi, 45 soniya jimlikda va 30 daqiqada tugaydi.
  * Narx himoyasi: Google daqiqasiga taxminan $0.02 oladi, shuning uchun Pro uchun ham kunlik chegara bor (`PRO_DAILY_LIVE_SEC=360`, bepulda `FREE_DAILY_LIVE_SEC=0`). Soniyalar 5 talik bo'laklarda yechiladi (`liveSecUsed`), ovoz ochilmasa hech narsa yechilmaydi.
  * Tugagach suhbat oddiy suhbatdek saqlanadi: xulosa, xatolar daftari va yozib davom ettirish ishlaydi. Vaziyatda maqsadlar yakunda tekshiriladi. Aloqa uzilsa ham aytilganlar saqlanadi. Jonli suhbatda har bir gap alohida tahlil qilinmaydi va talaffuz baholanmaydi.
  * Tekshiruvlar: API `367/367` (15 tasi Postgres 16 da), TMA `108/108`; brauzerda Google protokoli bilan gaplashuvchi soxta server orqali telefon, kichik telefon va kompyuterda, kunduzgi/tungi mavzuda o'tildi.
* **[Yakunlandi — haqiqiy AI bilan sinash qoldi] 32-Bosqich (O'qituvchi Paneli: Guruh, Uy Vazifasi, Avtomatik Baho, Excel):**
  * O'qituvchi profil oynasidan guruh ochadi va 6 belgili kodni beradi (Telegram bot bo'lsa, taklif havolasi ham). O'quvchi kodni kiritganda avval guruh va ustoz nomi, ustoz nimani ko'rishi yoziladi, rozi bo'lgandan keyingina qo'shiladi va istalgan payt chiqadi. **Ustoz ko'radi:** ism, daraja, mashq vaqti, tushunarlilik, zaif tovush, vazifa natijalari. **Ko'rmaydi:** suhbatlar (buzilmasin).
  * Besh xil vazifa, hammasini ilova o'zi baholaydi (0-100): savolga ovozli javob (AI mazmun, grammatika, so'z boyligini baholaydi, ballni server qo'shadi, ovoz eshitilgan bo'lsa tushunarlilik chorak ulush oladi), vaziyat (bajarilgan maqsadlar), tovush kursi (o'tilgan bosqichlar), sinov imtihoni va so'zlar ro'yxati (so'zlar o'quvchining lug'atiga tushadi, takrorlangani hisoblanadi). Vazifa qilib berilgan Pro vaziyat bepul o'quvchiga ham ochiladi.
  * Eng yaxshi natija hisobga olinadi, ovozli javob 5 martagacha. Muddatdan keyin faqat umuman topshirmagan o'quvchi topshira oladi va "kech" deb belgilanadi. Muddati o'tgan, bajarilmagan vazifa o'rtacha bahoga 0 bo'lib kiradi.
  * Excel: haqiqiy `.xlsx`, 3 varaq (o'quvchilar, vazifalar, ovozli javoblar matni bilan), sarlavhalar o'qituvchining tilida. Fayl kutubxonasiz yoziladi, matnlar formula bo'lib ishlab ketmaydi. Eski namuna eksport (`/b2b/export.csv`) olib tashlandi.
  * Chegaralar: 10 ta guruh, guruhda 60 ta o'quvchi va 60 ta vazifa; kodni soatiga 20 martadan ko'p sinab bo'lmaydi. Botdagi kunlik eslatma bajarilmagan vazifalar sonini ham aytadi.
  * Tekshiruvlar: API `385/385` (16 tasi Postgres 16 da), TMA `124/124`; Excel fayl `openpyxl` bilan ochib tekshirildi; brauzerda o'qituvchi va o'quvchi yonma-yon telefon, kichik telefon va kompyuterda, 4 tilda, kunduzgi/tungi mavzuda o'tildi (soxta AI server bilan).
* **[Kutilmoqda — Server va Yuridik bosqich]** Oracle/Toshkent VPS (`DATABASE_URL`/`REDIS_URL` ulash), Payme/Click/Uzum + Soliq.uz OFD to'lov integratsiyasi, RevenueCat IAP bilan do'konlarga reliz va IT Park rezidentligi.
