#!/usr/bin/env bash
set -euo pipefail

check_http() {
  local name=$1
  local url=$2
  local expected=$3
  local status
  status=$(curl --silent --show-error --output /dev/null --write-out '%{http_code}' "$url")
  if [ "$status" != "$expected" ]; then
    printf '%s_http=%s expected=%s\n' "$name" "$status" "$expected" >&2
    exit 1
  fi
  printf '%s_http=%s\n' "$name" "$status"
}

check_http web https://outdeck.figueira.cloud/ 200
check_http api https://outdeck.figueira.cloud/health 200
check_http n8n http://127.0.0.1:5678/healthz 200

api_image=$(docker inspect pptx-api --format '{{.Config.Image}}')
api_health=$(docker inspect pptx-api --format '{{.State.Health.Status}}')
processor_image=$(docker inspect pptx-processor --format '{{.Config.Image}}')
processor_health=$(docker inspect pptx-processor --format '{{.State.Health.Status}}')
printf 'api_image=%s api_health=%s\n' "$api_image" "$api_health"
printf 'processor_image=%s processor_health=%s\n' "$processor_image" "$processor_health"
test "$api_health" = healthy
test "$processor_health" = healthy

workflow_id=2QaYJOqfyK2WY58Q
docker exec n8n n8n list:workflow --active=true --onlyId | grep -Fx "$workflow_id" >/dev/null
printf 'outdeck_workflow_active=yes id=%s\n' "$workflow_id"
bash /root/outdeck-release-20261003/studio-builds/check-active-jobs.sh
