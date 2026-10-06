#!/usr/bin/env bash
set -Eeuo pipefail
active=$(docker exec postgres psql -U admin -d n8n_db -Atc "SELECT count(*) FROM execution_entity WHERE \"workflowId\"='outdeckrefv4a1004' AND status IN ('new','running','waiting')")
test "$active" = 0
docker cp /root/outdeck-release-20261004/dashboard-v4/callback-fix/retry-user-generation.cjs pptx-api:/tmp/outdeck-retry-user-generation.cjs >/dev/null
docker exec pptx-api node /tmp/outdeck-retry-user-generation.cjs
