"""Unit tests for Tilora AI Layer-2 public dataset bootstrapper."""

import io
import json
from pathlib import Path
import struct
import sys
import tempfile
import unittest
import wave

sys.path.insert(0, str(Path(__file__).resolve().parent))
import fetch_public_datasets as fpd  # noqa: E402


def _make_wav(sample_rate: int, channels: int, duration_sec: float) -> bytes:
    frames = int(sample_rate * duration_sec)
    buf = io.BytesIO()
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(channels)
        wf.setsampwidth(2)
        wf.setframerate(sample_rate)
        sample = struct.pack("<" + "h" * channels, *([1200] * channels))
        wf.writeframes(sample * frames)
    return buf.getvalue()


class TestTrainingDatasetPipeline(unittest.TestCase):
    def test_resamples_stereo_44k_wav_to_16k_mono(self) -> None:
        raw_wav = _make_wav(44100, 2, 0.5)
        resampled, dur = fpd.resample_wav_to_16k_mono(raw_wav)
        self.assertAlmostEqual(dur, 0.5, delta=0.05)
        with wave.open(io.BytesIO(resampled), "rb") as wf:
            self.assertEqual(wf.getnchannels(), 1)
            self.assertEqual(wf.getsampwidth(), 2)
            self.assertEqual(wf.getframerate(), 16000)

    def test_analyzes_uzbek1_ipa_for_top12_rules(self) -> None:
        ipa = "plɪskɑlstɛlʌashʲəɹtobriŋzɪssiŋswɪshʲʊɹviɔlsonidbɹɑzəɹbopzɨkitssɹiɹɛd"
        rules, score, feedback = fpd.analyze_saa_ipa_to_uzbek_rules(ipa)
        self.assertIn(1, rules)  # /θ/ -> /s/
        self.assertIn(2, rules)  # /ð/ -> /z/
        self.assertIn(3, rules)  # /w/ -> /v/
        self.assertIn(7, rules)  # final devoicing
        self.assertTrue(50 <= score <= 95)
        self.assertTrue(len(feedback) > 10)

    def test_extracts_speechocean762_gop_errors(self) -> None:
        row = {
            "text": "THEN HE WENT TO THEME PARK",
            "total": 6,
            "accuracy": 6,
            "words": [
                {
                    "text": "THEME",
                    "phones": ["TH", "IY0", "M"],
                    "phones-accuracy": [1.2, 0.0, 2.0],
                    "mispronunciations": [
                        {"canonical-phone": "IY", "pronounced-phone": "AH"}
                    ],
                }
            ],
        }
        parsed = fpd.build_speechocean_coaching_labels(row)
        self.assertIsNotNone(parsed)
        rules, heard, errors, feedback, pct = parsed  # type: ignore[misc]
        self.assertIn(1, rules)
        self.assertIn(10, rules)
        self.assertEqual(pct, 60)
        self.assertTrue(any(e["word"] == "theme" for e in errors))
        self.assertIn("theme", feedback)
        self.assertIn("theme", heard)

    def test_merge_manifest_deduplicates_sample_ids(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            manifest = Path(tmp) / "manifest.jsonl"
            e1 = {"sampleId": "saa-uzbek1", "expectedText": "Hello"}
            e2 = {"sampleId": "so762-0001-1", "expectedText": "Three"}
            added1, total1 = fpd.merge_into_manifest(manifest, [e1, e2])
            self.assertEqual((added1, total1), (2, 2))
            added2, total2 = fpd.merge_into_manifest(manifest, [e1])
            self.assertEqual((added2, total2), (0, 2))
            lines = [json.loads(x) for x in manifest.read_text(encoding="utf-8").splitlines() if x]
            self.assertEqual(len(lines), 2)


if __name__ == "__main__":
    unittest.main()
