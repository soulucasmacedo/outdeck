set -Eeuo pipefail
docker exec postgres psql -U admin -d n8n_db -Atc "SELECT id, status FROM execution_entity WHERE \"workflowId\"='outdeckrefv5a1005' ORDER BY id DESC LIMIT 3"
id=$(docker exec postgres psql -U admin -d n8n_db -Atc "SELECT id FROM execution_entity WHERE \"workflowId\"='outdeckrefv5a1005' ORDER BY id DESC LIMIT 1")
docker exec postgres psql -U admin -d n8n_db -Atc "SELECT data FROM execution_data WHERE \"executionId\"='$id'" > /tmp/outdeck-v5-latest-execution.json
chmod 600 /tmp/outdeck-v5-latest-execution.json
printf 'private_execution_export=ready\n'
