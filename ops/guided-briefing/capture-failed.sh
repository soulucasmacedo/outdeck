set -Eeuo pipefail
docker cp /tmp/outdeck-guided-briefing-live-validation.cjs pptx-api:/tmp/outdeck-guided-briefing-live-validation.cjs >/dev/null
docker exec pptx-api node /tmp/outdeck-guided-briefing-live-validation.cjs --capture-failure
mkdir -p /tmp/outdeck-guided-briefing-artifacts
docker cp pptx-api:/tmp/outdeck-guided-briefing-artifacts/. /tmp/outdeck-guided-briefing-artifacts >/dev/null
tar -czf /tmp/outdeck-guided-briefing-artifacts.tar.gz -C /tmp/outdeck-guided-briefing-artifacts .
chmod 600 /tmp/outdeck-guided-briefing-artifacts.tar.gz
