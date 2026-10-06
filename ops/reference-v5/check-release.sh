set -Eeuo pipefail
printf 'public_frontend_http='
curl --silent --show-error --output /dev/null --write-out '%{http_code}\n' https://outdeck.figueira.cloud/
printf 'api_health='
curl --silent --show-error --fail http://127.0.0.1:8084/health
printf '\n'
docker ps --filter name=pptx-api --format '{{.Names}} {{.Status}}'
docker ps --filter name=outdeck-processor-reference-v4 --format '{{.Names}} {{.Status}}'
docker exec postgres psql -U admin -d n8n_db -Atc "SELECT id,active FROM workflow_entity WHERE id IN ('outdeckrefv4a1004','outdeckrefv5a1005') ORDER BY id"
docker exec postgres psql -U admin -d n8n_db -Atc "SELECT \"workflowId\",\"webhookPath\" FROM webhook_entity WHERE \"workflowId\" IN ('outdeckrefv4a1004','outdeckrefv5a1005') ORDER BY \"workflowId\""
