# MyPadelCoach media service (FFmpeg + CPU computer vision). Deploy anywhere that runs a container
# with a persistent or ephemeral work directory: Cloudflare Containers, Fly.io, Cloud Run, a VM.
FROM python:3.12-slim

RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY scripts ./scripts
# Detector weights (YOLOX-s, Apache-2.0) are fetched at build time and checksum-verified, not committed.
ENV YOLOX_S_SHA256=c5c2d13e59ae883e6af3b45daea64af4833a4951c92d116ec270d9ddbe998063
RUN python scripts/fetch_models.py
COPY padelcv ./padelcv
COPY assets ./assets
COPY server.py run_local.py ./

RUN useradd --create-home --uid 10001 app && mkdir -p /work && chown app /work
USER app
ENV WORK_DIR=/work MAX_CONCURRENT_JOBS=1 PYTHONUNBUFFERED=1
EXPOSE 8080
# SERVICE_SECRET must be provided at runtime (same value as the Worker secret).
CMD ["python", "-m", "uvicorn", "server:app", "--host", "0.0.0.0", "--port", "8080", "--no-access-log"]
