set -Eeuo pipefail
docker cp /tmp/outdeck-v5-capture-generation.cjs pptx-api:/tmp/outdeck-v5-capture-generation.cjs >/dev/null
docker exec pptx-api node /tmp/outdeck-v5-capture-generation.cjs
mkdir -p /tmp/outdeck-v5-live-artifacts
docker cp pptx-api:/tmp/outdeck-v5-live-artifacts/. /tmp/outdeck-v5-live-artifacts >/dev/null
tar -czf /tmp/outdeck-v5-live-artifacts.tar.gz -C /tmp/outdeck-v5-live-artifacts .
chmod 600 /tmp/outdeck-v5-live-artifacts.tar.gz
