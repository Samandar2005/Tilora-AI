FROM python:3.11-slim

WORKDIR /app

# `no`: only the free neural voices, a small image for a small server
ARG KOKORO_WEIGHTS=yes

RUN apt-get update && apt-get install -y --no-install-recommends curl \
    && rm -rf /var/lib/apt/lists/*

COPY requirements.txt requirements-kokoro.txt ./
RUN pip install --no-cache-dir -r requirements.txt

# libsndfile1 is required by soundfile on Debian ARM64/x86_64.
# Pre-fetch Kokoro-82M ONNX v1.0 weights (~320MB) at image build for instant cold start
RUN if [ "$KOKORO_WEIGHTS" = "yes" ]; then \
    apt-get update && apt-get install -y --no-install-recommends libsndfile1 && rm -rf /var/lib/apt/lists/* && \
    pip install --no-cache-dir -r requirements-kokoro.txt && \
    mkdir -p /models && \
    curl -fL "https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/kokoro-v1.0.onnx" -o /models/kokoro-v1.0.onnx && \
    curl -fL "https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/voices-v1.0.bin" -o /models/voices-v1.0.bin; \
    fi

COPY app.py .

EXPOSE 8880
CMD ["uvicorn", "app:app", "--host", "0.0.0.0", "--port", "8880", "--workers", "1"]
