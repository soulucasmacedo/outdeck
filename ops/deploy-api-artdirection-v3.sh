#!/usr/bin/env bash
set -Eeuo pipefail

release=/root/outdeck-release-20261004/artdirection-v3
context="$release/api-source"
image=outdeck-api:artdirection-v3-20261004
container=pptx-api
backup=pptx-api-before-artdirection-v3-20261004
failed=pptx-api-failed-artdirection-v3-20261004
env_file=/root/outdeck-release-20261003/api.env

test -s "$context/Dockerfile"
test -s "$context/package-lock.json"
test -s "$context/src/routes/console.js"
test -s "$env_file"
for name in "$backup" "$failed"; do
  if docker container inspect "$name" >/dev/null 2>&1; then
    printf 'Refusing API deployment: container %s already exists\n' "$name" >&2
    exit 1
  fi
done

docker build --pull=false -t "$image" "$context"

restore_previous_api() {
  if docker container inspect "$container" >/dev/null 2>&1; then
    docker stop "$container" >/dev/null 2>&1 || true
    docker rename "$container" "$failed" >/dev/null 2>&1 || true
  fi
  if docker container inspect "$backup" >/dev/null 2>&1; then
    docker rename "$backup" "$container"
    docker start "$container" >/dev/null
  fi
}

docker stop "$container" >/dev/null
docker rename "$container" "$backup"
if ! docker run -d --name "$container" --restart unless-stopped \
  -p 127.0.0.1:8084:8084 -p 172.17.0.1:8084:8084 \
  --env-file "$env_file" -v pptx_storage:/app/storage "$image" >/dev/null; then
  restore_previous_api
  exit 1
fi

healthy=false
for _ in $(seq 1 30); do
  if [ "$(docker inspect "$container" --format '{{.State.Health.Status}}')" = healthy ]; then
    healthy=true
    break
  fi
  sleep 2
done
if [ "$healthy" != true ] || ! curl --silent --show-error --fail --output /dev/null http://127.0.0.1:8084/health; then
  restore_previous_api
  printf 'Art-direction API failed its health check; previous API restored\n' >&2
  exit 1
fi

printf 'api=healthy image=%s backup=%s delete_job_route=ready\n' "$image" "$backup"
