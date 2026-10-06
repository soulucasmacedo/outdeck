#!/usr/bin/env bash
set -Eeuo pipefail
umask 077
release=/root/outdeck-audit-20261004
bash "$release/infrastructure.sh" > "$release/evidence/infrastructure-final.txt"
cat "$release/evidence/infrastructure-final.txt"
docker exec -i postgres psql -U admin -d pptx_studio -AtX > "$release/evidence/latest-jobs.jsonl" <<'SQL'
SELECT json_build_object('job',id,'presentation',presentation_id,'created_at',created_at,'status',status,'error',error_message) FROM jobs ORDER BY created_at DESC LIMIT 8;
SQL
cat "$release/evidence/latest-jobs.jsonl"
bash /root/outdeck-release-20261004/dashboard-v4/callback-fix/verify-callback-sql.sh
curl --silent --show-error --fail http://127.0.0.1:5678/healthz >/dev/null
printf 'n8n_healthz=passed\n'
