#!/usr/bin/env bash
set -euo pipefail

job_id=${1:?job id required}
workflow_id=2QaYJOqfyK2WY58Q
token_file=/root/outdeck-release-20261003/secrets/outdeck-api-token
token=$(<"$token_file")
db_name=$(docker exec postgres sh -c '
  for candidate in $(psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Atc "SELECT datname FROM pg_database WHERE datallowconn ORDER BY 1"); do
    found=$(psql -U "$POSTGRES_USER" -d "$candidate" -Atc "SELECT count(*) FROM information_schema.tables WHERE table_name = '\''execution_entity'\''")
    if [ "$found" -gt 0 ]; then printf "%s\n" "$candidate"; break; fi
  done
')

printf '%s\n' '--- API job state ---'
curl --silent --show-error --fail \
  --header "Authorization: Bearer $token" \
  "http://127.0.0.1:8084/api/v1/jobs/$job_id" \
  | jq '{job:{id:.job.id,status:.job.status,progress:.job.progressPercentage,error:.job.errorMessage},events:[.events[]?|{status:.status,message:.message,createdAt:.createdAt}],artifactCounts:([.files[]?.fileType]|group_by(.)|map({type:.[0],count:length}))}'
unset token

printf '%s\n' '--- n8n executions for this job ---'
if [ -z "$db_name" ]; then
  printf '%s\n' 'Could not find the n8n execution database.'
  exit 0
fi
docker exec -i -e OUTDECK_JOB_ID="$job_id" -e OUTDECK_DB_NAME="$db_name" postgres sh -c \
  'psql -U "$POSTGRES_USER" -d "$OUTDECK_DB_NAME" -v ON_ERROR_STOP=1 -v job_id="$OUTDECK_JOB_ID" -At' <<'SQL'
WITH matching AS (
  SELECT e.id, e.status, e."startedAt", e."stoppedAt", d.data::jsonb AS items
  FROM execution_entity e
  LEFT JOIN execution_data d ON d."executionId" = e.id
  WHERE e."workflowId" = '2QaYJOqfyK2WY58Q'
    AND d.data::text LIKE '%' || :'job_id' || '%'
), result AS (
  SELECT id, status, "startedAt", "stoppedAt", items,
    items->((items->0->>'resultData')::int) AS body
  FROM matching WHERE items IS NOT NULL
), problem AS (
  SELECT id, status, "startedAt", "stoppedAt", items, body,
    CASE WHEN body ? 'error' THEN items->((body->>'error')::int) END AS error
  FROM result
)
SELECT json_build_object(
  'id', id,
  'status', status,
  'startedAt', "startedAt",
  'stoppedAt', "stoppedAt",
  'lastNode', CASE WHEN (body->>'lastNodeExecuted') ~ '^[0-9]+$'
    THEN items->>((body->>'lastNodeExecuted')::int)
    ELSE body->>'lastNodeExecuted' END,
  'errorMessage', CASE WHEN (error->>'message') ~ '^[0-9]+$'
    THEN items->>((error->>'message')::int)
    ELSE error->>'message' END,
  'errorDescription', CASE WHEN (error->>'description') ~ '^[0-9]+$'
    THEN items->>((error->>'description')::int)
    ELSE error->>'description' END
)::text
FROM problem
ORDER BY id DESC;
SQL

printf '%s\n' '--- latest n8n executions ---'
docker exec -i -e OUTDECK_DB_NAME="$db_name" postgres sh -c \
  'psql -U "$POSTGRES_USER" -d "$OUTDECK_DB_NAME" -v ON_ERROR_STOP=1 -At' <<'SQL'
SELECT json_build_object('id', id, 'status', status, 'startedAt', "startedAt", 'stoppedAt', "stoppedAt")::text
FROM execution_entity
WHERE "workflowId" = '2QaYJOqfyK2WY58Q'
ORDER BY id DESC LIMIT 5;
SQL

printf '%s\n' '--- latest execution nodes ---'
docker exec -i -e OUTDECK_DB_NAME="$db_name" postgres sh -c \
  'psql -U "$POSTGRES_USER" -d "$OUTDECK_DB_NAME" -v ON_ERROR_STOP=1 -At' <<'SQL'
WITH record AS (
  SELECT data::jsonb AS items
  FROM execution_data WHERE "executionId" = (
    SELECT max(id) FROM execution_entity WHERE "workflowId" = '2QaYJOqfyK2WY58Q'
  )
), result_data AS (
  SELECT items, items->((items->0->>'resultData')::int) AS body FROM record
), run_data AS (
  SELECT items, body, items->((body->>'runData')::int) AS runs FROM result_data
)
SELECT json_build_object(
  'lastNode', body->>'lastNodeExecuted',
  'nodes', (SELECT json_agg(key ORDER BY key) FROM jsonb_object_keys(runs) AS names(key))
)::text
FROM run_data;
SQL
