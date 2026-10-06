#!/usr/bin/env bash
set -euo pipefail

token_file=/root/outdeck-release-20261003/secrets/outdeck-api-token
token=$(<"$token_file")
curl --silent --show-error --fail \
  --header "Authorization: Bearer $token" \
  http://127.0.0.1:8084/api/v1/overview \
  | python3 -c 'import json,sys; print("active_jobs=" + str(json.load(sys.stdin)["totals"]["activeJobs"]))'
unset token
