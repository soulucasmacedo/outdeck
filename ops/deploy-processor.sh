#!/usr/bin/env bash
set -euo pipefail
env_file=/root/outdeck-release-20261003/processor.env
printf 'DATA_ROOT=/data\nINTERNAL_API_TOKEN=%s\n' "$(cat /tmp/outdeck-processor-token-20261003.txt)" > "$env_file"
chmod 600 "$env_file"
docker stop pptx-processor >/dev/null
docker rename pptx-processor pptx-processor-baseline-20261003
if ! docker run -d --name pptx-processor --restart unless-stopped --network studio-internal-net -v pptx_storage:/data --env-file "$env_file" pptx-processor:outdeck-20261003 >/dev/null; then
  docker rename pptx-processor-baseline-20261003 pptx-processor
  docker start pptx-processor >/dev/null
  exit 1
fi
for _ in $(seq 1 20); do
  state=$(docker inspect pptx-processor --format '{{.State.Health.Status}}')
  if [ "$state" = healthy ]; then printf 'processor=healthy\n'; exit 0; fi
  sleep 2
done
docker stop pptx-processor >/dev/null || true
docker rename pptx-processor pptx-processor-failed-20261003
docker rename pptx-processor-baseline-20261003 pptx-processor
docker start pptx-processor >/dev/null
printf 'processor deployment failed; baseline restored\n' >&2
exit 1
