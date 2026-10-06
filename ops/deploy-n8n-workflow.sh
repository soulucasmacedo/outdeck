#!/usr/bin/env bash
set -euo pipefail

workflow_id=2QaYJOqfyK2WY58Q
release=/root/outdeck-release-20261003/studio-builds
backup="$release/workflow-before-studio.json"
updated="$release/workflow-studio-patched.json"
container_updated=/tmp/outdeck-workflow-studio.json
container_backup=/tmp/outdeck-workflow-before-studio.json

test -s "$backup"
test -s "$updated"
docker cp "$backup" "n8n:$container_backup" >/dev/null
docker cp "$updated" "n8n:$container_updated" >/dev/null

restore_previous() {
  docker exec n8n n8n import:workflow --input="$container_backup" >/dev/null
  docker exec n8n n8n publish:workflow --id="$workflow_id" >/dev/null
  docker restart n8n >/dev/null
}

if ! docker exec n8n n8n import:workflow --input="$container_updated"; then
  restore_previous
  printf 'workflow import failed; previous version restored\n' >&2
  exit 1
fi
if ! docker exec n8n n8n publish:workflow --id="$workflow_id"; then
  restore_previous
  printf 'workflow publish failed; previous version restored\n' >&2
  exit 1
fi

docker restart n8n >/dev/null
for _ in $(seq 1 45); do
  if curl --silent --show-error --fail --output /dev/null http://127.0.0.1:5678/healthz; then
    printf 'workflow=published n8n=healthy id=%s\n' "$workflow_id"
    exit 0
  fi
  sleep 2
done

restore_previous
printf 'n8n failed health check; previous workflow restored\n' >&2
exit 1
