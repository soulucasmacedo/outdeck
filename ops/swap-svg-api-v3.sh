#!/usr/bin/env bash
set -euo pipefail

image=outdeck-api:svg-catalog-20261003-v3
backup=pptx-api-before-svg-audit-20261003
failed=pptx-api-failed-svg-audit-20261003
env_file=/root/outdeck-release-20261003/api.env

test -s "$env_file"
docker image inspect "$image" >/dev/null
for name in "$backup" "$failed"; do
  if docker container inspect "$name" >/dev/null 2>&1; then
    printf 'Refusing API swap: container %s already exists\n' "$name" >&2
    exit 1
  fi
done

restore_previous_api() {
  if docker container inspect pptx-api >/dev/null 2>&1; then
    docker stop pptx-api >/dev/null 2>&1 || true
    docker rename pptx-api "$failed" >/dev/null 2>&1 || true
  fi
  if docker container inspect "$backup" >/dev/null 2>&1; then
    docker rename "$backup" pptx-api
    docker start pptx-api >/dev/null
  fi
}

docker stop pptx-api >/dev/null
docker rename pptx-api "$backup"
if ! docker run -d --name pptx-api --restart unless-stopped \
  -p 127.0.0.1:8084:8084 -p 172.17.0.1:8084:8084 \
  --env-file "$env_file" -v pptx_storage:/app/storage "$image" >/dev/null; then
  restore_previous_api
  exit 1
fi

healthy=false
for _ in $(seq 1 60); do
  if [ "$(docker inspect pptx-api --format '{{.State.Health.Status}}')" = healthy ]; then
    healthy=true
    break
  fi
  sleep 2
done

if [ "$healthy" != true ]; then
  restore_previous_api
  printf 'New API failed health validation; previous API restored\n' >&2
  exit 1
fi

printf 'api=healthy image=%s rollback=%s\n' "$image" "$backup"
