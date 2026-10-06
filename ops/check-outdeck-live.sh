#!/usr/bin/env bash
set -euo pipefail

base=https://outdeck.figueira.cloud
token_file=/root/outdeck-release-20261003/secrets/outdeck-api-token
token=$(<"$token_file")

check_status() {
  local label=$1
  local url=$2
  shift 2
  local status
  status=$(curl --silent --show-error --output /dev/null --write-out '%{http_code}' "$@" "$url")
  printf '%s=%s\n' "$label" "$status"
}

check_status site "$base/"
check_status health "$base/health"
check_status api_unauth "$base/api/v1/overview"
check_status api_auth "$base/api/v1/overview" --header "Authorization: Bearer $token"
check_status pptx_download "$base/api/v1/download/c46ff2b3-fc80-4c86-a92b-bfd6a62deffb/deck.pptx" --header "Authorization: Bearer $token"
check_status pdf_download "$base/api/v1/download/c46ff2b3-fc80-4c86-a92b-bfd6a62deffb/deck.pdf" --header "Authorization: Bearer $token"
