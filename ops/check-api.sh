#!/usr/bin/env bash
set -euo pipefail
base=http://127.0.0.1:18084
health=$(curl -sS -o /dev/null -w '%{http_code}' "$base/health")
unauthorized=$(curl -sS -o /dev/null -w '%{http_code}' "$base/api/v1/overview")
authorized=$(curl -sS -o /tmp/outdeck-api-overview-20261003.json -w '%{http_code}' -H "Authorization: Bearer $(cat /tmp/outdeck-api-token-20261003.txt)" "$base/api/v1/overview")
jobs=$(curl -sS -o /tmp/outdeck-api-jobs-20261003.json -w '%{http_code}' -H "Authorization: Bearer $(cat /tmp/outdeck-api-token-20261003.txt)" "$base/api/v1/jobs")
projects=$(curl -sS -o /tmp/outdeck-api-projects-20261003.json -w '%{http_code}' -H "Authorization: Bearer $(cat /tmp/outdeck-api-token-20261003.txt)" "$base/api/v1/projects")
printf 'health=%s unauthorized=%s authorized=%s jobs=%s projects=%s\n' "$health" "$unauthorized" "$authorized" "$jobs" "$projects"
if [ "$authorized" = 200 ]; then
  python3 -c 'import json; d=json.load(open("/tmp/outdeck-api-overview-20261003.json")); print("counts="+str(d["totals"]))'
fi
