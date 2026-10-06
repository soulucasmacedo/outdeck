set -Eeuo pipefail
docker cp /tmp/outdeck-v5-live-generation.cjs pptx-api:/tmp/outdeck-v5-live-generation.cjs >/dev/null
docker exec pptx-api node /tmp/outdeck-v5-live-generation.cjs --fresh
docker cp pptx-api:/tmp/outdeck-reference-v5-live-generation.json /tmp/outdeck-reference-v5-live-generation.json >/dev/null
chmod 600 /tmp/outdeck-reference-v5-live-generation.json
