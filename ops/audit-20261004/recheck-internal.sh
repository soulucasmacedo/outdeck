#!/usr/bin/env bash
set -Eeuo pipefail
release=/root/outdeck-audit-20261004
docker cp "$release/recheck-internal.cjs" pptx-api:/tmp/outdeck-recheck-internal.cjs >/dev/null
docker exec pptx-api node /tmp/outdeck-recheck-internal.cjs
docker cp pptx-api:/tmp/outdeck-audit/results.json "$release/evidence/results.json" >/dev/null
docker exec -i postgres psql -U admin -d pptx_studio -AtX <<'SQL'
SELECT json_build_object('job',j.id,'status',j.status,'created_at',j.created_at,'error',j.error_message,'presentation',j.presentation_id) FROM jobs j ORDER BY created_at DESC LIMIT 5;
SQL
