#!/usr/bin/env bash
set -Eeuo pipefail
umask 077
release=/root/outdeck-release-20261004/reference-v4
docker cp "$release/verify-baseline.js" n8n:/tmp/reference-v4-verify-baseline.js >/dev/null
docker cp "$release/workflow-backup-immutable.json" n8n:/tmp/reference-v4-baseline-immutable.json >/dev/null
docker exec n8n n8n export:workflow --id=74ecb7f88caa4952 --output=/tmp/reference-v4-baseline-now.json >/dev/null
docker exec -u 0 n8n node /tmp/reference-v4-verify-baseline.js /tmp/reference-v4-baseline-immutable.json /tmp/reference-v4-baseline-now.json
docker exec -u 0 n8n rm -f /tmp/reference-v4-baseline-immutable.json /tmp/reference-v4-baseline-now.json /tmp/outdeck-reference-v4-workflow.json
docker inspect pptx-api | node -e 'let s="";process.stdin.on("data",b=>s+=b);process.stdin.on("end",()=>{const c=JSON.parse(s)[0];const route=c.Config.Env.find(e=>e.startsWith("N8N_WEBHOOK_URL="));console.log(route);if(route!=="N8N_WEBHOOK_URL=https://n8n.figueira.cloud/webhook/pptx-generate")process.exit(1)})'
docker inspect pptx-processor --format 'original_renderer={{.Config.Image}}'
for spec in 'Manrope:style=Regular' 'Manrope:style=Bold' 'Montserrat:style=Regular' 'Montserrat:style=Bold'; do
  docker exec outdeck-processor-reference-v4 fc-match --format '%{family} / %{style}\n' "$spec"
done
