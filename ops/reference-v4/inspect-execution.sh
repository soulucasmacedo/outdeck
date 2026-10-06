#!/usr/bin/env bash
set -Eeuo pipefail
release=/root/outdeck-release-20261004/reference-v4
execution=$(docker exec postgres psql -U admin -d n8n_db -Atc "SELECT id FROM execution_entity WHERE \"workflowId\"='outdeckrefv4a1004' ORDER BY id DESC LIMIT 1")
test -n "$execution"
docker cp "$release/execution-summary.js" n8n:/tmp/reference-v4-execution-summary.js >/dev/null
printf 'execution=%s\n' "$execution"
docker exec postgres psql -U admin -d n8n_db -Atc "SELECT data FROM execution_data WHERE \"executionId\"=$execution" | docker exec -i n8n node /tmp/reference-v4-execution-summary.js
docker cp n8n:/tmp/reference-v4-safe-execution.json /tmp/reference-v4-safe-execution.json >/dev/null
