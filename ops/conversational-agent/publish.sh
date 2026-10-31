#!/usr/bin/env bash
# Publish only the OutDeck API and the exact CI web artifact. No migration or processor change.
set -Eeuo pipefail

test "${1:-}" = --apply-production || { echo 'Use --apply-production for the authorized release.' >&2; exit 1; }
test "$#" -eq 1
test "$(id -u)" -eq 0
R=/root/outdeck-release-20261031/conversation-20261031
BASE=/root/outdeck-release-20261031
WEB=/var/www/outdeck
OLD=pptx-api-before-conversation-20261031
IMAGE=outdeck-api:conversation-20261031
PUBLIC=https://outdeck.figueira.cloud

for command in docker curl python3 tar sha256sum flock; do command -v "$command" >/dev/null; done
test "$(realpath "$R")" = /root/outdeck-release-20261031/conversation-20261031
test "$(realpath "$WEB")" = /var/www/outdeck
exec 9>/run/lock/outdeck-conversation-publish.lock
flock -n 9 || { echo 'Another conversation release is running.' >&2; exit 1; }
test ! -e "$R/deployed-revision.txt"
if docker inspect "$OLD" >/dev/null 2>&1; then
  echo 'This release already has a preserved predecessor; refuse to rerun.' >&2
  exit 1
fi
test "$(docker inspect --format '{{.State.Running}}' pptx-api)" = true
for path in source.tar web.tar source-revision.txt artifacts.sha256 api.env; do test -s "$R/$path"; done
test -s "$BASE/api.env"
test -s "$WEB/index.html"
test -s "$WEB/engine/outdeck_engine.wasm"
revision=$(cat "$R/source-revision.txt")
[[ "$revision" =~ ^[a-f0-9]{40}$ ]]
(cd "$R" && sha256sum -c artifacts.sha256)
chmod 0600 "$R/api.env"

require_disk() {
  test "$(df -Pk / | awk 'NR==2 {print $4}')" -gt "$1" || {
    echo 'Insufficient free disk for a recoverable deployment.' >&2; return 1;
  }
}
require_idle() {
  local active
  active=$(docker exec postgres sh -c 'psql -X -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d pptx_studio -Atc "SELECT count(*) FROM jobs WHERE status NOT IN ('"'"'COMPLETED'"'"','"'"'FAILED'"'"','"'"'CANCELLED'"'"','"'"'TIMED_OUT'"'"');"')
  test "$active" = 0 || { echo 'Active OutDeck jobs; publication stopped before replacement.' >&2; return 1; }
  active=$(docker exec postgres sh -c 'psql -X -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d pptx_studio -Atc "SELECT count(*) FROM pg_locks l JOIN pg_stat_activity a ON a.pid=l.pid WHERE l.locktype='"'"'advisory'"'"' AND l.granted AND a.datname='"'"'pptx_studio'"'"';"')
  test "$active" = 0 || { echo 'Active OutDeck agent turn; publication stopped before replacement.' >&2; return 1; }
}
public_health() {
  curl --fail --silent --show-error --max-time 10 "$PUBLIC/health" |
    python3 -c 'import json,sys; v=json.load(sys.stdin); assert v.get("status")=="ok" and v.get("db")=="ok"'
}

require_disk 3145728
require_idle
public_health

# Refuse archives with path traversal, links, secret env files, or build/cache content.
python3 - "$R" <<'PY'
import pathlib, sys, tarfile
root = pathlib.Path(sys.argv[1])
for name in ('source.tar', 'web.tar'):
    with tarfile.open(root / name) as archive:
        for member in archive:
            path = pathlib.PurePosixPath(member.name)
            parts = path.parts
            if path.is_absolute() or '..' in parts or not (member.isfile() or member.isdir()):
                raise SystemExit('Unsafe release archive member')
            if not parts:
                continue
            if name == 'source.tar':
                allowed = parts[0] == 'api' or parts == ('packages',) or parts[:2] == ('packages', 'deck-model')
                excluded = {'.git', '.codex', '.agents', 'node_modules', 'dist', 'tmp', '__pycache__'}
                secret = any(part.startswith('.env') and part != '.env.example' for part in parts)
                if not allowed or excluded.intersection(parts) or secret:
                    raise SystemExit('Source archive must contain only clean API/deck-model sources')
PY

mkdir -p "$R/source" "$R/web"
test -z "$(find "$R/source" -mindepth 1 -print -quit)"
test -z "$(find "$R/web" -mindepth 1 -print -quit)"
tar xf "$R/source.tar" -C "$R/source"
tar xf "$R/web.tar" -C "$R/web"
test -s "$R/source/api/Dockerfile"
test -s "$R/source/api/package-lock.json"
test -s "$R/source/packages/deck-model/package-lock.json"
test -s "$R/web/index.html"
test -s "$R/web/engine/outdeck_engine.wasm"
test "$(find "$R/web/fonts" -type f -name '*.ttf' | wc -l)" -eq 10
python3 - "$R/web" <<'PY'
import pathlib, re, sys
root = pathlib.Path(sys.argv[1])
assets = re.findall(r'(?:src|href)=["\'](/assets/[^"\']+)["\']', (root / 'index.html').read_text())
if not assets or not any(asset.endswith('.js') for asset in assets):
    raise SystemExit('Missing web entry bundle')
for asset in assets:
    path = root / asset.lstrip('/')
    if not path.is_file() or not path.stat().st_size:
        raise SystemExit('Incomplete web artifact')
PY

# Build the canonical Dockerfile before stopping the current API.
docker build -q --build-arg SOURCE_REVISION="$revision" -f "$R/source/api/Dockerfile" -t "$IMAGE" "$R/source"
test "$(docker image inspect --format '{{index .Config.Labels "org.opencontainers.image.revision"}}' "$IMAGE")" = "$revision"
require_disk 2097152
require_idle

umask 077
docker exec postgres sh -c 'pg_dump -Fc -U "$POSTGRES_USER" -d pptx_studio' > "$R/before-publish.dump"
test -s "$R/before-publish.dump"
docker exec -i postgres pg_restore -l < "$R/before-publish.dump" >/dev/null
cp "$BASE/api.env" "$R/api.env.before-publish"
cp "$WEB/index.html" "$R/index.before-publish.html"
cp "$WEB/engine/outdeck_engine.wasm" "$R/engine.before-publish.wasm"
tar cf "$R/fonts.before-publish.tar" -C "$WEB" fonts
docker ps --format '{{.Names}} {{.ID}}' > "$R/containers.before-publish.txt"
require_disk 2097152

api_stopped=0
api_renamed=0
front_started=0
env_changed=0
rollback() {
  local reason="${1:-1}" failed=0
  trap - ERR INT TERM
  set +e
  if [ "$front_started" = 1 ]; then
    tar xf "$R/fonts.before-publish.tar" -C "$WEB" || failed=1
    install -m 0644 "$R/engine.before-publish.wasm" "$WEB/engine/outdeck_engine.wasm" || failed=1
    install -m 0644 "$R/index.before-publish.html" "$WEB/index.html.rollback" &&
      mv "$WEB/index.html.rollback" "$WEB/index.html" || failed=1
  fi
  if [ "$env_changed" = 1 ]; then
    install -m 0600 "$R/api.env.before-publish" "$BASE/api.env.rollback" &&
      mv "$BASE/api.env.rollback" "$BASE/api.env" || failed=1
  fi
  if [ "$api_renamed" = 1 ]; then
    if docker inspect pptx-api >/dev/null 2>&1; then docker rm -f pptx-api >/dev/null || failed=1; fi
    docker rename "$OLD" pptx-api || failed=1
    docker start pptx-api >/dev/null || failed=1
  elif [ "$api_stopped" = 1 ]; then
    docker start pptx-api >/dev/null || failed=1
  fi
  rm -f -- "$BASE/api.env.new" "$WEB/index.html.new" "$R/deployed-revision.txt.new"
  if [ "$failed" = 0 ]; then
    echo 'Publication failed; previous OutDeck API, frontend entry and env restored. Backup retained.' >&2
  else
    echo 'Publication failed; automatic rollback was incomplete. Inspect the preserved backup/container.' >&2
  fi
  exit "$reason"
}
trap 'rollback "$?"' ERR
trap 'rollback 130' INT
trap 'rollback 143' TERM

require_idle
api_stopped=1
docker stop --time 20 pptx-api >/dev/null
# A request could have started while the previous idle check was in flight.
require_idle
docker rename pptx-api "$OLD"
api_renamed=1
docker create --name pptx-api --restart unless-stopped --network n8n_default --env-file "$R/api.env" \
  --label outdeck.release=conversation-20261031 -p 127.0.0.1:8084:8084 -p 172.17.0.1:8084:8084 -v pptx_storage:/app/storage \
  --log-opt max-size=10m --log-opt max-file=3 "$IMAGE" >/dev/null
docker network connect bridge pptx-api
docker network connect studio-internal-net pptx-api
docker start pptx-api >/dev/null
ready=0
for i in $(seq 1 30); do
  if curl --fail --silent --max-time 2 http://127.0.0.1:8084/health >/dev/null; then ready=1; break; fi
  sleep 1
done
test "$ready" = 1
docker exec pptx-api node -e 'fetch("http://127.0.0.1:8084/api/v1/me",{headers:{authorization:"Bearer "+process.env.OUTDECK_API_TOKEN},signal:AbortSignal.timeout(10000)}).then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))'
test "$(curl --silent --output /dev/null --write-out '%{http_code}' --max-time 10 "$PUBLIC/api/v1/me")" = 401
public_health

front_started=1
umask 022
cp -r "$R/web/assets/." "$WEB/assets/"
cp -r "$R/web/engine/." "$WEB/engine/"
cp -r "$R/web/fonts/." "$WEB/fonts/"
install -m 0644 "$R/web/index.html" "$WEB/index.html.new"
mv "$WEB/index.html.new" "$WEB/index.html"
curl --fail --silent --show-error --max-time 15 -H 'Cache-Control: no-cache' "$PUBLIC/" > "$R/index.public.html"
python3 - "$R/web/index.html" "$R/index.public.html" > "$R/web-assets.txt" <<'PY'
import pathlib, re, sys
local, public = (pathlib.Path(path).read_text() for path in sys.argv[1:])
assets = re.findall(r'(?:src|href)=["\'](/assets/[^"\']+)["\']', local)
if not assets or any(asset not in public for asset in assets):
    raise SystemExit('Public frontend does not reference the released artifact')
print('\n'.join(assets))
PY
while IFS= read -r asset; do
  curl --fail --silent --show-error --max-time 15 --output /dev/null "$PUBLIC$asset"
done < "$R/web-assets.txt"
test "$(sha256sum "$R/web/engine/outdeck_engine.wasm" | cut -d' ' -f1)" = "$(curl --fail --silent --show-error --max-time 20 "$PUBLIC/engine/outdeck_engine.wasm" | sha256sum | cut -d' ' -f1)"
public_health

# Persist the already verified runtime configuration only after the release passes.
env_changed=1
install -m 0600 "$R/api.env" "$BASE/api.env.new"
mv "$BASE/api.env.new" "$BASE/api.env"
umask 077
printf '%s\n' "$revision" > "$R/deployed-revision.txt.new"
mv "$R/deployed-revision.txt.new" "$R/deployed-revision.txt"
trap - ERR INT TERM
echo 'outdeck_conversation_release_healthy'
docker inspect --format '{{.Name}} {{.State.Status}} {{if .State.Health}}{{.State.Health.Status}}{{end}} {{index .Config.Labels "org.opencontainers.image.revision"}}' pptx-api
