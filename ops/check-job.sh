#!/usr/bin/env bash
set -euo pipefail
job_id=${1:?job id required}
curl -fsS -H "Authorization: Bearer $(cat /tmp/outdeck-api-token-20261003.txt)" \
  "http://127.0.0.1:8084/api/v1/jobs/$job_id" | \
  jq '{job:{id:.job.id,status:.job.status,progress:.job.progressPercentage,error:.job.errorMessage},events:[.events[]|{status:.status,message:.message}],files:[.files[]|{type:.fileType,url:.downloadUrl}]}'
