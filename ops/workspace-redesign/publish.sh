#!/usr/bin/env bash
# Static frontend release only: API, processor, configuration and databases stay untouched.
set -Eeuo pipefail
test "${1:-}" = --apply-production
R=/root/outdeck-release-20261031/workspace-redesign-20261031
WEB=/var/www/outdeck
PUBLIC=https://outdeck.figueira.cloud
umask 077
test "$(id -u)" = 0
test "$(realpath "$R")" = /root/outdeck-release-20261031/workspace-redesign-20261031
test "$(realpath "$WEB")" = /var/www/outdeck
exec 9>/run/lock/outdeck-workspace-publish.lock
flock -n 9
test ! -e "$R/deployed-revision.txt"
for file in web.tar source-revision.txt artifacts.sha256; do test -s "$R/$file"; done
revision=$(cat "$R/source-revision.txt")
[[ "$revision" =~ ^[a-f0-9]{40}$ ]]
(cd "$R" && sha256sum -c artifacts.sha256)
test "$(df -Pk / | awk 'NR==2 {print $4}')" -gt 1048576
python3 - "$R/web.tar" <<'PY'
import pathlib,sys,tarfile
with tarfile.open(sys.argv[1]) as archive:
    for member in archive:
        path=pathlib.PurePosixPath(member.name)
        if path.is_absolute() or '..' in path.parts or not (member.isfile() or member.isdir()):
            raise SystemExit('Unsafe release archive')
        if any(p.startswith('.env') for p in path.parts):
            raise SystemExit('Environment files are forbidden in the web artifact')
PY
mkdir -p "$R/web"
test -z "$(find "$R/web" -mindepth 1 -print -quit)"
tar xf "$R/web.tar" -C "$R/web"
test -s "$R/web/index.html"
test -s "$R/web/engine/outdeck_engine.wasm"
test "$(find "$R/web/fonts" -type f -name '*.ttf' | wc -l)" -eq 10
python3 - "$R/web" <<'PY'
import pathlib,re,sys
root=pathlib.Path(sys.argv[1])
assets=re.findall(r'(?:src|href)=["\'](/assets/[^"\']+)["\']',(root/'index.html').read_text())
assert assets and any(a.endswith('.js') for a in assets)
assert all((root/a.lstrip('/')).is_file() for a in assets)
PY
curl --fail --silent --show-error --max-time 10 "$PUBLIC/health" >/dev/null
tar cf "$R/web.before-publish.tar" -C "$WEB" .
tar tf "$R/web.before-publish.tar" >/dev/null
cp "$WEB/index.html" "$R/index.before-publish.html"
cp "$WEB/engine/outdeck_engine.wasm" "$R/engine.before-publish.wasm"
tar cf "$R/fonts.before-publish.tar" -C "$WEB" fonts
docker ps --format '{{.Names}} {{.ID}}' > "$R/containers.before-publish.txt"
front_started=0
rollback() {
  local failed=0
  trap - ERR INT TERM
  set +e
  if [ "$front_started" = 1 ]; then
    tar xf "$R/fonts.before-publish.tar" -C "$WEB" || failed=1
    install -m 0644 "$R/engine.before-publish.wasm" "$WEB/engine/outdeck_engine.wasm" || failed=1
    install -m 0644 "$R/index.before-publish.html" "$WEB/index.html.rollback" && mv "$WEB/index.html.rollback" "$WEB/index.html" || failed=1
  fi
  if [ "$failed" = 0 ]; then
    echo 'Frontend publication failed; prior entry/WASM/fonts restored. Full frontend backup preserved.' >&2
  else
    echo 'Frontend publication failed; inspect the preserved full backup because automatic rollback was incomplete.' >&2
  fi
  exit 1
}
trap rollback ERR INT TERM
front_started=1
umask 022
cp -r "$R/web/assets/." "$WEB/assets/"
cp -r "$R/web/engine/." "$WEB/engine/"
cp -r "$R/web/fonts/." "$WEB/fonts/"
install -m 0644 "$R/web/index.html" "$WEB/index.html.new"
mv "$WEB/index.html.new" "$WEB/index.html"
curl --fail --silent --show-error --max-time 15 -H 'Cache-Control: no-cache' "$PUBLIC/" > "$R/index.public.html"
python3 - "$R/web/index.html" "$R/index.public.html" "$PUBLIC" <<'PY'
import pathlib,re,sys,urllib.request
local,public=(pathlib.Path(p).read_text() for p in sys.argv[1:3])
assets=re.findall(r'(?:src|href)=["\'](/assets/[^"\']+)["\']',local)
assert assets and all(a in public for a in assets)
for asset in assets:
    with urllib.request.urlopen(sys.argv[3]+asset,timeout=15) as response:
        assert response.status==200
PY
test "$(sha256sum "$R/web/engine/outdeck_engine.wasm" | cut -d' ' -f1)" = "$(curl --fail --silent --show-error --max-time 20 "$PUBLIC/engine/outdeck_engine.wasm?v=workspace-2" | sha256sum | cut -d' ' -f1)"
curl --fail --silent --show-error --max-time 10 "$PUBLIC/health" | python3 -c 'import json,sys;v=json.load(sys.stdin);assert v.get("status")=="ok" and v.get("db")=="ok"'
trap - ERR INT TERM
umask 077
printf '%s\n' "$revision" > "$R/deployed-revision.txt"
echo 'outdeck_workspace_frontend_healthy'
