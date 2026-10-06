#!/usr/bin/env bash
set -euo pipefail

image=outdeck-api:studio-20261003
container=pptx-api
backup=pptx-api-before-studio-20261003
failed=pptx-api-failed-studio-20261003
env_file=/root/outdeck-release-20261003/api.env

for name in "$backup" "$failed"; do
  if docker container inspect "$name" >/dev/null 2>&1; then
    printf 'Refusing deployment: container %s already exists\n' "$name" >&2
    exit 1
  fi
done
docker image inspect "$image" >/dev/null
test -s "$env_file"

docker stop "$container" >/dev/null
docker rename "$container" "$backup"
if ! docker run -d --name "$container" --restart unless-stopped \
  -p 127.0.0.1:8084:8084 -p 172.17.0.1:8084:8084 \
  --env-file "$env_file" -v pptx_storage:/app/storage "$image" >/dev/null; then
  docker rename "$backup" "$container"
  docker start "$container" >/dev/null
  exit 1
fi

for _ in $(seq 1 25); do
  state=$(docker inspect "$container" --format '{{.State.Health.Status}}')
  if [ "$state" = healthy ]; then
    printf 'api=healthy image=%s backup=%s\n' "$image" "$backup"
    exit 0
  fi
  sleep 2
done

docker stop "$container" >/dev/null || true
docker rename "$container" "$failed"
docker rename "$backup" "$container"
docker start "$container" >/dev/null
printf 'api deployment failed; previous container restored\n' >&2
exit 1
