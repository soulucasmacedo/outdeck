set -Eeuo pipefail
docker exec postgres psql -U admin -d n8n_db -Atc "SELECT id,\"workflowId\",status FROM execution_entity WHERE status IN ('new','running','waiting') ORDER BY id"
docker ps --filter name=n8n --format '{{.Names}} {{.Status}}'
docker exec postgres psql -U admin -d n8n_db -Atc "SELECT id, active, \"activeVersionId\" FROM workflow_entity WHERE id='outdeckrefv5a1005'"
