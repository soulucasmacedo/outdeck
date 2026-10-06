set -Eeuo pipefail
docker ps --format '{{.Names}} {{.Status}}'
docker exec postgres psql -U admin -d n8n_db -Atc "SELECT count(*) FROM execution_entity WHERE status IN ('new','running','waiting')"
docker exec n8n n8n export:workflow --id=outdeckrefv4a1004 --output=/tmp/outdeck-v4-for-v5.json >/dev/null
docker cp n8n:/tmp/outdeck-v4-for-v5.json /tmp/outdeck-v4-for-v5.json >/dev/null
chmod 600 /tmp/outdeck-v4-for-v5.json
printf 'v4_export=ready\n'
