#!/usr/bin/env bash
set -euo pipefail
job_id=${1:?job id required}
reason=${2:?reason required}
body=$(jq -nc --arg id "$job_id" --arg reason "$reason" \
  '{jobId:$id,status:"FAILED",stepName:"COMPOSER",progress:45,message:$reason,error:$reason}')
curl -fsS -H "X-Internal-Token: $(cat /tmp/outdeck-internal-token-20261003.txt)" \
  -H 'Content-Type: application/json' -d "$body" \
  http://127.0.0.1:8084/internal/n8n/callbacks | jq -c '{ok,status}'
