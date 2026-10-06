#!/usr/bin/env bash
set -Eeuo pipefail

api_image=outdeck-api:svg-catalog-20261003-v2
processor_image=pptx-processor:svg-catalog-20261003-v2
api_backup=pptx-api-before-svg-catalog-v2-20261003
processor_backup=pptx-processor-before-svg-catalog-v2-20261003
api_failed=pptx-api-failed-svg-catalog-v2-20261003
processor_failed=pptx-processor-failed-svg-catalog-v2-20261003
api_swapped=false
processor_swapped=false

for name in "$api_backup" "$processor_backup" "$api_failed" "$processor_failed"; do
  if docker container inspect "$name" >/dev/null 2>&1; then
    printf 'Refusing swap: container %s already exists\n' "$name" >&2
    exit 1
  fi
done
docker image inspect "$api_image" >/dev/null
docker image inspect "$processor_image" >/dev/null
test -s /root/outdeck-release-20261003/api.env
test -s /root/outdeck-release-20261003/processor.env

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

rollback_on_error() {
  status=$?
  trap - ERR
  set +e
  if [ "$processor_swapped" = true ]; then restore_processor; fi
  if [ "$api_swapped" = true ]; then restore_api; fi
  exit "$status"
}
trap rollback_on_error ERR

docker stop pptx-api >/dev/null
docker rename pptx-api "$api_backup"
docker run -d --name pptx-api --restart unless-stopped \
  -p 127.0.0.1:8084:8084 -p 172.17.0.1:8084:8084 \
  --env-file /root/outdeck-release-20261003/api.env \
  -v pptx_storage:/app/storage "$api_image" >/dev/null
api_swapped=true
api_healthy=false
for _ in $(seq 1 30); do
  if [ "$(docker inspect pptx-api --format '{{.State.Health.Status}}')" = healthy ]; then api_healthy=true; break; fi
  sleep 2
done
if [ "$api_healthy" != true ]; then printf 'New API failed health check\n' >&2; false; fi

docker stop pptx-processor >/dev/null
docker rename pptx-processor "$processor_backup"
docker run -d --name pptx-processor --restart unless-stopped \
  --network studio-internal-net -v pptx_storage:/data \
  --env-file /root/outdeck-release-20261003/processor.env "$processor_image" >/dev/null
processor_swapped=true
processor_healthy=false
for _ in $(seq 1 30); do
  if [ "$(docker inspect pptx-processor --format '{{.State.Health.Status}}')" = healthy ]; then processor_healthy=true; break; fi
  sleep 2
done
if [ "$processor_healthy" != true ]; then printf 'New processor failed health check\n' >&2; false; fi

curl --silent --show-error --fail http://127.0.0.1:5678/healthz >/dev/null
docker exec -i pptx-api node - <<'NODE'
const base = 'http://127.0.0.1:8084/internal/design/svg/search';
const headers = { 'x-internal-token': process.env.INTERNAL_API_TOKEN ?? '' };
for (const [query, expectedId, expectedPath] of [
  ['brain', 'phosphor:brain', 'assets/regular/brain.svg'],
  ['brainstorming', 'flowbite:group-brainstorming', 'assets/flowbite/3d/light/group-brainstorming.svg'],
]) {
  const url = new URL(base); url.searchParams.set('q', query); url.searchParams.set('variant', query === 'brain' ? 'regular' : 'duotone');
  const response = await fetch(url, { headers });
  const payload = await response.json();
  const result = payload.results?.find((item) => item.id === expectedId);
  if (!response.ok || !result || result.svg_path !== expectedPath) throw new Error(`Catalog verification failed for ${query}`);
}
console.log('svg_catalog=healthy regular_variant=valid flowbite_metadata=valid');
NODE

trap - ERR
printf 'api=healthy processor=healthy n8n=healthy backups=%s,%s\n' "$api_backup" "$processor_backup"
