#!/usr/bin/env bash
set -Eeuo pipefail
release=/root/outdeck-release-20261004/dashboard-v4
container=pptx-api
previous=pptx-api-dashboard-v4-build-2-backup
failed=pptx-api-dashboard-v4-build-2-failed
image=outdeck-api:dashboard-v4-20261004
for name in "$previous" "$failed"; do
  if docker inspect "$name" >/dev/null 2>&1; then printf 'Container name already exists: %s\n' "$name"; exit 1; fi
done
test ! -e "$release/web-before-build-2"
cp -a /var/www/outdeck "$release/web-before-build-2"
test ! -e "$release/web-stage-build-1"
mv "$release/web-stage" "$release/web-stage-build-1"
mkdir "$release/web-stage"
tar -xf "$release/web-stage.tar" -C "$release/web-stage"
tar -xf "$release/api-source.tar" -C "$release/api-source"
storage=/var/lib/docker/volumes/pptx_storage/_data
test -d "$storage/generated"
test ! -L "$storage/.deleted"
mkdir -p "$storage/.deleted"
chown 1001:1001 "$storage/.deleted"
chmod 700 "$storage/.deleted"
docker build --pull=false -t "$image" "$release/api-source"
restore(){
  docker stop "$container" >/dev/null 2>&1 || true
  docker rename "$container" "$failed" >/dev/null 2>&1 || true
  docker rename "$previous" "$container"
  docker start "$container" >/dev/null
  cp -a "$release/web-before-build-2"/. /var/www/outdeck/
}
docker stop "$container" >/dev/null
docker rename "$container" "$previous"
trap 'restore; printf "Previous Reference v4 build restored\n" >&2' ERR
docker run -d --name "$container" --restart unless-stopped \
  -p 127.0.0.1:8084:8084 -p 172.17.0.1:8084:8084 \
  --env-file /root/outdeck-release-20261003/api.env -v pptx_storage:/app/storage "$image" >/dev/null
healthy=false
for _ in $(seq 1 30); do
  if curl --silent --fail --output /dev/null http://127.0.0.1:8084/health; then healthy=true;break;fi
  sleep 1
done
test "$healthy" = true
docker cp "$release/inspect-live.cjs" "$container:/tmp/inspect-live.cjs"
docker exec "$container" node /tmp/inspect-live.cjs
cp -a "$release/web-stage"/. /var/www/outdeck/
chmod -R a+rX /var/www/outdeck
expected_js=$(basename "$release/web-stage"/assets/index-*.js)
live_index=$(curl --silent --fail https://outdeck.figueira.cloud/)
[[ "$live_index" == *"$expected_js"* ]]
trap - ERR
printf 'api=healthy webhook=reference-v4 web=%s\n' "$expected_js"
