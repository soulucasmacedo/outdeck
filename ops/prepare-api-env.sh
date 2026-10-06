#!/usr/bin/env bash
set -euo pipefail
target=/root/outdeck-release-20261003/api.env
cp /root/pptx-api/.env "$target"
{
  printf '\nOUTDECK_API_TOKEN=%s\n' "$(cat /tmp/outdeck-api-token-20261003.txt)"
  printf 'INTERNAL_API_TOKEN=%s\n' "$(cat /tmp/outdeck-internal-token-20261003.txt)"
  printf 'CORS_ORIGINS=%s\n' 'http://localhost:5173,http://127.0.0.1:5173'
  printf 'NODE_ENV=production\n'
} >> "$target"
chmod 600 "$target"
