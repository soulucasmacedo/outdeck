#!/usr/bin/env bash
set -Eeuo pipefail

release=/root/outdeck-release-20261004/refinements-v1
context="$release/processor-source"
image=pptx-processor:refinements-20261004
backup=pptx-processor-before-refinements-20261004
failed=pptx-processor-failed-refinements-20261004
env_file=/root/outdeck-release-20261003/processor.env

test -s "$context/Dockerfile"
test -s "$context/package-lock.json"
test -s "$context/assets/fonts/DMSerifDisplay-Regular.ttf"
test -s "$context/assets/fonts/Manrope-Variable.ttf"
test -s "$context/assets/fonts/Anton-Regular.ttf"
test -s "$env_file"
for name in "$backup" "$failed"; do
  if docker container inspect "$name" >/dev/null 2>&1; then
    printf 'Refusing processor swap: container %s already exists\n' "$name" >&2
    exit 1
  fi
done

active_count=$(docker exec postgres psql -U admin -d n8n_db -Atc "SELECT count(*) FROM execution_entity WHERE status IN ('new','running','waiting')")
if [ "$active_count" != "0" ]; then
  printf 'Refusing processor swap: %s n8n executions are active\n' "$active_count" >&2
  exit 1
fi

docker build --pull=false -t "$image" "$context"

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
for _ in $(seq 1 60); do
  if [ "$(docker inspect pptx-processor --format '{{.State.Health.Status}}')" = healthy ]; then
    healthy=true
    break
  fi
  sleep 2
done

font_display=$(docker exec pptx-processor fc-match --format '%{family}' 'Anton' 2>/dev/null || true)
font_body=$(docker exec pptx-processor fc-match --format '%{family}' 'Manrope' 2>/dev/null || true)
if [ "$healthy" != true ] || \
   ! docker exec pptx-processor rsvg-convert --version >/dev/null 2>&1 || \
   ! docker exec pptx-processor pdftoppm -v >/dev/null 2>&1 || \
   [[ "$font_display" != *'Anton'* ]] || \
   [[ "$font_body" != *'Manrope'* ]] || \
   ! docker exec pptx-processor node -e "fetch('http://127.0.0.1:5000/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"; then
  restore_previous_processor
  printf 'Refinement processor failed its health, PDF, SVG or font checks; previous processor restored\n' >&2
  exit 1
fi

printf 'processor=healthy image=%s google_fonts=2 svg_converter=ready pdf_converter=ready rollback=%s\n' "$image" "$backup"
