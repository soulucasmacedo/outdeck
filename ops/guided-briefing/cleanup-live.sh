set -Eeuo pipefail
docker cp /tmp/outdeck-guided-briefing-cleanup-live.cjs pptx-api:/tmp/outdeck-guided-briefing-cleanup-live.cjs >/dev/null
docker exec pptx-api node /tmp/outdeck-guided-briefing-cleanup-live.cjs
docker cp pptx-api:/tmp/outdeck-guided-briefing-artifacts/cleanup.json /tmp/outdeck-guided-briefing-cleanup.json >/dev/null
