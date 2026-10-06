#!/usr/bin/env bash
set -Eeuo pipefail
active=$(docker exec postgres psql -U admin -d n8n_db -Atc "SELECT COUNT(*) FROM execution_entity WHERE \"workflowId\"='outdeckrefv4a1004' AND status IN ('new','running','waiting');")
if [ "$active" != 0 ]; then printf 'Another Reference v4 execution is active; stopping recovery\n'; exit 1; fi
release=/root/outdeck-release-20261004/dashboard-v4/callback-fix
docker cp "$release/recover-user-generation.cjs" pptx-api:/tmp/recover-user-generation.cjs
docker exec pptx-api node /tmp/recover-user-generation.cjs
