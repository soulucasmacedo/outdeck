set -Eeuo pipefail
docker exec postgres psql -U admin -d n8n_db -Atc "SELECT json_agg(json_build_object('id',\"executionId\",'data',data)) FROM execution_data WHERE \"executionId\" IN (11606,11609,11610,11611)" > /tmp/outdeck-v5-previous-executions.json
chmod 600 /tmp/outdeck-v5-previous-executions.json
printf 'owned_previous_execution_export=ready\n'
