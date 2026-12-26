# Tilora-AI

**Tilora AI** — O'zbekistondagi ingliz tili o'rganuvchilar (DTM B2/C1, IELTS, US Logistics/Dispatch, Elchixona Viza, IT va B2B o'quv markazlar) uchun mo'ljallangan **Telegram-First** aksent va og'zaki nutq murabbiyi.

## Asosiy Imkoniyatlar
* **Real-Time Ikki Ovozli Yordamchi (Dual-Voice Live Coach):** Foydalanuvchi inglizcha gapirganda (hands-free VAD), tizim O'zbek-L1 fonetik matritsasi asosida akustik tahlil qiladi va parallel ravishda **O'zbek (Northern Uzbek) ovozli tushuntirish** hamda **to'g'ri US/UK inglizcha talaffuz namunasi**ni qaytaradi (`POST /api/v1/coach/live-voice-turn`).
* **60 Soniyalik Aksent Rentgeni:** O'zbek tilidan kelib chiqadigan Top-12 fonetik xatolar (`/θ/`, `/ð/`, `/w-v/`, `/h-x/`, `/p-f/`, `/r/`, oxirgi jarangsizlanish, `/ŋ/`, `/æ-e/`, `/ɪ-i:/`, urg'u, `schwa/linking`) bo'yicha so'zma-so'z rangli tahlil va artikulyatsion tavsiyalar.
* **To'liq Sinov Imtihoni:** Milliy sertifikat (multilevel) va IELTS Speaking rasmiy tuzilishda: taymer, rasmlar, kartochka, yakuniy taxminiy ball, xatolar, gapirish tezligi va pauzalar hisoboti.
* **Jonli Suhbat:** Suhbatdosh darhol javob beradi, tahlil oqim bilan keyinroq keladi; har bir tuzatishga "Nega?" deb so'rash, suhbat xulosasi va iboralarni lug'atga saqlash.
* **Shaxsiy Ustoz:** Xatolar daftari (takrorlash jadvali bilan), har kimga alohida kunlik reja, 3 daqiqalik daraja testi, haftalik hisobot va AI eslab qolgan ma'lumotlarni tuzatish yoki o'chirish.
* **Jonli Qo'ng'iroq (Pro, har akkauntga bir daqiqa sinov):** Telefondagidek uzluksiz ovozli suhbat: AI gapini istalgan payt bo'lish mumkin, aytilganlar matnda ko'rinadi, oxirida xulosa va talaffuz tahlili chiqadi. Aloqa uzilsa, suhbat o'zi qayta ulanadi va o'rnidan davom etadi (Gemini Live, WebSocket).
* **O'qituvchi Paneli:** Guruh kodi bilan qo'shilish, uy vazifasi (ovozli javob, vaziyat, so'zlar, tovush, sinov imtihoni), avtomatik baho va Excel hisobot.
* **Vaziyatlar va O'z Vaziyati:** Broker, konsul, mijoz yoki shifokor bilan rolli suhbat: har bir rolning o'z ovozi, belgilanib boradigan maqsadlar, foydali iboralar va yakuniy xulosa. O'quvchi oldida turgan suhbatni yozsa, AI undan yangi vaziyat tuzadi.
* **Tovush Kursi va Ohang:** 12 ta qiyin tovushning har biriga 5 bosqichli kurs (eshitish, farqlash, so'z, gap, suhbat), diktor ortidan takrorlab ikki ohangni chiziqda solishtirish hamda o'z so'zi bilan tuzilgan gapni tekshirish.
* **Telegram Bot:** Ovozli xabarga ovoz bilan javob, xatoni tuzatish va sababini tushuntirish, tugmali so'z testi hamda o'quvchi o'zi tanlagan soatda kunlik eslatma. Suhbat va so'zlar ilova bilan umumiy.
* **4-Qatlamli O'zbek Aksent AI O'qitish Quvuri (`training/`):** Akustik kalibratsiya matritsasi, rozilik asosidagi (opt-in) anonim dataset yig'ish, `Whisper` LoRA / `wav2vec2` CTC fonema GOP o'qitish skriptlari va Gemini SFT JSONL eksporti.
* **4 Alifbo va Til Qo'llab-quvvatlashi:** O'zbek (Lotin va Kirill), Rus va Ingliz interfeyslari, US va UK aksent standartlari.
* **Hyper-Localized Ssenariylar:** DTM Milliy Sertifikat, IELTS Part 1–2–3, US Freight Dispatch, Elchixona viza suhbatlari, IT intervyular va kundalik muloqot.
* **Multi-Provider AI & Audio Arxitekturasi:**
  * **Multi-Provider LLM Router:** Avtomatik zaxira o'tish (`Gemini` <-> `Groq` -> `Cerebras` -> `OpenRouter`) va `401/403` cooldown himoyasi.
  * **RAM-Only Audio Pipeline:** Foydalanuvchi ovozlari odatiy rejimda diskka saqlanmaydi; faqat tezkor xotirada qayta ishlanib tozalanadi (`optInDataset: true` bo'lgandagina PII siz anonim o'quv namunalari saqlanadi).
  * **STT / Aksent / TTS:** Deepgram Nova, Groq Whisper, Azure Speech Pronunciation Assessment va HD ovozlari, Gemini Multimodal & Native Uzbek TTS (`gemini-3.8-flash-lite-tts`), self-hosted Kokoro-82M TTS va Cloudflare R2 statik audio keshi.
* **Go WebSocket Voice Gateway (`apps/voice-gateway`):** Real-vaqt audio oqimi va Toshkent (`UTC+5`) bo'yicha kunlik kvota nazorati.
* **CI/CD (`.github/workflows/`):**
  * `ci.yml` — `.env` xavfsizlik tekshiruvi (`secret-guard`), TypeScript `typecheck`/`build`, `Vitest` testlari, Python sintaksis va Go `vet`/`build`.
  * Deploy: server `master` tarmog'ini o'zi kuzatadi va yangi commitni bir necha daqiqada o'rnatadi (`infra/server/update.sh`). Ishga tushmagan versiya qaytariladi.

## Loyiha Tuzilmasi
```text
├── apps/
│   ├── api/            # Node.js (Fastify + TypeScript + Prisma + Bot + AI Integrations)
│   ├── tma-web/        # React + Vite Telegram Mini App 
│   ├── mobile/         # Flutter 3.47+ Mobil Ilova (Android/iOS; web bilan bir xil dizayn va umumiy so'zlar; reliz va imzo: apps/mobile/README.md)
│   ├── voice-gateway/  # Go WebSocket Audio Splitter & Redis Quota Guard
│   └── kokoro-tts/     # Self-hosted Kokoro-82M ONNX TTS (FastAPI)
├── training/           # Whisper LoRA, wav2vec2 Phoneme GOP & Gemini SFT eksport quvuri
├── infra/
│   ├── azure/server.json          # Azure'da serverni ochish shabloni
│   ├── caddy/                     # Sayt va HTTPS proksi (sertifikat avtomatik)
│   ├── server/                    # O'rnatish, avto-yangilanish, zaxira nusxa
│   └── docker-compose.server.yml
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
5. O'zbek aksent AI ochiq datasetini yuklash va SFT eksport qilish:
   ```bash
   npm run training:fetch-datasets
   npm run training:export-sft
   ```
6. Serverga chiqarish (Azure). [Shablonni portalda oching](https://portal.azure.com/#create/Microsoft.Template/uri/https%3A%2F%2Fraw.githubusercontent.com%2FSamandar2005%2FTilora-AI%2Fmaster%2Finfra%2Fazure%2Fserver.json), ochiq SSH kalitingizni va IP manzilingizni kiriting. Server birinchi yoqilganda o'zini o'zi o'rnatadi: sirlarni yaratadi, saytni yig'adi, HTTPS sertifikatini oladi. Boshqa Ubuntu serverda ham shu ish bitta buyruq bilan bajariladi (domen serverga qaragan, 80 va 443 portlar ochiq bo'lsin):
   ```bash
   curl -fsSL https://raw.githubusercontent.com/Samandar2005/Tilora-AI/master/infra/server/setup.sh | sudo bash -s -- <DOMEN>
   ```
   AI kalitlarini o'z kompyuteringizdagi `.env` dan yuboring (qiymatlar ekranga chiqmaydi), `TILORA_SERVER=tilora@<DOMEN>`:
   ```bash
   npm run server:keys
   ```
   Boshqarish: `npm run server:status` (holati), `npm run server:accounts -- list` (akkauntlar va PRO), `npm run server:backup` (bazaning nusxasini kompyuterga olish).
   Shundan keyin server `master` ni har daqiqada tekshiradi. Qaysi commit ishlayotgani: `https://<DOMEN>/version.txt`. Jurnallar: `journalctl -u tilora-update` (yangilanish), `journalctl CONTAINER_NAME=tilora-api-1` (API, ikki hafta saqlanadi). Baza nusxalari: `/opt/tilora/backups`, tiklash: `infra/server/restore.sh`.
   Parolni email orqali tiklash uchun `SMTP_URL` va `MAIL_FROM` ni ham kiriting (istalgan SMTP xizmati). Ularsiz tiklash o'chiq turadi.
7. Telegram botni ulash. `@BotFather` da tokenni nusxalang (Ctrl+C) va shu buyruqni ishga tushiring:
   ```bash
   npm run server:paste
   ```
   Token tekshiriladi va serverga yuboriladi, ekranga chiqmaydi. Webhook, buyruqlar menyusi, tavsif va ilova tugmasini server o'zi sozlaydi. Lokal nusxa o'sha token bilan yoqilsa ham, botni serverdan tortib olmaydi (kerak bo'lsa: `TELEGRAM_BOT_POLLING=true`).
8. Android ilovasini chiqarish. Avval imzo kalitini tayyorlang (`apps/mobile/README.md`), keyin:
   ```bash
   npm run app:release
   ```
   Yangi raqam beriladi, ilova server manzili bilan yig'iladi va `https://<DOMEN>/tilora.apk` ga qo'yiladi. Eski nusxasi bor telefonlar yangisi chiqqanini o'zi aytadi.
