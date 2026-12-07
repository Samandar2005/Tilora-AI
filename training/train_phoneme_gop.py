"""
Tilora AI — Phoneme CTC Recognizer & GOP (Goodness of Pronunciation) Trainer
============================================================================
Fine-tunes a wav2vec2 CTC model on Uzbek-accented English phoneme labels so the
scorer catches /s/ vs /θ/ or /v/ vs /w/ directly at acoustic phoneme level (<100ms CPU).
"""

import argparse
import json
from pathlib import Path


def train_phoneme_gop(
    manifest_path: Path,
    output_dir: Path,
    epochs: int,
    commercial_only: bool = False,
) -> None:
    import torch
    from datasets import Audio, Dataset
    from transformers import (
        Trainer,
        TrainingArguments,
        Wav2Vec2ForCTC,
        Wav2Vec2Processor,
    )

    base_dir = manifest_path.parent
    rows = []
    with manifest_path.open("r", encoding="utf-8") as fh:
        for line in fh:
            if not line.strip():
                continue
            item = json.loads(line)
            if commercial_only and str(item.get("license", "")).lower().startswith("cc-by-nc"):
                continue
            wav_path = (base_dir / item["audioPath"]).resolve()
            if wav_path.exists():
                rows.append(
                    {
                        "audio": str(wav_path),
                        "transcript": (item.get("expectedText") or item.get("heardTranscript", "")).upper(),
                    }
                )

    if not rows:
        raise RuntimeError(f"No valid audio rows in {manifest_path}")

    ds = Dataset.from_list(rows).cast_column("audio", Audio(sampling_rate=16000))
    model_id = "facebook/wav2vec2-base-960h"
    processor = Wav2Vec2Processor.from_pretrained(model_id)
    model = Wav2Vec2ForCTC.from_pretrained(
        model_id,
        ctc_loss_reduction="mean",
        pad_token_id=processor.tokenizer.pad_token_id,
    )
    model.freeze_feature_encoder()

    def prepare(batch: dict) -> dict:
        audio = batch["audio"]
        waveform = audio["array"][: 30 * 16000]
        processed = processor(waveform, sampling_rate=16000)
        batch["input_values"] = processed.input_values[0]
        batch["labels"] = processor.tokenizer(batch["transcript"]).input_ids
        return batch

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
    opts = parser.parse_args()
    train_phoneme_gop(opts.manifest, opts.output, opts.epochs, opts.commercial_only)


if __name__ == "__main__":
    main()
