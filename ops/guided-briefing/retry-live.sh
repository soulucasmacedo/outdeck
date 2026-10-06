set -Eeuo pipefail
docker cp /tmp/outdeck-guided-briefing-live-validation.cjs pptx-api:/tmp/outdeck-guided-briefing-live-validation.cjs >/dev/null
docker exec pptx-api node /tmp/outdeck-guided-briefing-live-validation.cjs --retry
