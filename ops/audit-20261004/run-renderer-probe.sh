#!/usr/bin/env bash
set -Eeuo pipefail
release=/root/outdeck-audit-20261004
bash "$release/collect-executions.sh"
docker cp "$release/extract-probe-assets.cjs" n8n:/tmp/outdeck-extract-probe-assets.cjs >/dev/null
docker exec -u 0 n8n node /tmp/outdeck-extract-probe-assets.cjs
docker cp n8n:/tmp/outdeck-probe-assets.json "$release/probe-assets.json" >/dev/null
docker cp "$release/probe-assets.json" outdeck-processor-reference-v4:/tmp/outdeck-probe-assets.json >/dev/null
docker cp "$release/renderer-probe.cjs" outdeck-processor-reference-v4:/tmp/outdeck-renderer-probe.cjs >/dev/null
docker exec -u 0 outdeck-processor-reference-v4 node /tmp/outdeck-renderer-probe.cjs
mkdir -m 700 -p "$release/evidence/renderer"
docker cp outdeck-processor-reference-v4:/tmp/outdeck-renderer-audit/. "$release/evidence/renderer/" >/dev/null
