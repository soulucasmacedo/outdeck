set -Eeuo pipefail
work=/tmp/outdeck-palette-proof-20261005
test ! -e "$work"
mkdir -p "$work"
tar -xf /tmp/outdeck-palette-fixtures-20261005.tar -C "$work"
docker cp "$work" outdeck-processor-reference-v4:/tmp/ >/dev/null
docker cp /tmp/outdeck-palette-render-20261005.cjs outdeck-processor-reference-v4:/tmp/outdeck-palette-render-20261005.cjs >/dev/null
docker exec -u 0 outdeck-processor-reference-v4 chown -R 1001:1001 "$work"
docker exec outdeck-processor-reference-v4 node /tmp/outdeck-palette-render-20261005.cjs
docker cp outdeck-processor-reference-v4:"$work/output" "$work/" >/dev/null
tar -czf /tmp/outdeck-palette-rendered-20261005.tar.gz -C "$work/output" .
printf 'palette_render_archive=ready\n'
