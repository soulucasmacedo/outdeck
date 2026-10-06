#!/usr/bin/env bash
set -Eeuo pipefail
release=/root/outdeck-release-20261004/dashboard-v4
env_file=/root/outdeck-release-20261003/api.env
image=outdeck-api:dashboard-v4-20261004
container=pptx-api
backup=pptx-api-before-dashboard-v4-20261004
failed=pptx-api-failed-dashboard-v4-20261004
webroot=/var/www/outdeck
test -s "$release/api-source.tar"
test -s "$release/web-stage/index.html"
test -s "$env_file"
for name in "$backup" "$failed"; do
  if docker inspect "$name" >/dev/null 2>&1; then printf 'Backup name already exists: %s\n' "$name"; exit 1; fi
done
test ! -e "$release/web-before"
test ! -e "$release/api.env.before"
umask 077
mkdir -p "$release/api-source"
tar -xf "$release/api-source.tar" -C "$release/api-source"
cp -a "$env_file" "$release/api.env.before"
cp -a "$webroot" "$release/web-before"
# Schema/contents backup, private on the VPS.
docker exec postgres pg_dump -U admin -d pptx_studio -Fc > "$release/pptx_studio.before.dump"
docker inspect "$container" > "$release/api-container.before.json"
docker build --pull=false -t "$image" "$release/api-source"
sed -i 's|^N8N_WEBHOOK_URL=.*|N8N_WEBHOOK_URL=https://n8n.figueira.cloud/webhook/pptx-generate-reference-v4|' "$env_file"
grep -q '^N8N_WEBHOOK_URL=https://n8n.figueira.cloud/webhook/pptx-generate-reference-v4$' "$env_file"
restore(){
  cp -a "$release/api.env.before" "$env_file"
  if docker inspect "$container" >/dev/null 2>&1; then docker stop "$container" >/dev/null 2>&1 || true; docker rename "$container" "$failed" >/dev/null 2>&1 || true; fi
  docker rename "$backup" "$container" >/dev/null 2>&1 || true
  docker start "$container" >/dev/null
  cp -a "$release/web-before"/. "$webroot"/
}
docker stop "$container" >/dev/null
docker rename "$container" "$backup"
trap 'restore; printf "Deployment failed; previous API, environment and frontend restored\n" >&2' ERR
docker run -d --name "$container" --restart unless-stopped \
  -p 127.0.0.1:8084:8084 -p 172.17.0.1:8084:8084 \
  --env-file "$env_file" -v pptx_storage:/app/storage "$image" >/dev/null
healthy=false
for _ in $(seq 1 30); do
  if curl --silent --fail --output /dev/null http://127.0.0.1:8084/health; then healthy=true; break; fi
  sleep 1
done
test "$healthy" = true
docker cp "$release/inspect-live.cjs" "$container:/tmp/inspect-live.cjs"
docker exec "$container" node /tmp/inspect-live.cjs
cp -a "$release/web-stage"/. "$webroot"/
chmod -R a+rX "$webroot"
expected_js=$(basename "$release/web-stage"/assets/index-*.js)
live_index=$(curl --silent --show-error --fail https://outdeck.figueira.cloud/)
[[ "$live_index" == *"$expected_js"* ]]
trap - ERR
printf 'api=healthy image=%s webhook=reference-v4 web=%s backup=%s\n' "$image" "$expected_js" "$backup"
