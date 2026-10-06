#!/usr/bin/env bash
set -euo pipefail

image=pptx-processor:svg-catalog-20261003-v3
backup=pptx-processor-before-svg-fallback-20261003
failed=pptx-processor-failed-svg-fallback-20261003
env_file=/root/outdeck-release-20261003/processor.env

test -s "$env_file"
docker image inspect "$image" >/dev/null
for name in "$backup" "$failed"; do
  if docker container inspect "$name" >/dev/null 2>&1; then
    printf 'Refusing processor swap: container %s already exists\n' "$name" >&2
    exit 1
  fi
done

restore_previous_processor() {
  if docker container inspect pptx-processor >/dev/null 2>&1; then
    docker stop pptx-processor >/dev/null 2>&1 || true
    docker rename pptx-processor "$failed" >/dev/null 2>&1 || true
  fi
  if docker container inspect "$backup" >/dev/null 2>&1; then
    docker rename "$backup" pptx-processor
    docker start pptx-processor >/dev/null
  fi
}

docker stop pptx-processor >/dev/null
docker rename pptx-processor "$backup"
if ! docker run -d --name pptx-processor --restart unless-stopped \
  --network studio-internal-net -v pptx_storage:/data \
  --env-file "$env_file" "$image" >/dev/null; then
  restore_previous_processor
  exit 1
fi

healthy=false
for _ in $(seq 1 50); do
  if [ "$(docker inspect pptx-processor --format '{{.State.Health.Status}}')" = healthy ]; then
    healthy=true
    break
  fi
  sleep 2
done

if [ "$healthy" != true ] || \
   ! docker exec pptx-processor rsvg-convert --version >/dev/null 2>&1 || \
   ! docker exec pptx-processor node -e "fetch('http://127.0.0.1:5000/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"; then
  restore_previous_processor
  printf 'New processor failed health validation; previous processor restored\n' >&2
  exit 1
fi

printf 'processor=healthy image=%s rollback=%s\n' "$image" "$backup"
