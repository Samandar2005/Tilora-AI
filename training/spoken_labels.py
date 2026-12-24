"""
Tilora AI — labels of what was actually said
============================================
An accent model must learn the sounds in the recording, not the sentence the learner was supposed
to read: training "three" on a clip where the learner said "sree" teaches it to hide the mistake.
Both trainers therefore take their labels from here, and a clip without a trustworthy label is left
out instead of falling back to the expected text.

Pure standard library, so the rules can be tested without the heavy training packages.
"""

from __future__ import annotations

from collections import Counter
from collections.abc import Callable
import json
from pathlib import Path
from typing import TypeVar
import unicodedata

Label = TypeVar("Label")

# One IPA symbol per token, so labels from ARPAbet and from IPA transcripts share one vocabulary.
ARPABET_TO_IPA: dict[str, tuple[str, ...]] = {
    "AA": ("ɑ",), "AE": ("æ",), "AH": ("ʌ",), "AO": ("ɔ",), "AW": ("a", "ʊ"), "AY": ("a", "ɪ"),
    "B": ("b",), "CH": ("t", "ʃ"), "D": ("d",), "DH": ("ð",), "EH": ("ɛ",), "ER": ("ɝ",),
    "EY": ("e", "ɪ"), "F": ("f",), "G": ("ɡ",), "HH": ("h",), "IH": ("ɪ",), "IY": ("i",),
    "JH": ("d", "ʒ"), "K": ("k",), "L": ("l",), "M": ("m",), "N": ("n",), "NG": ("ŋ",),
    "OW": ("o", "ʊ"), "OY": ("ɔ", "ɪ"), "P": ("p",), "R": ("ɹ",), "S": ("s",), "SH": ("ʃ",),
    "T": ("t",), "TH": ("θ",), "UH": ("ʊ",), "UW": ("u",), "V": ("v",), "W": ("w",), "Y": ("j",),
    "Z": ("z",), "ZH": ("ʒ",),
}  # fmt: skip

_SPELLINGS = {"g": "ɡ", "ʧ": "tʃ", "ʤ": "dʒ", "ɚ": "ɝ"}
_VOICELESS_RING = "\u0325"  # IPA diacritic: "z̥" is a z said without voice
_DEVOICED = {"b": "p", "d": "t", "ɡ": "k", "v": "f", "z": "s", "ð": "θ", "ʒ": "ʃ"}


def spoken_phones(words: list[dict]) -> list[str] | None:
    """
    The IPA sounds a SpeechOcean762 speaker produced, with annotated mistakes put in place of the
    dictionary sounds. `None` when the annotators heard something they could not name.
    """
    phones: list[str] = []
    for word in words:
        said_instead = {
            int(m["index"]): str(m.get("pronounced-phone", ""))
            for m in word.get("mispronunciations") or []
        }
        for index, canonical in enumerate(word.get("phones") or []):
            phone = said_instead.get(index, str(canonical))
            if phone == "<DEL>":
                continue
            ipa = ARPABET_TO_IPA.get(phone.rstrip("012"))
            if ipa is None:  # "<unk>", or "R*": like R, but not R
                return None
            phones.extend(ipa)
    return phones or None


def tokenize_ipa(transcript: str) -> list[str]:
    """
    Splits a narrow IPA transcript into plain sounds. Length, aspiration and similar detail is
    dropped, but a devoiced final consonant becomes its voiceless pair: that is a Top-12 mistake.
    """
    sounds: list[str] = []
    for char in unicodedata.normalize("NFD", transcript):
        if char == _VOICELESS_RING:
            if sounds:
                sounds[-1] = _DEVOICED.get(sounds[-1], sounds[-1])
        elif unicodedata.category(char) in ("Ll", "Lo"):
            sounds.extend(_SPELLINGS.get(char, char))
    return sounds


def phoneme_label(row: dict) -> list[str] | None:
    """Sounds for the phoneme recognizer, from human annotation only."""
    if row.get("spokenPhones"):
        return [str(p) for p in row["spokenPhones"]]
    if row.get("ipaTranscript"):
        return tokenize_ipa(str(row["ipaTranscript"])) or None
    return None


def verbatim_label(row: dict) -> str | None:
    """
    Words for Whisper exactly as they were said. Public clips qualify only when the fetcher marked
    them as read without a mistake; learner clips carry the verbatim transcript of the coach.
    """
    text = row.get("verbatimTranscript")
    if text is None and not row.get("sourceDataset"):
        text = row.get("heardTranscript")
    text = str(text or "").strip()
    # "[NAME]" and similar privacy tokens replace words that are still audible in the clip
    if not any(c.isalpha() for c in text) or "[" in text:
        return None
    return text[:400]


def is_commercial(row: dict) -> bool:
    return not str(row.get("license", "")).lower().startswith("cc-by-nc")


def _is_wav(path: Path) -> bool:
    with path.open("rb") as fh:
        return fh.read(4) == b"RIFF"


def load_labelled_clips(
    manifest_path: Path,
    label_of: Callable[[dict], Label | None],
    commercial_only: bool = False,
) -> tuple[list[tuple[Path, Label]], Counter[str]]:
    """Clips that can be trained on, and how many were left out for which reason."""
    clips: list[tuple[Path, Label]] = []
    skipped: Counter[str] = Counter()
    for line in manifest_path.read_text(encoding="utf-8").splitlines():
        if not line.strip():
            continue
        row = json.loads(line)
        audio = (manifest_path.parent / row["audioPath"]).resolve()
        label = label_of(row)
        if commercial_only and not is_commercial(row):
            skipped["non-commercial license"] += 1
        elif not audio.exists() or not _is_wav(audio):
            skipped["no WAV file"] += 1
        elif label is None:
            skipped["no label of what was said"] += 1
        else:
            clips.append((audio, label))
    return clips, skipped


def require_clips(clips: list, skipped: Counter[str], hint: str) -> None:
    print(f"Training on {len(clips)} clips; left out: {dict(skipped) or 'none'}")
    if not clips:
        raise SystemExit(f"Nothing to train on. {hint}")


def build_phoneme_vocab(labels: list[list[str]]) -> dict[str, int]:
    """Every sound of the data plus every English sound, so the vocabulary does not depend on luck."""
    english = {sound for ipa in ARPABET_TO_IPA.values() for sound in ipa}
    sounds = sorted(english.union(*labels))
    return {token: i for i, token in enumerate(["[PAD]", "[UNK]", "|", *sounds])}
