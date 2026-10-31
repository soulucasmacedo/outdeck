#!/usr/bin/env bash
# Run only after explicit approval of this production release.
set -Eeuo pipefail
test "${1:-}" = --apply-production || { echo 'Explicit production approval is required.' >&2; exit 1; }
R=/root/outdeck-release-20261031/reliability-20261031
BASE=/root/outdeck-release-20261031
WEB=/var/www/outdeck
test -s "$R/code.tar"; test -s "$R/web.tar"; test -s "$R/source-revision.txt"
revision=$(cat "$R/source-revision.txt")
[[ "$revision" =~ ^[a-f0-9]{40}$ ]]
(cd "$R" && sha256sum -c artifacts.sha256)
mkdir -p "$R/stage"
tar xf "$R/code.tar" -C "$R/stage"
test "$(df -Pk / | awk 'NR==2 {print $4}')" -gt 3145728
! docker inspect pptx-api-before-reliability-20261031 >/dev/null 2>&1
! docker inspect outdeck-processor-before-reliability-20261031 >/dev/null 2>&1
mkdir -p "$R/web"
tar xf "$R/web.tar" -C "$R/web"
test -s "$R/web/engine/outdeck_engine.wasm"
test "$(find "$R/web/fonts" -name '*.ttf' | wc -l)" -eq 10
docker build -q --build-arg SOURCE_REVISION="$revision" -t outdeck-api:reliability-20261031 "$R/stage"
docker build -q --build-arg SOURCE_REVISION="$revision" -f "$R/stage/Dockerfile.processor" -t outdeck-processor:reliability-20261031 "$R/stage"
umask 077
docker exec postgres sh -c 'pg_dump -Fc -U "$POSTGRES_USER" -d pptx_studio' > "$R/before-publish.dump"
test -s "$R/before-publish.dump"
docker exec -i postgres pg_restore -l < "$R/before-publish.dump" >/dev/null
cp "$WEB/index.html" "$R/index.before-publish.html"
cp "$WEB/engine/outdeck_engine.wasm" "$R/engine.before-publish.wasm"
docker exec -i postgres sh -c 'psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d pptx_studio' < "$R/stage/migrations/002_reliability.sql"
api_swapped=0; processor_swapped=0; front_started=0
rollback() {
  trap - ERR
  if [ "$api_swapped" = 1 ]; then
    docker rm -f pptx-api >/dev/null 2>&1 || true
    docker rename pptx-api-before-reliability-20261031 pptx-api
    docker start pptx-api >/dev/null
  fi
  if [ "$processor_swapped" = 1 ]; then
    docker rm -f outdeck-processor-reference-v4 >/dev/null 2>&1 || true
    docker rename outdeck-processor-before-reliability-20261031 outdeck-processor-reference-v4
    docker start outdeck-processor-reference-v4 >/dev/null
  fi
  if [ "$front_started" = 1 ]; then
    cp "$R/index.before-publish.html" "$WEB/index.html"
    cp "$R/engine.before-publish.wasm" "$WEB/engine/outdeck_engine.wasm"
  fi
  echo 'Release failed; prior OutDeck containers/front restored. Additive tables were preserved.' >&2
  exit 1
}
trap rollback ERR
docker stop outdeck-processor-reference-v4 >/dev/null
docker rename outdeck-processor-reference-v4 outdeck-processor-before-reliability-20261031
processor_swapped=1
docker run -d --name outdeck-processor-reference-v4 --restart unless-stopped --network studio-internal-net --env-file "$BASE/processor.env" \
  --label outdeck.release=reliability-20261031 -v pptx_storage:/data --log-opt max-size=10m --log-opt max-file=3 outdeck-processor:reliability-20261031 >/dev/null
ready=0
for i in $(seq 1 30); do
  if docker exec outdeck-processor-reference-v4 node -e 'fetch("http://127.0.0.1:5000/health").then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))'; then ready=1; break; fi
  sleep 1
done
test "$ready" = 1
docker stop pptx-api >/dev/null
docker rename pptx-api pptx-api-before-reliability-20261031
api_swapped=1
docker create --name pptx-api --restart unless-stopped --network n8n_default --env-file "$BASE/api.env" \
  --label outdeck.release=reliability-20261031 -p 127.0.0.1:8084:8084 -p 172.17.0.1:8084:8084 -v pptx_storage:/app/storage \
  --log-opt max-size=10m --log-opt max-file=3 outdeck-api:reliability-20261031 >/dev/null
docker network connect bridge pptx-api
docker network connect studio-internal-net pptx-api
docker start pptx-api >/dev/null
ready=0
for i in $(seq 1 30); do
  if curl -fsS http://127.0.0.1:8084/health >/dev/null; then ready=1; break; fi
  sleep 1
done
test "$ready" = 1
docker exec pptx-api node -e 'fetch("http://127.0.0.1:8084/api/v1/me",{headers:{authorization:"Bearer "+process.env.OUTDECK_API_TOKEN}}).then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))'
front_started=1
umask 022
cp -r "$R/web/assets/." "$WEB/assets/"
cp -r "$R/web/engine/." "$WEB/engine/"
cp -r "$R/web/fonts/." "$WEB/fonts/"
cp "$R/web/index.html" "$WEB/index.html.new"
mv "$WEB/index.html.new" "$WEB/index.html"
install -m 0755 "$R/stage/check-storage.sh" /usr/local/sbin/outdeck-check-storage.sh
printf '%s\n' '17 * * * * root /usr/local/sbin/outdeck-check-storage.sh >> /var/log/outdeck-storage.log 2>&1' > /etc/cron.d/outdeck-storage-monitor
chmod 0644 /etc/cron.d/outdeck-storage-monitor
/usr/local/sbin/outdeck-check-storage.sh >> /var/log/outdeck-storage.log
trap - ERR
printf '%s\n' "$revision" > "$R/deployed-revision.txt"
echo 'outdeck_release_healthy'
docker ps --format '{{.Names}} | {{.Status}}'
