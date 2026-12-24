"""Unit tests for Tilora AI Layer-2 public dataset bootstrapper."""

import io
import json
from pathlib import Path
import struct
import sys
import tempfile
import unittest
import unittest.mock
import wave

sys.path.insert(0, str(Path(__file__).resolve().parent))
import fetch_public_datasets as fpd  # noqa: E402
import spoken_labels as labels  # noqa: E402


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

    def test_a_failed_page_does_not_stop_the_speechocean_download(self) -> None:
        page = {"rows": [{"row_idx": 60, "row": SREE_ROW | {"audio": [{"src": "x"}], "speaker": "1"}}]}
        answers = [RuntimeError("timeout"), page, {"rows": []}]

        def fetch(_url: str, timeout: int = 0) -> dict:
            answer = answers.pop(0)
            if isinstance(answer, Exception):
                raise answer
            return answer

        with unittest.mock.patch.object(fpd, "fetch_json_with_retry", fetch):
            entries = fpd.fetch_speechocean762(Path("unused"), limit=5, dry_run=True)
        self.assertEqual(len(entries), 1)
        self.assertEqual(entries[0]["spokenPhones"], ["s", "ɹ", "i"])
        self.assertEqual(entries[0]["verbatimTranscript"], "")


SREE_ROW = {
    "text": "THREE",
    "total": 5,
    "words": [
        {
            "text": "THREE",
            "phones": ["TH", "R", "IY0"],
            "phones-accuracy": [0.0, 2.0, 2.0],
            "mispronunciations": [
                {"canonical-phone": "TH", "index": 0, "pronounced-phone": "S"}
            ],
        }
    ],
}


class TestSpokenLabels(unittest.TestCase):
    """The models must learn the sounds in the recording, not the expected sentence."""

    def test_annotated_mistakes_replace_the_dictionary_sounds(self) -> None:
        self.assertEqual(labels.spoken_phones(SREE_ROW["words"]), ["s", "ɹ", "i"])

    def test_dropped_sounds_disappear_and_unnamed_ones_disqualify_the_clip(self) -> None:
        def word(pronounced: str) -> list[dict]:
            return [
                {
                    "phones": ["B", "AE0", "D"],
                    "mispronunciations": [
                        {"canonical-phone": "D", "index": 2, "pronounced-phone": pronounced}
                    ],
                }
            ]

        self.assertEqual(labels.spoken_phones(word("<DEL>")), ["b", "æ"])
        self.assertIsNone(labels.spoken_phones(word("<unk>")))
        self.assertIsNone(labels.spoken_phones(word("D*")))

    def test_reads_uzbek_mistakes_from_a_narrow_ipa_transcript(self) -> None:
        # "these things", "with her", "slabs" as recorded from Uzbek speakers
        self.assertEqual(labels.tokenize_ipa("ziːs̪ɪ̃ŋs"), ["z", "i", "s", "ɪ", "ŋ", "s"])
        self.assertEqual(labels.tokenize_ipa("svɪt̪hɝ"), ["s", "v", "ɪ", "t", "h", "ɝ"])
        self.assertEqual(labels.tokenize_ipa("slæbz̥"), ["s", "l", "æ", "b", "s"])
        self.assertEqual(labels.tokenize_ipa("ʧiʤ gʰ"), ["t", "ʃ", "i", "d", "ʒ", "ɡ"])

    def test_whisper_learns_only_from_verbatim_words(self) -> None:
        learner = {"heardTranscript": "I sink so", "expectedText": "I think so"}
        self.assertEqual(labels.verbatim_label(learner), "I sink so")
        for row in (
            {"heardTranscript": "", "expectedText": "I think so"},
            {"heardTranscript": "My name is [NAME]", "expectedText": ""},
            {"heardTranscript": "[IPA:uzbek] plɪs", "sourceDataset": "saa", "expectedText": "Please"},
            {"heardTranscript": "Three (three[TH->S])", "sourceDataset": "so", "expectedText": "Three"},
            {"verbatimTranscript": "", "sourceDataset": "so", "expectedText": "Three"},
        ):
            self.assertIsNone(labels.verbatim_label(row), row)
        clean = {"verbatimTranscript": "We call it bear", "sourceDataset": "so"}
        self.assertEqual(labels.verbatim_label(clean), "We call it bear")

    def test_the_phoneme_model_needs_human_annotation(self) -> None:
        self.assertEqual(labels.phoneme_label({"spokenPhones": ["s", "i"]}), ["s", "i"])
        self.assertEqual(labels.phoneme_label({"ipaTranscript": "sɪ"}), ["s", "ɪ"])
        self.assertIsNone(labels.phoneme_label({"expectedText": "Three", "heardTranscript": "sree"}))
        vocab = labels.build_phoneme_vocab([["ʔ", "s"]])
        self.assertIn("ʔ", vocab)
        self.assertNotEqual(vocab["θ"], vocab["s"])
        self.assertEqual(sorted(vocab.values()), list(range(len(vocab))))

    def test_reports_every_clip_it_leaves_out(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            base = Path(tmp)
            (base / "a.wav").write_bytes(_make_wav(16000, 1, 0.1))
            (base / "b.wav").write_bytes(b"webm bytes in a .wav file")
            rows = [
                {"audioPath": "a.wav", "heardTranscript": "I sink so"},
                {"audioPath": "a.wav", "heardTranscript": ""},
                {"audioPath": "b.wav", "heardTranscript": "broken file"},
                {"audioPath": "missing.wav", "heardTranscript": "no file"},
                {"audioPath": "a.wav", "heardTranscript": "x", "license": "cc-by-nc-sa-2.0"},
            ]
            manifest = base / "manifest.jsonl"
            manifest.write_text("\n".join(json.dumps(r) for r in rows) + "\n", encoding="utf-8")
            clips, skipped = labels.load_labelled_clips(manifest, labels.verbatim_label, True)
        self.assertEqual([text for _audio, text in clips], ["I sink so"])
        self.assertEqual(
            dict(skipped),
            {"no label of what was said": 1, "no WAV file": 2, "non-commercial license": 1},
        )
        with self.assertRaises(SystemExit):
            labels.require_clips([], skipped, "hint")


if __name__ == "__main__":
    unittest.main()
