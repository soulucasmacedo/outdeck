#!/usr/bin/env bash
set -Eeuo pipefail
container=outdeck-reference-v4-test-api
if docker inspect "$container" >/dev/null 2>&1; then printf 'Test API container already exists; refusing overlap\n'; exit 1; fi
docker run -d --name "$container" --memory=320m --cpus=0.5 --env-file /root/outdeck-release-20261003/api.env \
  -e N8N_WEBHOOK_URL=https://n8n.figueira.cloud/webhook/pptx-generate-reference-v4 \
  -v pptx_storage:/app/storage outdeck-api:artdirection-v3-20261004 >/dev/null
cleanup(){ docker cp "$container:/tmp/reference-v4-last-job.json" /tmp/reference-v4-last-job.json >/dev/null 2>&1 || true;
  docker cp "$container:/tmp/reference-v4-test-result.json" /tmp/reference-v4-test-result.json >/dev/null 2>&1 || true;
  docker rm -f "$container" >/dev/null; }
trap cleanup EXIT
docker cp /root/outdeck-release-20261004/reference-v4/test-run.js "$container:/tmp/reference-v4-test-run.js" >/dev/null
for _ in $(seq 1 25); do
  docker exec "$container" node -e "fetch('http://127.0.0.1:8084/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))" >/dev/null 2>&1 && break
  sleep 1
done
docker exec "$container" node /tmp/reference-v4-test-run.js
