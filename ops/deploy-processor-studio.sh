#!/usr/bin/env bash
set -euo pipefail

image=pptx-processor:studio-20261003
container=pptx-processor
backup=pptx-processor-before-studio-20261003
failed=pptx-processor-failed-studio-20261003
env_file=/root/outdeck-release-20261003/processor.env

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
  --network studio-internal-net -v pptx_storage:/data \
  --env-file "$env_file" "$image" >/dev/null; then
  docker rename "$backup" "$container"
  docker start "$container" >/dev/null
  exit 1
fi

for _ in $(seq 1 25); do
  state=$(docker inspect "$container" --format '{{.State.Health.Status}}')
  if [ "$state" = healthy ]; then
    printf 'processor=healthy image=%s backup=%s\n' "$image" "$backup"
    exit 0
  fi
  sleep 2
done

docker stop "$container" >/dev/null || true
docker rename "$container" "$failed"
docker rename "$backup" "$container"
docker start "$container" >/dev/null
printf 'processor deployment failed; previous container restored\n' >&2
exit 1
