#!/usr/bin/env bash
set -euo pipefail
docker stop pptx-api >/dev/null
docker rename pptx-api pptx-api-baseline-20261003
if ! docker run -d --name pptx-api --restart unless-stopped \
  -p 127.0.0.1:8084:8084 -p 172.17.0.1:8084:8084 \
  --env-file /root/outdeck-release-20261003/api.env \
  -v pptx_storage:/app/storage outdeck-api:candidate-20261003 >/dev/null; then
  docker rename pptx-api-baseline-20261003 pptx-api
  docker start pptx-api >/dev/null
  exit 1
fi
for _ in $(seq 1 20); do
  state=$(docker inspect pptx-api --format '{{.State.Health.Status}}')
  if [ "$state" = healthy ]; then printf 'api=healthy\n'; exit 0; fi
  sleep 2
done
docker stop pptx-api >/dev/null || true
docker rename pptx-api pptx-api-failed-20261003
docker rename pptx-api-baseline-20261003 pptx-api
docker start pptx-api >/dev/null
printf 'api deployment failed; baseline restored\n' >&2
exit 1
