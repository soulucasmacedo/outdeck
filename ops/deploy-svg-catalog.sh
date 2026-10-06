#!/usr/bin/env bash
set -euo pipefail

workflow_id=2QaYJOqfyK2WY58Q
release=/root/outdeck-release-20261003/svg-catalog
api_image=outdeck-api:svg-catalog-20261003
processor_image=pptx-processor:svg-catalog-20261003
api_backup=pptx-api-before-svg-catalog-20261003
processor_backup=pptx-processor-before-svg-catalog-20261003
api_failed=pptx-api-failed-svg-catalog-20261003
processor_failed=pptx-processor-failed-svg-catalog-20261003
workflow_before="$release/workflow-before-svg-catalog.json"
workflow_updated="$release/workflow-svg-catalog.json"
container_ops=/tmp/outdeck-svg-catalog-ops
api_swapped=false
processor_swapped=false
workflow_swapped=false

for name in "$api_backup" "$processor_backup" "$api_failed" "$processor_failed"; do
  if docker container inspect "$name" >/dev/null 2>&1; then
    printf 'Refusing deployment: container %s already exists\n' "$name" >&2
    exit 1
  fi
done
test -s "$release/api-source.tar"
test -s "$release/processor-source.tar"
test -s "$release/patch-n8n-svg-catalog.mjs"
test -s "$release/presentation-spec-validator.js.txt"
test -s /root/outdeck-release-20261003/api.env
test -s /root/outdeck-release-20261003/processor.env

api_source=$(mktemp -d "$release/api-context.XXXXXX")
processor_source=$(mktemp -d "$release/processor-context.XXXXXX")
docker exec n8n mkdir -p "$container_ops"
tar -xf "$release/api-source.tar" -C "$api_source"
tar -xf "$release/processor-source.tar" -C "$processor_source"
docker build --pull -t "$api_image" "$api_source"
docker build --pull -t "$processor_image" "$processor_source"

docker exec n8n n8n export:workflow --id="$workflow_id" --output="$container_ops/workflow-before.json"
docker cp "n8n:$container_ops/workflow-before.json" "$workflow_before" >/dev/null
docker cp "$release/patch-n8n-svg-catalog.mjs" "n8n:$container_ops/patch-n8n-svg-catalog.mjs" >/dev/null
docker cp "$release/presentation-spec-validator.js.txt" "n8n:$container_ops/presentation-spec-validator.js.txt" >/dev/null
docker exec n8n node "$container_ops/patch-n8n-svg-catalog.mjs" \
  "$container_ops/workflow-before.json" "$container_ops/workflow-updated.json"
docker cp "n8n:$container_ops/workflow-updated.json" "$workflow_updated" >/dev/null
docker cp "$workflow_updated" "n8n:$container_ops/workflow-updated.json" >/dev/null

restore_processor() {
  if docker container inspect pptx-processor >/dev/null 2>&1; then
    docker stop pptx-processor >/dev/null 2>&1 || true
    docker rename pptx-processor "$processor_failed" >/dev/null 2>&1 || true
  fi
  if docker container inspect "$processor_backup" >/dev/null 2>&1; then
    docker rename "$processor_backup" pptx-processor
    docker start pptx-processor >/dev/null
  fi
}

restore_api() {
  if docker container inspect pptx-api >/dev/null 2>&1; then
    docker stop pptx-api >/dev/null 2>&1 || true
    docker rename pptx-api "$api_failed" >/dev/null 2>&1 || true
  fi
  if docker container inspect "$api_backup" >/dev/null 2>&1; then
    docker rename "$api_backup" pptx-api
    docker start pptx-api >/dev/null
  fi
}

restore_workflow() {
  docker cp "$workflow_before" "n8n:$container_ops/workflow-restore.json" >/dev/null
  docker exec n8n n8n import:workflow --input="$container_ops/workflow-restore.json" >/dev/null
  docker exec n8n n8n publish:workflow --id="$workflow_id" >/dev/null
  docker restart n8n >/dev/null
}

rollback_on_unexpected_error() {
  status=$?
  trap - ERR
  set +e
  if [ "$workflow_swapped" = true ]; then restore_workflow; fi
  if [ "$processor_swapped" = true ]; then restore_processor; fi
  if [ "$api_swapped" = true ]; then restore_api; fi
  exit "$status"
}
trap rollback_on_unexpected_error ERR

docker stop pptx-api >/dev/null
docker rename pptx-api "$api_backup"
if ! docker run -d --name pptx-api --restart unless-stopped \
  -p 127.0.0.1:8084:8084 -p 172.17.0.1:8084:8084 \
  --env-file /root/outdeck-release-20261003/api.env \
  -v pptx_storage:/app/storage "$api_image" >/dev/null; then
  restore_api
  exit 1
fi
api_swapped=true
api_healthy=false
for _ in $(seq 1 30); do
  if [ "$(docker inspect pptx-api --format '{{.State.Health.Status}}')" = healthy ]; then api_healthy=true; break; fi
  sleep 2
done
if [ "$api_healthy" != true ]; then restore_api; api_swapped=false; exit 1; fi

docker stop pptx-processor >/dev/null
docker rename pptx-processor "$processor_backup"
if ! docker run -d --name pptx-processor --restart unless-stopped \
  --network studio-internal-net -v pptx_storage:/data \
  --env-file /root/outdeck-release-20261003/processor.env "$processor_image" >/dev/null; then
  restore_processor
  processor_swapped=false
  restore_api
  api_swapped=false
  exit 1
fi
processor_swapped=true
processor_healthy=false
for _ in $(seq 1 30); do
  if [ "$(docker inspect pptx-processor --format '{{.State.Health.Status}}')" = healthy ]; then processor_healthy=true; break; fi
  sleep 2
done
if [ "$processor_healthy" != true ]; then restore_processor; processor_swapped=false; restore_api; api_swapped=false; exit 1; fi

if ! docker exec n8n n8n import:workflow --input="$container_ops/workflow-updated.json"; then
  restore_workflow
  restore_processor
  processor_swapped=false
  restore_api
  api_swapped=false
  exit 1
fi
workflow_swapped=true
if ! docker exec n8n n8n publish:workflow --id="$workflow_id"; then
  restore_workflow
  workflow_swapped=false
  restore_processor
  processor_swapped=false
  restore_api
  api_swapped=false
  exit 1
fi

if ! docker restart n8n >/dev/null; then
  restore_workflow
  workflow_swapped=false
  restore_processor
  processor_swapped=false
  restore_api
  api_swapped=false
  exit 1
fi
n8n_healthy=false
for _ in $(seq 1 45); do
  if curl --silent --show-error --fail --output /dev/null http://127.0.0.1:5678/healthz; then n8n_healthy=true; break; fi
  sleep 2
done
if [ "$n8n_healthy" != true ]; then
  restore_workflow
  workflow_swapped=false
  restore_processor
  processor_swapped=false
  restore_api
  api_swapped=false
  printf 'n8n failed health check; workflow and services restored\n' >&2
  exit 1
fi

trap - ERR

printf 'api=healthy processor=healthy workflow=published id=%s backups=%s,%s\n' \
  "$workflow_id" "$api_backup" "$processor_backup"
