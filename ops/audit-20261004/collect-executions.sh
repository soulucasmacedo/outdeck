#!/usr/bin/env bash
set -Eeuo pipefail
umask 077
release=/root/outdeck-audit-20261004
mkdir -m 700 -p "$release/evidence"
docker cp /root/outdeck-release-20261004/reference-v4/execution-summary.js n8n:/tmp/outdeck-audit-execution-summary.js >/dev/null
for pair in 'failed-first:6bcf7ae7-aa2b-497c-827e-1f2ddc28e5c2' 'failed-second:1e3f3840-d797-438d-95ca-c0f002ae3548' 'recovered:5c2d1f8c-21f1-4b04-aaea-befd5a051d32' 'new-generation:c5fb34ad-532e-4f44-a769-426f018e174b'; do
 label=${pair%%:*}
 job=${pair#*:}
 execution=$(docker exec postgres psql -U admin -d n8n_db -Atc "SELECT e.id FROM execution_entity e JOIN execution_data d ON d.\"executionId\"=e.id WHERE e.\"workflowId\"='outdeckrefv4a1004' AND d.data LIKE '%$job%' ORDER BY e.id DESC LIMIT 1")
 test -n "$execution"
 docker exec postgres psql -U admin -d n8n_db -Atc "SELECT data FROM execution_data WHERE \"executionId\"=$execution" | docker exec -i n8n node /tmp/outdeck-audit-execution-summary.js > "$release/evidence/execution-$label.log"
 docker cp n8n:/tmp/reference-v4-safe-execution.json "$release/evidence/execution-$label.json" >/dev/null
 printf 'execution=%s label=%s job=%s\n' "$execution" "$label" "$job"
done
