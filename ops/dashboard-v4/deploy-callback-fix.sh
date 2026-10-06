#!/usr/bin/env bash
set -Eeuo pipefail
release=/root/outdeck-release-20261004/dashboard-v4/callback-fix
image=outdeck-api:reference-v4-callback-fix-20261004
backup=pptx-api-before-callback-fix-20261004
failed=pptx-api-failed-callback-fix-20261004
test -s "$release/api-source.tar"
for name in "$backup" "$failed"; do
  if docker inspect "$name" >/dev/null 2>&1; then printf 'Container name already exists: %s\n' "$name"; exit 1; fi
done
umask 077
mkdir -p "$release/api-source"
tar -xf "$release/api-source.tar" -C "$release/api-source"
docker exec postgres pg_dump -U admin -d pptx_studio -Fc > "$release/database.before.dump"
docker build --pull=false -t "$image" "$release/api-source"
restore(){
  docker stop pptx-api >/dev/null 2>&1 || true
  docker rename pptx-api "$failed" >/dev/null 2>&1 || true
  docker rename "$backup" pptx-api
  docker start pptx-api >/dev/null
}
docker stop pptx-api >/dev/null
docker rename pptx-api "$backup"
trap 'restore; printf "Previous API restored\n" >&2' ERR
docker run -d --name pptx-api --restart unless-stopped \
  -p 127.0.0.1:8084:8084 -p 172.17.0.1:8084:8084 \
  --env-file /root/outdeck-release-20261003/api.env -v pptx_storage:/app/storage "$image" >/dev/null
healthy=false
for _ in $(seq 1 30); do
  if curl --silent --fail --output /dev/null http://127.0.0.1:8084/health; then healthy=true;break;fi
  sleep 1
done
test "$healthy" = true
trap - ERR
printf 'api=healthy image=%s callback_status_type=job_status_enum\n' "$image"
