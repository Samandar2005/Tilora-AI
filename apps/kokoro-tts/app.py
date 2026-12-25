import io
import os
import time
from contextlib import asynccontextmanager
from typing import Literal

from fastapi import FastAPI, HTTPException, Response
from pydantic import BaseModel, Field

MODEL_PATH = os.getenv("KOKORO_MODEL_PATH", "/models/kokoro-v1.0.onnx")
VOICES_PATH = os.getenv("KOKORO_VOICES_PATH", "/models/voices-v1.0.bin")

kokoro_engine = None

# Kokoro's speakers and their counterparts when its weights are not there
EDGE_VOICES: dict[str, str] = {
    "uz": "uz-UZ-MadinaNeural",
    "uz_latn": "uz-UZ-MadinaNeural",
    "uz_cyrl": "uz-UZ-MadinaNeural",
    "uz_madina": "uz-UZ-MadinaNeural",
    "ru": "ru-RU-SvetlanaNeural",
    "ru_svetlana": "ru-RU-SvetlanaNeural",
    "en-gb": "en-GB-SoniaNeural",
    "bf_emma": "en-GB-SoniaNeural",
    "bf_isabella": "en-GB-LibbyNeural",
    "bm_george": "en-GB-RyanNeural",
    "bm_lewis": "en-GB-ThomasNeural",
    "en-us": "en-US-AriaNeural",
    "af_heart": "en-US-AriaNeural",
    "af_bella": "en-US-JennyNeural",
    "am_michael": "en-US-GuyNeural",
    "am_fenrir": "en-US-ChristopherNeural",
}


@asynccontextmanager
async def lifespan(_app: FastAPI):
    """Preload Kokoro-82M ONNX weights if present; otherwise serve warm Neural voices via edge-tts."""
    global kokoro_engine
    if os.path.exists(MODEL_PATH) and os.path.exists(VOICES_PATH):
        from kokoro_onnx import Kokoro  # type: ignore

        kokoro_engine = Kokoro(MODEL_PATH, VOICES_PATH)
    yield
    kokoro_engine = None


app = FastAPI(title="Tilora Neural TTS (Kokoro-82M + Edge Female Neural)", lifespan=lifespan)


class SpeechRequest(BaseModel):
    model: str = "kokoro"
    input: str = Field(..., min_length=1, max_length=1000)
    voice: str = "af_heart"  # US: af_heart | UK: bf_emma | UZ: uz_madina | RU: ru_svetlana
    lang: str = ""
    speed: float = Field(default=1.0, ge=0.6, le=1.6)
    response_format: Literal["wav", "mp3"] = "wav"


@app.get("/health")
def health():
    return {
        "status": "ok",
        "model": "kokoro-82m-onnx" if kokoro_engine is not None else "edge-neural-female",
        "ready": True,
        "onnxLoaded": kokoro_engine is not None,
    }


async def _synthesize_edge_neural(text: str, voice_id: str, speed: float) -> tuple[bytes, str]:
    import edge_tts

    edge_voice = EDGE_VOICES.get(voice_id.lower(), "en-US-AriaNeural")
    rate_pct = int(round((speed - 1.0) * 100))
    rate_str = f"{rate_pct:+d}%"
    comm = edge_tts.Communicate(text, edge_voice, rate=rate_str)
    audio = bytearray()
    async for chunk in comm.stream():
        if chunk["type"] == "audio":
            audio.extend(chunk["data"])
    if not audio:
        raise HTTPException(status_code=502, detail="Empty audio stream from Neural TTS")
    return bytes(audio), "audio/mpeg"


@app.post("/v1/audio/speech")
async def synthesize_speech(req: SpeechRequest):
    started = time.perf_counter()
    clean_text = req.input.strip()
    is_english = not req.lang.lower().startswith(("uz", "ru")) and not req.voice.lower().startswith(
        ("uz", "ru")
    )

    if kokoro_engine is not None and is_english:
        import soundfile as sf  # type: ignore

        lang = "en-gb" if (req.lang.lower() == "en-gb" or req.voice.startswith(("bf_", "bm_"))) else "en-us"
        samples, sample_rate = kokoro_engine.create(
            clean_text,
            voice=req.voice,
            speed=req.speed,
            lang=lang,
        )
        buf = io.BytesIO()
        sf.write(buf, samples, sample_rate, format="WAV", subtype="PCM_16")
        latency_ms = int((time.perf_counter() - started) * 1000)
        return Response(
            content=buf.getvalue(),
            media_type="audio/wav",
            headers={"X-TTS-Latency-Ms": str(latency_ms), "X-TTS-Engine": "kokoro-82m"},
        )

    voice = req.voice.strip().lower()
    voice_key = voice if voice in EDGE_VOICES else req.lang.strip()
    audio_bytes, mime = await _synthesize_edge_neural(clean_text, voice_key, req.speed)
    latency_ms = int((time.perf_counter() - started) * 1000)
    return Response(
        content=audio_bytes,
        media_type=mime,
        headers={"X-TTS-Latency-Ms": str(latency_ms), "X-TTS-Engine": "edge-neural-female"},
    )
