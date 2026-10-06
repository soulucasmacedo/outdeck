#!/usr/bin/env bash
set -Eeuo pipefail
active=$(docker exec postgres psql -U admin -d n8n_db -Atc "SELECT count(*) FROM execution_entity WHERE status IN ('new','running','waiting')")
test "$active" = 0
docker cp /root/outdeck-release-20261004/reference-v4/workflow.json n8n:/tmp/outdeck-reference-v4-workflow.json >/dev/null
docker exec n8n n8n import:workflow --input=/tmp/outdeck-reference-v4-workflow.json >/dev/null
docker exec n8n n8n publish:workflow --id=outdeckrefv4a1004 >/dev/null
docker restart n8n >/dev/null
for _ in $(seq 1 30); do curl --silent --fail http://127.0.0.1:5678/healthz >/dev/null && break; sleep 2; done
curl --silent --fail http://127.0.0.1:5678/healthz >/dev/null
# Health becomes ready before webhook registration. Wait for this workflow's production webhook.
for _ in $(seq 1 30); do
  count=$(docker exec postgres psql -U admin -d n8n_db -Atc "SELECT count(*) FROM webhook_entity WHERE \"workflowId\"='outdeckrefv4a1004'")
  if [ "$count" -gt 0 ]; then break; fi
  sleep 2
done
test "$count" -gt 0
printf 'workflow=published id=outdeckrefv4a1004\n'
