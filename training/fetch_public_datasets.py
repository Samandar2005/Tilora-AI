"""
Tilora AI — Layer 2 Public Dataset Bootstrapper (Uzbek-Accented English & GOP)
==============================================================================
Populates `training-data/manifest.jsonl` + 16kHz mono PCM WAV files when local
user recordings are not yet available by combining:
  1. Direct Uzbek + closely related Turkic/Central-Asian/Russian L2 English
     speakers from HuggingFace `changelinglab/speechaccentarchive-pr`
     (license: cc-by-nc-sa-2.0 — research & benchmarking).
  2. Word/phoneme-level Goodness-of-Pronunciation (GOP) English L2 errors
     filtered for Tilora's Top-12 Uzbek L1 targets from `mispeech/speechocean762`
     (license: apache-2.0 — commercial & production-friendly).

Uses pure Python 3 standard library (`wave`, `struct`, `urllib`) so it runs
without `ffmpeg` or heavy audio dependencies on Windows, macOS, and Linux.
"""

from __future__ import annotations

import argparse
import array
from datetime import datetime, timezone
import io
import json
from pathlib import Path
import time
import urllib.error
import urllib.parse
import urllib.request
import wave

from spoken_labels import spoken_phones

HF_ROWS_URL = "https://datasets-server.huggingface.co/rows"
USER_AGENT = "TiloraAI-DatasetBootstrap/1.0"

STELLA_EXPECTED_TEXT = (
    "Please call Stella. Ask her to bring these things with her from the store: "
    "Six spoons of fresh snow peas, five thick slabs of blue cheese, and maybe "
    "a snack for her brother Bob. We also need a small plastic snake and a big "
    "toy frog for the kids. She can scoop these things into three red bags, "
    "and we will go meet her Wednesday at the train station."
)
STELLA_DEMO_PHRASE = "Please ask her to bring these things with her from the store."

# Alphabetical bucket slices (<=12 rows per request to avoid HF audio-signing timeouts).
SAA_SEARCH_BUCKETS: list[tuple[int, int, tuple[str, ...]]] = [
    (1200, 10, ("uzbek", "uyghur")),
    (690, 10, ("kazakh", "kyrgyz")),
    (1134, 12, ("tajiki", "tatar")),
    (1180, 12, ("turkish", "turkmen")),
    (1158, 12, ("turkish",)),
    (98, 8, ("azerbaijani",)),
    (946, 12, ("russian",)),
]

# Maps ARPABET phones from SpeechOcean762 -> Tilora Top-12 Uzbek L1 phonetic rule IDs.
ARPABET_TO_UZ_RULE: dict[str, int] = {
    "TH": 1,
    "DH": 2,
    "W": 3,
    "V": 3,
    "HH": 4,
    "P": 5,
    "F": 5,
    "R": 6,
    "ER": 6,
    "B": 7,
    "D": 7,
    "G": 7,
    "Z": 7,
    "NG": 8,
    "AE": 9,
    "EH": 9,
    "IH": 10,
    "IY": 10,
}

UZ_RULE_TIPS: dict[int, str] = {
    1: "/θ/ tovushini 's' yoki 't' emas, til uchini tishlar orasiga qo'yib ayting",
    2: "/ð/ tovushini 'z' yoki 'd' ga almashtirmay, tishlararo jarangli chiqaring",
    3: "/w/ va /v/ ni ajrating: /w/ da lablarni yumaloqlang, tish labga tegmasin",
    4: "/h/ tovushini tomoqdan qattiq 'x' qilmay, yengil nafas bilan chiqaring",
    5: "/p/ va /f/ ni chalkashtirmang: /f/ da yuqori tish pastki labga yengil tegadi",
    6: "Inglizcha /r/ da til uchi tanglayga tegmasdan orqaga qayriladi",
    7: "So'z oxiridagi b, d, g, z jarangli undoshlarini jarangsiz qilib qo'ymang",
    8: "-ng (/ŋ/) oxirida qattiq 'k' yoki 'g' qo'shib yubormang",
    9: "/æ/ (cat) va /e/ (bed) unlilarining og'iz ochilish farqini saqlang",
    10: "Qisqa /ɪ/ va cho'ziq /iː/ unlilarining uzunlik farqini ajrating",
}


def fetch_json_with_retry(url: str, timeout: int = 45, retries: int = 3) -> dict:
    """Fetch JSON over HTTPS with simple backoff against transient 429/5xx or timeouts."""
    last_err: Exception | None = None
    for attempt in range(retries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                return json.loads(resp.read().decode("utf-8"))
        except Exception as err:
            last_err = err
            if attempt + 1 < retries:
                time.sleep(1.2 * (attempt + 1))
    raise RuntimeError(f"Failed fetching {url}: {last_err}")


def download_bytes(url: str, timeout: int = 45, retries: int = 3) -> bytes:
    """Download binary payload over HTTPS with retry."""
    last_err: Exception | None = None
    for attempt in range(retries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                return resp.read()
        except Exception as err:
            last_err = err
            if attempt + 1 < retries:
                time.sleep(1.2 * (attempt + 1))
    raise RuntimeError(f"Failed downloading {url}: {last_err}")


def _pcm_bytes_to_mono_samples(raw_frames: bytes, channels: int, sampwidth: int) -> list[int]:
    """Decode 8/16/24/32-bit PCM frames into signed 16-bit mono samples."""
    if sampwidth == 2:
        samples = array.array("h")
        samples.frombytes(raw_frames)
        if channels == 1:
            return list(samples)
        return [
            int(sum(samples[i : i + channels]) / channels)
            for i in range(0, len(samples) - channels + 1, channels)
        ]

    frame_size = channels * sampwidth
    total_frames = len(raw_frames) // frame_size
    out: list[int] = []
    for f_idx in range(total_frames):
        base = f_idx * frame_size
        ch_sum = 0
        for ch in range(channels):
            chunk = raw_frames[base + ch * sampwidth : base + (ch + 1) * sampwidth]
            if sampwidth == 1:
                val = (chunk[0] - 128) * 256
            elif sampwidth == 3:
                padded = chunk + (b"\xff" if (chunk[2] & 0x80) else b"\x00")
                val = int.from_bytes(padded, "little", signed=True) >> 8
            elif sampwidth == 4:
                val = int.from_bytes(chunk, "little", signed=True) >> 16
            else:
                raise ValueError(f"Unsupported sample width: {sampwidth}")
            ch_sum += val
        out.append(int(ch_sum / channels))
    return out


def resample_wav_to_16k_mono(raw_wav_bytes: bytes, max_seconds: float | None = None) -> tuple[bytes, float]:
    """
    Resample an arbitrary PCM WAV buffer into 16kHz 16-bit mono PCM WAV in memory.
    Uses linear interpolation so Whisper & wav2vec2 scripts can load directly without ffmpeg.
    """
    with wave.open(io.BytesIO(raw_wav_bytes), "rb") as wf:
        channels = wf.getnchannels()
        sampwidth = wf.getsampwidth()
        src_rate = wf.getframerate()
        nframes = wf.getnframes()
        raw_frames = wf.readframes(nframes)

    if src_rate <= 0 or nframes <= 0:
        raise ValueError("Empty WAV payload")

    target_rate = 16000
    if channels == 1 and sampwidth == 2 and src_rate == target_rate:
        if max_seconds and nframes > int(max_seconds * target_rate):
            max_frames = int(max_seconds * target_rate)
            trimmed = raw_frames[: max_frames * 2]
            buf = io.BytesIO()
            with wave.open(buf, "wb") as out_wf:
                out_wf.setnchannels(1)
                out_wf.setsampwidth(2)
                out_wf.setframerate(target_rate)
                out_wf.writeframes(trimmed)
            return buf.getvalue(), round(max_frames / target_rate, 2)
        return raw_wav_bytes, round(nframes / target_rate, 2)

    mono = _pcm_bytes_to_mono_samples(raw_frames, channels, sampwidth)
    if max_seconds:
        max_src = int(max_seconds * src_rate)
        if len(mono) > max_src:
            mono = mono[:max_src]

    out_len = max(1, int(round(len(mono) * target_rate / src_rate)))
    ratio = (len(mono) - 1) / max(1, out_len - 1)
    resampled = array.array("h")
    max_idx = len(mono) - 1
    for i in range(out_len):
        pos = i * ratio
        idx = int(pos)
        frac = pos - idx
        s0 = mono[idx]
        s1 = mono[min(idx + 1, max_idx)]
        val = int(round(s0 + (s1 - s0) * frac))
        resampled.append(max(-32768, min(32767, val)))

    out_buf = io.BytesIO()
    with wave.open(out_buf, "wb") as out_wf:
        out_wf.setnchannels(1)
        out_wf.setsampwidth(2)
        out_wf.setframerate(target_rate)
        out_wf.writeframes(resampled.tobytes())
    return out_buf.getvalue(), round(out_len / target_rate, 2)


def _format_uzbek_feedback(rule_ids: list[int], extra_detail: str = "") -> str:
    if not rule_ids:
        return "Talaffuzingiz aniq va tushunarli chiqdi. Shu ohangni saqlab qoling!"
    tips = [UZ_RULE_TIPS[r] for r in rule_ids[:2] if r in UZ_RULE_TIPS]
    lead = f"{extra_detail} " if extra_detail else ""
    return f"{lead}{'. '.join(tips)}.".strip()


def analyze_saa_ipa_to_uzbek_rules(ipa: str) -> tuple[list[int], int, str]:
    """
    Map real human IPA transcript from Speech Accent Archive ('Please call Stella...')
    into Tilora's Top-12 Uzbek L1 phonetic rule IDs + calibrated feedback.
    """
    rules: list[int] = []
    # Stella has /θ/ in 'things, with, thick, three' and /ð/ in 'these, the, brother'.
    if "θ" not in ipa or "s" in ipa or "t̪" in ipa:
        if "sɪŋ" in ipa or "s̪ɪ̃ŋ" in ipa or "sɹi" in ipa or "t̪ɪŋ" in ipa or "wɪs" in ipa or "wɪt" in ipa:
            rules.append(1)
    if "ð" not in ipa or "zɪs" in ipa or "d̪iːs" in ipa or "bɹʌz" in ipa or "zəst" in ipa or "zətɹ" in ipa:
        rules.append(2)
    if any(tok in ipa for tok in ("vɪl", "viɔl", "vɪs", "vɪd", "vɛnz", "wɪv", "viv")):
        rules.append(3)
    if "x" in ipa or "χ" in ipa:
        rules.append(4)
    if "pʰ" not in ipa and ("b̥" in ipa or "d̥" in ipa or "ɡ̥" in ipa or "z̥" in ipa or "bop" in ipa or "bikt" in ipa or "kits" in ipa):
        rules.append(7)
    if "nɡ" in ipa or "ŋɡ" in ipa:
        rules.append(8)
    if "r" in ipa and "ɹ" not in ipa:
        rules.append(6)

    if not rules:
        rules = [1, 2]
    deduped = sorted(set(rules))
    score = max(55, min(92, 92 - len(deduped) * 6))
    speaker_focus = ", ".join(f"Qoida #{r}" for r in deduped[:3])
    feedback = _format_uzbek_feedback(deduped, f"Asosiy urg'u ({speaker_focus}):")
    return deduped, score, feedback


def build_speechocean_coaching_labels(
    row: dict,
    include_clean_anchor: bool = False,
) -> tuple[list[int], str, list[dict], str, int] | None:
    """
    Extract phoneme-level mispronunciations & low GOP scores (<1.4) from SpeechOcean762.
    Returns None unless either Top-12 errors are present or `include_clean_anchor` is True for >=9 scores.
    """
    words = row.get("words") or []
    phoneme_errors: list[dict] = []
    matched_rules: list[int] = []
    misheard_tokens: list[str] = []

    for w in words:
        w_text = str(w.get("text", "")).strip()
        explicit_mis = w.get("mispronunciations") or []
        for mp in explicit_mis:
            canon = str(mp.get("canonical-phone", "")).rstrip("012")
            pronounced = str(mp.get("pronounced-phone", "")).rstrip("012")
            rule_id = ARPABET_TO_UZ_RULE.get(canon)
            if rule_id is not None:
                matched_rules.append(rule_id)
            phoneme_errors.append(
                {
                    "word": w_text.lower(),
                    "canonical": canon,
                    "pronounced": pronounced,
                    "accuracy": 0.0,
                }
            )
            misheard_tokens.append(f"{w_text.lower()}[{canon}->{pronounced}]")

        phones = w.get("phones") or []
        accs = w.get("phones-accuracy") or []
        for p, acc in zip(phones, accs):
            canon = str(p).rstrip("012")
            acc_val = float(acc)
            rule_id = ARPABET_TO_UZ_RULE.get(canon)
            if rule_id is not None and acc_val < 1.4:
                matched_rules.append(rule_id)
                phoneme_errors.append(
                    {
                        "word": w_text.lower(),
                        "canonical": canon,
                        "pronounced": "distorted",
                        "accuracy": round(acc_val, 2),
                    }
                )
                misheard_tokens.append(f"{w_text.lower()}[{canon}:{acc_val:.1f}]")

    dedup_rules = sorted(set(matched_rules))
    raw_total = float(row.get("total", row.get("accuracy", 7)))
    pct = max(20, min(98, int(round(raw_total * 10))))

    if dedup_rules:
        first_err = phoneme_errors[0]
        detail = f"'{first_err['word']}' so'zidagi /{first_err['canonical']}/ tovushiga e'tibor bering."
        feedback = _format_uzbek_feedback(dedup_rules, detail)
        heard_note = " ".join(misheard_tokens[:6]) or str(row.get("text", "")).lower()
        return dedup_rules, heard_note, phoneme_errors[:10], feedback, pct

    if include_clean_anchor and raw_total >= 9.0:
        return [], str(row.get("text", "")).lower(), [], _format_uzbek_feedback([]), pct

    return None


def _language_prefix(speaker_id: str) -> str:
    return "".join(ch for ch in speaker_id if ch.isalpha()).lower()


def fetch_speech_accent_archive(
    audio_dir: Path,
    allowed_prefixes: set[str],
    saa_limit: int,
    dry_run: bool,
) -> list[dict]:
    """Fetch Uzbek and related Central-Asian/Turkic/Russian L2 English clips from Speech Accent Archive."""
    entries: list[dict] = []
    seen_ids: set[str] = set()
    per_lang_counts: dict[str, int] = {}

    for offset, length, bucket_prefixes in SAA_SEARCH_BUCKETS:
        if not any(p in allowed_prefixes for p in bucket_prefixes):
            continue
        url = (
            f"{HF_ROWS_URL}?dataset={urllib.parse.quote('changelinglab/speechaccentarchive-pr')}"
            f"&config=default&split=test&offset={offset}&length={length}"
        )
        try:
            data = fetch_json_with_retry(url, timeout=45)
        except Exception as err:
            print(f"[warn] Skipping Speech Accent Archive slice {offset}..{offset + length}: {err}")
            continue
        for item in data.get("rows", []):
            row = item["row"]
            spk_id = str(row["id"])
            lang = _language_prefix(spk_id)
            if lang not in allowed_prefixes or spk_id in seen_ids:
                continue
            max_for_lang = 99 if lang in {"uzbek", "uyghur", "kazakh", "kyrgyz"} else 3
            if per_lang_counts.get(lang, 0) >= max_for_lang:
                continue
            audio_list = row.get("audio") or []
            if not audio_list:
                continue
            seen_ids.add(spk_id)
            per_lang_counts[lang] = per_lang_counts.get(lang, 0) + 1

            sample_id = f"saa-{spk_id}"
            file_name = f"{sample_id}.wav"
            ipa = str(row.get("transcript", ""))
            rule_ids, score_pct, feedback_uz = analyze_saa_ipa_to_uzbek_rules(ipa)

            dur_s = 0.0
            if not dry_run:
                raw_wav = download_bytes(audio_list[0]["src"], timeout=45)
                wav_16k, dur_s = resample_wav_to_16k_mono(raw_wav)
                (audio_dir / file_name).write_bytes(wav_16k)

            entries.append(
                {
                    "sampleId": sample_id,
                    "audioPath": f"audio/{file_name}",
                    "expectedText": STELLA_EXPECTED_TEXT,
                    "heardTranscript": f"[IPA:{lang}] {ipa}",
                    "intendedEnglish": STELLA_EXPECTED_TEXT,
                    "uzRuleIds": rule_ids,
                    "intelligibilityPct": score_pct,
                    "spokenFeedbackUz": feedback_uz,
                    "nativeDemoPhrase": STELLA_DEMO_PHRASE,
                    "targetAccent": "US",
                    "uiLang": "uz_latn",
                    "region": "Uzbekistan-L1" if lang == "uzbek" else f"SisterL1-{lang}",
                    "cefrLevel": "B1",
                    "sourceDataset": "changelinglab/speechaccentarchive-pr",
                    "license": "cc-by-nc-sa-2.0",
                    "speakerLanguage": lang,
                    "ipaTranscript": ipa,
                    "durationSec": dur_s,
                    "createdAtIso": datetime.now(timezone.utc).isoformat(),
                }
            )
            if len(entries) >= saa_limit:
                return entries
    return entries


def fetch_speechocean762(
    audio_dir: Path,
    limit: int,
    dry_run: bool,
) -> list[dict]:
    """Fetch commercial Apache-2.0 non-native English clips targeting Tilora's Top-12 phonemes."""
    entries: list[dict] = []
    clean_budget = max(2, limit // 7)
    clean_count = 0
    page_size = 50
    offset = 0

    while len(entries) < limit and offset < 2500:
        url = (
            f"{HF_ROWS_URL}?dataset={urllib.parse.quote('mispeech/speechocean762')}"
            f"&config=default&split=train&offset={offset}&length={page_size}"
        )
        try:
            data = fetch_json_with_retry(url, timeout=45)
        except Exception as err:
            print(f"[warn] Skipping SpeechOcean762 rows {offset}..{offset + page_size}: {err}")
            offset += page_size
            continue
        rows = data.get("rows", [])
        if not rows:
            break

        for row_wrap in rows:
            row = row_wrap["row"]
            want_clean = clean_count < clean_budget
            parsed = build_speechocean_coaching_labels(row, include_clean_anchor=want_clean)
            if parsed is None:
                continue
            rule_ids, heard_note, phoneme_errors, feedback_uz, pct = parsed
            if not rule_ids:
                clean_count += 1

            audio_list = row.get("audio") or []
            if not audio_list:
                continue

            row_idx = row_wrap.get("row_idx", offset)
            spk = str(row.get("speaker", "unk"))
            sample_id = f"so762-{spk}-{row_idx}"
            file_name = f"{sample_id}.wav"
            clean_text = " ".join(str(row.get("text", "")).lower().split())
            expected_cap = clean_text[:1].upper() + clean_text[1:]
            has_mistake = bool(phoneme_errors) or any(
                w.get("mispronunciations") for w in row.get("words") or []
            )

            dur_s = 0.0
            if not dry_run:
                raw_wav = download_bytes(audio_list[0]["src"], timeout=45)
                wav_16k, dur_s = resample_wav_to_16k_mono(raw_wav)
                (audio_dir / file_name).write_bytes(wav_16k)

            entries.append(
                {
                    # What was said, for training; absent when the annotators could not name a sound
                    "spokenPhones": spoken_phones(row.get("words") or []),
                    "verbatimTranscript": "" if has_mistake else expected_cap,
                    "sampleId": sample_id,
                    "audioPath": f"audio/{file_name}",
                    "expectedText": expected_cap,
                    "heardTranscript": f"{expected_cap} ({heard_note})",
                    "intendedEnglish": expected_cap,
                    "uzRuleIds": rule_ids,
                    "intelligibilityPct": pct,
                    "spokenFeedbackUz": feedback_uz,
                    "nativeDemoPhrase": expected_cap,
                    "targetAccent": "US",
                    "uiLang": "uz_latn",
                    "region": "SpeechOcean762-L2",
                    "cefrLevel": "B1",
                    "sourceDataset": "mispeech/speechocean762",
                    "license": "apache-2.0",
                    "phonemeErrors": phoneme_errors,
                    "durationSec": dur_s,
                    "createdAtIso": datetime.now(timezone.utc).isoformat(),
                }
            )
            if len(entries) >= limit:
                break
        offset += page_size
    return entries


def merge_into_manifest(manifest_path: Path, new_entries: list[dict]) -> tuple[int, int]:
    """Merge new entries into `manifest.jsonl` deduplicating by `sampleId`."""
    existing_by_id: dict[str, dict] = {}
    ordered_ids: list[str] = []

    if manifest_path.exists():
        for raw_line in manifest_path.read_text(encoding="utf-8").splitlines():
            line = raw_line.strip()
            if not line:
                continue
            item = json.loads(line)
            sid = str(item.get("sampleId", ""))
            if sid and sid not in existing_by_id:
                ordered_ids.append(sid)
            if sid:
                existing_by_id[sid] = item

    added = 0
    for entry in new_entries:
        sid = str(entry["sampleId"])
        if sid not in existing_by_id:
            ordered_ids.append(sid)
            added += 1
        existing_by_id[sid] = entry

    lines = [json.dumps(existing_by_id[sid], ensure_ascii=False) for sid in ordered_ids]
    manifest_path.write_text("\n".join(lines) + ("\n" if lines else ""), encoding="utf-8")
    return added, len(ordered_ids)


def resolve_saa_prefixes(group_arg: str) -> set[str]:
    groups = {g.strip().lower() for g in group_arg.split(",") if g.strip()}
    mapping = {
        "uzbek": {"uzbek"},
        "central_asia": {"uzbek", "uyghur", "kazakh", "kyrgyz", "turkmen", "tajiki"},
        "turkic": {"uzbek", "uyghur", "kazakh", "kyrgyz", "turkmen", "tatar", "azerbaijani", "turkish"},
        "russian": {"russian"},
    }
    prefixes: set[str] = set()
    for g in groups:
        prefixes |= mapping.get(g, {g})
    return prefixes


def main() -> None:
    parser = argparse.ArgumentParser(description="Bootstrap Layer-2 Uzbek Accent & Pronunciation GOP datasets")
    parser.add_argument("--output", type=Path, default=Path("training-data"))
    parser.add_argument(
        "--commercial-only",
        action="store_true",
        help="Skip cc-by-nc-sa Speech Accent Archive and download only Apache-2.0 SpeechOcean762",
    )
    parser.add_argument(
        "--saa-groups",
        default="uzbek,central_asia,turkic,russian",
        help="Comma-separated Speech Accent Archive groups or language prefixes",
    )
    parser.add_argument("--saa-limit", type=int, default=25, help="Max Speech Accent Archive speakers")
    parser.add_argument("--speechocean-limit", type=int, default=60, help="Max SpeechOcean762 utterances")
    parser.add_argument("--dry-run", action="store_true", help="Inspect/build metadata without downloading WAVs")
    opts = parser.parse_args()

    out_dir = opts.output
    audio_dir = out_dir / "audio"
    audio_dir.mkdir(parents=True, exist_ok=True)
    manifest_path = out_dir / "manifest.jsonl"

    all_entries: list[dict] = []
    if not opts.commercial_only and opts.saa_limit > 0:
        prefixes = resolve_saa_prefixes(opts.saa_groups)
        saa_entries = fetch_speech_accent_archive(audio_dir, prefixes, opts.saa_limit, opts.dry_run)
        print(f"Speech Accent Archive fetched: {len(saa_entries)} clips (Uzbek + sister L1)")
        all_entries.extend(saa_entries)

    if opts.speechocean_limit > 0:
        so_entries = fetch_speechocean762(audio_dir, opts.speechocean_limit, opts.dry_run)
        print(f"SpeechOcean762 (Apache-2.0) fetched: {len(so_entries)} Top-12 phoneme clips")
        all_entries.extend(so_entries)

    added, total = merge_into_manifest(manifest_path, all_entries)
    print(f"Manifest updated -> {manifest_path} (+{added} new, {total} total samples)")


if __name__ == "__main__":
    main()
