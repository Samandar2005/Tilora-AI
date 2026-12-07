# Tilora AI — O'zbek Aksenti Bo'yicha Model O'qitish (`training/`)

Ushbu papka **O'zbekcha aksentli inglizcha nutqni** (va o'zbek-ingliz aralash nutqni) aniq tushunish, xato tovushlarni kontekst bilan yashirmasdan ushlash va tabiiy o'zbekcha ovozli tahlil berish uchun mo'ljallangan **4 qatlamli AI trening tizimi**ni o'z ichiga oladi.

## Qatlamlar
1. **1-Qatlam (Kod ichida darhol ishlaydi):** `apps/api/src/domain/uzbekAccentCalibration.ts` — Top-12 O'zbek L1 fonetik chalkashuv matritsasi (`/θ/->s/t`, `/w/->v`, `/h/->x`, `/f/->p`, urg'u) va avto-tuzatishsiz (*verbatim*) akustik prompt.
2. **2-Qatlam (Opt-In Dataset Flywheel):** Foydalanuvchi roziligi (`optInDataset: true`) bilan anonim `WAV` + `manifest.jsonl` yig'iladi (`training-data/`). Hech qanday PII (ism, telefon, Telegram ID) yozilmaydi.
3. **3-Qatlam (Model Fine-Tuning):**
   * `train_whisper_lora.py` — `openai/whisper-large-v3-turbo` ni **PEFT LoRA** orqali o'zbekcha aksentli inglizcha va o'zbek-ingliz nutqiga moslash (verbatim transkript).
   * `train_phoneme_gop.py` — `facebook/wav2vec2-xlsr-53-espeak-cv-ft` / `wav2vec2` CTC fonema tanuvchi modelini o'qitish (**Goodness of Pronunciation / GOP**).
   * `export_gemini_sft.ts` — Yig'ilgan va ustozlar tekshirgan namunalarni **Google Gemini Supervised Fine-Tuning (SFT)** JSONL formatiga eksport qilish.

## Ishga Tushirish

1. `manifest.jsonl` dan Gemini SFT faylini yaratish:
   ```bash
   npm run training:export-sft
   ```
2. GPU muhitda Whisper LoRA va Fonema GOP treningini boshlash:
   ```bash
   pip install -r training/requirements.txt
   python training/train_whisper_lora.py --manifest training-data/manifest.jsonl --output training/outputs/whisper-uz-lora
   python training/train_phoneme_gop.py --manifest training-data/manifest.jsonl --output training/outputs/wav2vec2-uz-gop
   ```
