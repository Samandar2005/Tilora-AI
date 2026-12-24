# Tilora AI — O'zbek Aksenti Bo'yicha Model O'qitish (`training/`)

Ushbu papka **O'zbekcha aksentli inglizcha nutqni** (va o'zbek-ingliz aralash nutqni) aniq tushunish, xato tovushlarni kontekst bilan yashirmasdan ushlash va tabiiy o'zbekcha ovozli tahlil berish uchun mo'ljallangan **4 qatlamli AI trening tizimi**ni o'z ichiga oladi.

## Qatlamlar
1. **1-Qatlam (Kod ichida darhol ishlaydi):** `apps/api/src/domain/uzbekAccentCalibration.ts` — Top-12 O'zbek L1 fonetik chalkashuv matritsasi (`/θ/->s/t`, `/w/->v`, `/h/->x`, `/f/->p`, urg'u) va avto-tuzatishsiz (*verbatim*) akustik prompt.
2. **2-Qatlam (Opt-In + Ochiq O'zbek/L2 Dataset Flywheel):**
   * Real foydalanuvchi ovozlari rozilik (`optInDataset: true`) bilan PII-siz `WAV` + `manifest.jsonl` (`training-data/`) ga yoziladi.
   * **Ochiq Internet Datasetlari (tayyor start uchun `fetch_public_datasets.py`):**
     * `changelinglab/speechaccentarchive-pr` (`cc-by-nc-sa-2.0`): haqiqiy **O'zbek** (`uzbek1`, `uzbek2`, `uzbek3`) hamda qardosh/mintaqaviy (`uyghur`, `kazakh`, `turkmen`, `tatar`, `tajiki`, `turkish`, `russian`) inglizcha nutqi + inson tekshirgan IPA transkripti.
     * `mispeech/speechocean762` (`apache-2.0` — tijoratga ruxsat etilgan): `/θ/`, `/ð/`, `/w-v/`, `/h/`, `/r/`, `/ŋ/`, `/æ-e/`, `/ɪ-i:/` fonema GOP baholari va xatolar bilan belgilangan inglizcha nutq.
3. **3-Qatlam (Model Fine-Tuning):**
   * `train_whisper_lora.py` — `openai/whisper-large-v3-turbo` ni **PEFT LoRA** orqali o'zbekcha aksentli inglizcha va o'zbek-ingliz nutqiga moslash (`--commercial-only` qo'llab-quvvatlaydi).
   * `train_phoneme_gop.py` — `wav2vec2` CTC fonema tanuvchi modelini o'qitish (**Goodness of Pronunciation / GOP**).
   * **Yorliqlar qoidasi (`spoken_labels.py`):** ikkala model ham kutilgan matnni emas, **aslida aytilganini** o'rganadi, aks holda "sree" deganni "three" deb yashirishga o'rganib qoladi. Whisper faqat so'zma-so'z transkripti bor yozuvlarni (rozilik bergan foydalanuvchilar + xatosiz o'qilgan ochiq namunalar), fonema modeli esa inson belgilagan tovushlarni (IPA yoki SpeechOcean762 `mispronunciations`) oladi. Bunday yorlig'i yo'q yozuv o'tkazib yuboriladi va soni ekranga chiqadi. Avval yuklangan `manifest.jsonl` da bu yorliqlar yo'q: `npm run training:fetch-datasets` ni qayta ishga tushiring.
   * `export_gemini_sft.ts` — Yig'ilgan va yuklangan namunalarni **Google Gemini Supervised Fine-Tuning (SFT)** JSONL formatiga eksport qilish.

## Ishga Tushirish

1. Internetdan O'zbekcha aksentli va SpeechOcean762 GOP datasetlarini `16kHz` WAV ko'rinishida yuklab olish:
   ```bash
   npm run training:fetch-datasets
   # Yoki faqat tijorat uchun Apache-2.0 ma'lumotlar:
   python training/fetch_public_datasets.py --commercial-only --speechocean-limit 200
   ```
2. `manifest.jsonl` dan Gemini SFT faylini yaratish:
   ```bash
   npm run training:export-sft
   ```
3. GPU muhitda Whisper LoRA va Fonema GOP treningini boshlash:
   ```bash
   pip install -r training/requirements.txt
   python training/train_whisper_lora.py --manifest training-data/manifest.jsonl --output training/outputs/whisper-uz-lora
   python training/train_phoneme_gop.py --manifest training-data/manifest.jsonl --output training/outputs/wav2vec2-uz-gop
   ```
