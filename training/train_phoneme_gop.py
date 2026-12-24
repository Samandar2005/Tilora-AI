"""
Tilora AI — Phoneme CTC Recognizer & GOP (Goodness of Pronunciation) Trainer
============================================================================
Fine-tunes a wav2vec2 CTC model on Uzbek-accented English phoneme labels so the
scorer catches /s/ vs /θ/ or /v/ vs /w/ directly at acoustic phoneme level (<100ms CPU).
Labels are the IPA sounds people annotated in the recording (see `spoken_labels.py`): a model
trained on the spelling of the expected sentence could not tell /s/ from /θ/ at all.
"""

import argparse
import json
from pathlib import Path

from spoken_labels import (
    build_phoneme_vocab,
    load_labelled_clips,
    phoneme_label,
    require_clips,
)

BASE_MODEL = "facebook/wav2vec2-base-960h"


def train_phoneme_gop(
    manifest_path: Path,
    output_dir: Path,
    epochs: int,
    commercial_only: bool = False,
    base_model: str = BASE_MODEL,
) -> None:
    clips, skipped = load_labelled_clips(manifest_path, phoneme_label, commercial_only)
    require_clips(
        clips,
        skipped,
        "Download the annotated public clips first: npm run training:fetch-datasets",
    )
    vocab = build_phoneme_vocab([phones for _audio, phones in clips])

    import torch
    from datasets import Audio, Dataset
    from transformers import (
        Trainer,
        TrainingArguments,
        Wav2Vec2CTCTokenizer,
        Wav2Vec2FeatureExtractor,
        Wav2Vec2ForCTC,
        Wav2Vec2Processor,
    )

    output_dir.mkdir(parents=True, exist_ok=True)
    vocab_path = output_dir / "vocab.json"
    vocab_path.write_text(json.dumps(vocab, ensure_ascii=False), encoding="utf-8")
    tokenizer = Wav2Vec2CTCTokenizer(
        str(vocab_path), unk_token="[UNK]", pad_token="[PAD]", word_delimiter_token="|"
    )
    processor = Wav2Vec2Processor(
        feature_extractor=Wav2Vec2FeatureExtractor.from_pretrained(base_model), tokenizer=tokenizer
    )
    # The base model spells letters; its output layer is replaced by one for the phoneme vocabulary
    model = Wav2Vec2ForCTC.from_pretrained(
        base_model,
        vocab_size=len(vocab),
        ctc_loss_reduction="mean",
        pad_token_id=tokenizer.pad_token_id,
        ignore_mismatched_sizes=True,
    )
    ds = Dataset.from_list(
        [{"audio": str(audio), "phones": phones} for audio, phones in clips]
    ).cast_column("audio", Audio(sampling_rate=16000))
    model.freeze_feature_encoder()

    def prepare(batch: dict) -> dict:
        audio = batch["audio"]
        waveform = audio["array"][: 30 * 16000]
        processed = processor(waveform, sampling_rate=16000)
        return {
            "input_values": processed.input_values[0],
            "labels": [vocab[phone] for phone in batch["phones"]],
        }

    encoded = ds.map(prepare, remove_columns=ds.column_names)

    def collate_ctc(features: list[dict]) -> dict:
        input_features = [{"input_values": f["input_values"]} for f in features]
        batch = processor.pad(input_features, padding=True, return_tensors="pt")
        label_features = [{"input_ids": f["labels"]} for f in features]
        labels_batch = processor.pad(labels=label_features, padding=True, return_tensors="pt")
        labels = labels_batch["input_ids"].masked_fill(labels_batch.attention_mask.ne(1), -100)
        batch["labels"] = labels
        return batch

    args = TrainingArguments(
        output_dir=str(output_dir),
        per_device_train_batch_size=4,
        learning_rate=3e-4,
        num_train_epochs=epochs,
        fp16=torch.cuda.is_available(),
        logging_steps=10,
        save_strategy="epoch",
    )

    trainer = Trainer(
        model=model,
        args=args,
        train_dataset=encoded,
        data_collator=collate_ctc,
    )
    trainer.train()
    model.save_pretrained(str(output_dir))
    processor.save_pretrained(str(output_dir))
    print(f"Saved Uzbek phoneme CTC scorer to {output_dir}")


def main() -> None:
    parser = argparse.ArgumentParser(description="Fine-tune wav2vec2 CTC phoneme scorer")
    parser.add_argument("--manifest", type=Path, default=Path("training-data/manifest.jsonl"))
    parser.add_argument("--output", type=Path, default=Path("training/outputs/wav2vec2-uz-gop"))
    parser.add_argument("--epochs", type=int, default=5)
    parser.add_argument("--commercial-only", action="store_true")
    parser.add_argument("--base-model", default=BASE_MODEL)
    opts = parser.parse_args()
    train_phoneme_gop(
        opts.manifest, opts.output, opts.epochs, opts.commercial_only, opts.base_model
    )


if __name__ == "__main__":
    main()
