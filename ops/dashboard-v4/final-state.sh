#!/usr/bin/env bash
set -Eeuo pipefail
docker inspect pptx-api outdeck-processor-reference-v4 pptx-processor --format '{{.Name}} {{.Config.Image}} {{.State.Status}} {{.State.Health.Status}}'
docker exec -u 1001 pptx-api node -e "const fs=require('fs'); for(const p of ['/app/storage/generated','/app/storage/scratch','/app/storage/.deleted']) fs.accessSync(p,fs.constants.W_OK); console.log('storage_access=ready');"
docker exec postgres psql -U admin -d pptx_studio -X -c "SELECT status,COUNT(*) FROM jobs GROUP BY status;"
curl --silent --show-error --fail --output /dev/null https://outdeck.figueira.cloud/health
printf 'public_health=ok\n'
