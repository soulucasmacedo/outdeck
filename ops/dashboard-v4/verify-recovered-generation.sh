#!/usr/bin/env bash
set -Eeuo pipefail
release=/root/outdeck-release-20261004/dashboard-v4/callback-fix
docker cp "$release/verify-recovered-generation.cjs" pptx-api:/tmp/outdeck-verify-recovered-generation.cjs >/dev/null
docker exec pptx-api node /tmp/outdeck-verify-recovered-generation.cjs
mkdir -m 700 -p "$release/previews"
docker cp pptx-api:/tmp/outdeck-recovered-previews/. "$release/previews/" >/dev/null
printf 'previews=available\n'
