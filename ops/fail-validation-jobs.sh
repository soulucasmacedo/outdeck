#!/usr/bin/env bash
set -euo pipefail
token=$(cat /tmp/outdeck-internal-token-20261003.txt)
for item in \
  '250a3353-ed9f-420b-a8a8-3428168b1ae4|No session ID found in n8n planner memory' \
  'c482cc64-512b-4d71-a48b-34e43baad90e|Planner model returned HTTP 429 rate limit'; do
  job_id=${item%%|*}
  reason=${item#*|}
  body=$(jq -nc --arg id "$job_id" --arg reason "$reason" \
    '{jobId:$id,status:"FAILED",stepName:"PLANNER",progress:10,message:$reason,error:$reason}')
  code=$(curl -sS -o /dev/null -w '%{http_code}' -H "X-Internal-Token: $token" \
    -H 'Content-Type: application/json' -d "$body" \
    http://127.0.0.1:8084/internal/n8n/callbacks)
  printf '%s %s\n' "$job_id" "$code"
done
