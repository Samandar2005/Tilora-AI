import io
import os
import time
from contextlib import asynccontextmanager
from typing import Literal

import soundfile as sf
from fastapi import FastAPI, HTTPException, Response
from kokoro_onnx import Kokoro
from pydantic import BaseModel, Field

MODEL_PATH = os.getenv("KOKORO_MODEL_PATH", "/models/kokoro-v1.0.onnx")
VOICES_PATH = os.getenv("KOKORO_VOICES_PATH", "/models/voices-v1.0.bin")

kokoro_engine: Kokoro | None = None


@asynccontextmanager
async def lifespan(_app: FastAPI):
    """Preload Kokoro-82M ONNX weights into RAM once at container startup (<300ms TTS)."""
    global kokoro_engine
    if os.path.exists(MODEL_PATH) and os.path.exists(VOICES_PATH):
        kokoro_engine = Kokoro(MODEL_PATH, VOICES_PATH)
    yield
    kokoro_engine = None


app = FastAPI(title="Tilora Kokoro-82M TTS ($0 Self-Hosted)", lifespan=lifespan)


class SpeechRequest(BaseModel):
    model: str = "kokoro"
    input: str = Field(..., min_length=1, max_length=1000)
    voice: str = "af_heart"  # US: af_heart / am_adam | UK: bf_emma / bm_george
    speed: float = Field(default=1.0, ge=0.6, le=1.6)
    response_format: Literal["wav"] = "wav"


@app.get("/health")
def health():
    return {
        "status": "ok" if kokoro_engine is not None else "weights_missing",
        "model": "kokoro-82m-onnx",
        "ready": kokoro_engine is not None,
    }


@app.post("/v1/audio/speech")
def synthesize_speech(req: SpeechRequest):
    if kokoro_engine is None:
        raise HTTPException(status_code=503, detail="Kokoro-82M weights not loaded")

    started = time.perf_counter()
    lang = "en-gb" if req.voice.startswith(("bf_", "bm_")) else "en-us"
    samples, sample_rate = kokoro_engine.create(
        req.input.strip(),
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
        headers={"X-TTS-Latency-Ms": str(latency_ms)},
    )
