#!/usr/bin/env bash
set -Eeuo pipefail

release=/root/outdeck-release-20261004/artdirection-v3
context="$release/processor-source"
image=pptx-processor:artdirection-v3-20261004
container=pptx-processor
backup=pptx-processor-before-artdirection-v3-20261004
failed=pptx-processor-failed-artdirection-v3-20261004
env_file=/root/outdeck-release-20261003/processor.env

test -s "$context/Dockerfile"
test -s "$context/package-lock.json"
test -s "$context/assets/fonts/Anton-Regular.ttf"
test -s "$context/assets/fonts/DMSerifDisplay-Regular.ttf"
test -s "$context/assets/fonts/Manrope-Variable.ttf"
test -s "$env_file"
for name in "$backup" "$failed"; do
  if docker container inspect "$name" >/dev/null 2>&1; then
    printf 'Refusing processor deployment: container %s already exists\n' "$name" >&2
    exit 1
  fi
done

active_count=$(docker exec postgres psql -U admin -d n8n_db -Atc "SELECT count(*) FROM execution_entity WHERE status IN ('new','running','waiting')")
if [ "$active_count" != "0" ]; then
  printf 'Refusing processor restart: %s n8n executions are active\n' "$active_count" >&2
  exit 1
fi

docker build --pull=false -t "$image" "$context"

restore_previous_processor() {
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
  --network studio-internal-net -v pptx_storage:/data \
  --env-file "$env_file" "$image" >/dev/null; then
  restore_previous_processor
  exit 1
fi

healthy=false
for _ in $(seq 1 60); do
  if [ "$(docker inspect "$container" --format '{{.State.Health.Status}}')" = healthy ]; then
    healthy=true
    break
  fi
  sleep 2
done
font_display=$(docker exec "$container" fc-match --format '%{family}' Anton 2>/dev/null || true)
font_body=$(docker exec "$container" fc-match --format '%{family}' Manrope 2>/dev/null || true)
if [ "$healthy" != true ] || \
   [[ "$font_display" != *Anton* ]] || [[ "$font_body" != *Manrope* ]] || \
   ! docker exec "$container" rsvg-convert --version >/dev/null 2>&1 || \
   ! docker exec "$container" pdftoppm -v >/dev/null 2>&1; then
  restore_previous_processor
  printf 'Art-direction processor failed health, font or renderer checks; previous processor restored\n' >&2
  exit 1
fi

printf 'processor=healthy image=%s display_font=Anton body_font=Manrope svg=ready pdf=ready rollback=%s\n' "$image" "$backup"
