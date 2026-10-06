#!/usr/bin/env bash
set -Eeuo pipefail
release=/root/outdeck-audit-20261004
docker cp "$release/api-audit.cjs" pptx-api:/tmp/outdeck-api-audit.cjs >/dev/null
docker exec pptx-api node /tmp/outdeck-api-audit.cjs
mkdir -m 700 -p "$release/evidence"
docker cp pptx-api:/tmp/outdeck-audit/. "$release/evidence/" >/dev/null
