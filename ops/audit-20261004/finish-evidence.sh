#!/usr/bin/env bash
set -Eeuo pipefail
release=/root/outdeck-audit-20261004
bash "$release/artifact-metadata.sh"
docker cp "$release/evidence/execution-new-generation.json" pptx-api:/tmp/outdeck-audit-execution-new-generation.json >/dev/null
docker cp "$release/cleanup-own-imports.cjs" pptx-api:/tmp/outdeck-cleanup-own-imports.cjs >/dev/null
docker exec pptx-api node /tmp/outdeck-cleanup-own-imports.cjs
docker cp pptx-api:/tmp/outdeck-audit/import-cleanup.json "$release/evidence/import-cleanup.json" >/dev/null
curl --silent --show-error --fail http://127.0.0.1:5678/healthz >/dev/null
printf 'n8n_healthz=passed\n'
curl --silent --show-error --fail https://outdeck.figueira.cloud/ > "$release/evidence/web.html"
curl --silent --show-error --fail https://outdeck.figueira.cloud/assets/index-C-8SKviq.js > "$release/evidence/web.js"
curl --silent --show-error --fail https://outdeck.figueira.cloud/assets/index-BJ4Senyv.css > "$release/evidence/web.css"
sha256sum "$release/evidence/web.js" "$release/evidence/web.css"
getent ahostsv4 outdeck.figueira.cloud | head -n 2
