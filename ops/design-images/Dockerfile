FROM node:22-bookworm-slim AS weights
WORKDIR /setup
COPY ops/design-images/models.json ops/design-images/download-model.cjs ./
RUN node download-model.cjs /models

FROM python:3.13-slim-bookworm
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 DESIGN_IMAGE_BIND=0.0.0.0 DESIGN_IMAGE_MODEL_ROOT=/models DESIGN_IMAGE_THREADS=2
RUN apt-get update && apt-get install -y --no-install-recommends libgomp1 && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY ops/design-images/requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt && useradd --system --uid 1001 imageworker
COPY --from=weights /models /models
COPY ops/design-images/worker.py ops/design-images/models.json ops/design-images/THIRD_PARTY.md ./
USER imageworker
EXPOSE 8091
CMD ["python", "worker.py", "--serve"]
