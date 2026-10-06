#!/usr/bin/env bash
set -euo pipefail

image=outdeck-api:editorial-v2-20261003-v4
backup=pptx-api-before-artdirection-v2-20261003
failed=pptx-api-failed-artdirection-v2-20261003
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
  status=$?
  trap - ERR
  set +e
  if docker container inspect pptx-api >/dev/null 2>&1; then
    docker stop pptx-api >/dev/null 2>&1 || true
    docker rename pptx-api "$failed" >/dev/null 2>&1 || true
  fi
  if docker container inspect "$backup" >/dev/null 2>&1; then
    docker rename "$backup" pptx-api
    docker start pptx-api >/dev/null
  fi
  exit "$status"
}
trap restore_previous_api ERR

docker stop pptx-api >/dev/null
docker rename pptx-api "$backup"
docker run -d --name pptx-api --restart unless-stopped \
  -p 127.0.0.1:8084:8084 -p 172.17.0.1:8084:8084 \
  --env-file "$env_file" -v pptx_storage:/app/storage "$image" >/dev/null

healthy=false
for _ in $(seq 1 60); do
  if [ "$(docker inspect pptx-api --format '{{.State.Health.Status}}')" = healthy ]; then
    healthy=true
    break
  fi
  sleep 2
done

if [ "$healthy" != true ]; then
  printf 'New API failed health validation\n' >&2
  false
fi

trap - ERR
printf 'api=healthy image=%s rollback=%s\n' "$image" "$backup"
