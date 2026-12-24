"""
Tilora AI — Whisper-Large-v3-Turbo PEFT LoRA Fine-Tuning for Uzbek-Accented English
===================================================================================
Trains Whisper with LoRA adapters on opt-in anonymized `manifest.jsonl` clips
so STT preserves verbatim Uzbek-accented English and Uzlish code-switching.
Labels are the words as they were said (see `spoken_labels.py`), never the expected sentence.
"""

import argparse
from pathlib import Path

from spoken_labels import load_labelled_clips, require_clips, verbatim_label

BASE_MODEL = "openai/whisper-large-v3-turbo"


def train_whisper_lora(
    manifest_path: Path,
    output_dir: Path,
    epochs: int,
    batch_size: int,
    commercial_only: bool = False,
    base_model: str = BASE_MODEL,
) -> None:
    clips, skipped = load_labelled_clips(manifest_path, verbatim_label, commercial_only)
    require_clips(
        clips,
        skipped,
        "Whisper needs clips with a verbatim transcript: recordings of learners who opted in.",
    )

    import torch
    from datasets import Audio, Dataset
    from peft import LoraConfig, get_peft_model
    from transformers import (
        Seq2SeqTrainer,
        Seq2SeqTrainingArguments,
        WhisperForConditionalGeneration,
        WhisperProcessor,
    )

    dataset_rows = [{"audio": str(audio), "text": text} for audio, text in clips]
    ds = Dataset.from_list(dataset_rows).cast_column("audio", Audio(sampling_rate=16000))
    processor = WhisperProcessor.from_pretrained(base_model, language="english", task="transcribe")
    model = WhisperForConditionalGeneration.from_pretrained(
        base_model,
        torch_dtype=torch.float16 if torch.cuda.is_available() else torch.float32,
    )

    lora_cfg = LoraConfig(
        r=16,
        lora_alpha=32,
        target_modules=["q_proj", "v_proj"],
        lora_dropout=0.05,
        bias="none",
    )
    model = get_peft_model(model, lora_cfg)
    model.print_trainable_parameters()

    def prepare_batch(batch: dict) -> dict:
        audio = batch["audio"]
        waveform = audio["array"][: 30 * 16000]
        feats = processor.feature_extractor(waveform, sampling_rate=16000).input_features[0]
        labels = processor.tokenizer(batch["text"]).input_ids
        return {"input_features": feats, "labels": labels}

    encoded = ds.map(prepare_batch, remove_columns=ds.column_names)

    def collate_fn(features: list[dict]) -> dict:
        input_feats = [{"input_features": f["input_features"]} for f in features]
        batch = processor.feature_extractor.pad(input_feats, return_tensors="pt")
        label_feats = [{"input_ids": f["labels"]} for f in features]
        labels_batch = processor.tokenizer.pad(label_feats, return_tensors="pt")
        labels = labels_batch["input_ids"].masked_fill(labels_batch.attention_mask.ne(1), -100)
        batch["labels"] = labels
        return batch

    args = Seq2SeqTrainingArguments(
        output_dir=str(output_dir),
        per_device_train_batch_size=batch_size,
        learning_rate=1e-4,
        num_train_epochs=epochs,
        fp16=torch.cuda.is_available(),
        logging_steps=10,
        save_strategy="epoch",
        remove_unused_columns=False,
    )

    trainer = Seq2SeqTrainer(
        args=args,
        model=model,
        train_dataset=encoded,
        data_collator=collate_fn,
    )
    trainer.train()
    model.save_pretrained(str(output_dir))
    processor.save_pretrained(str(output_dir))
    print(f"Saved Uzbek-accent LoRA adapter to {output_dir}")


def main() -> None:
    parser = argparse.ArgumentParser(description="Fine-tune Whisper LoRA on Uzbek-accented English")
    parser.add_argument("--manifest", type=Path, default=Path("training-data/manifest.jsonl"))
    parser.add_argument("--output", type=Path, default=Path("training/outputs/whisper-uz-lora"))
    parser.add_argument("--epochs", type=int, default=3)
    parser.add_argument("--batch-size", type=int, default=4)
    parser.add_argument("--commercial-only", action="store_true")
    parser.add_argument("--base-model", default=BASE_MODEL)
    opts = parser.parse_args()
    train_whisper_lora(
        opts.manifest,
        opts.output,
        opts.epochs,
        opts.batch_size,
        opts.commercial_only,
        opts.base_model,
    )


if __name__ == "__main__":
    main()
