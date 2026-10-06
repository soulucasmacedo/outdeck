set -Eeuo pipefail
docker cp /tmp/outdeck-guided-briefing-live-validation.cjs pptx-api:/tmp/outdeck-guided-briefing-live-validation.cjs >/dev/null
docker cp /tmp/outdeck-guided-briefing-fixture.json pptx-api:/tmp/outdeck-guided-briefing-fixture.json >/dev/null
docker exec -u 0 pptx-api chown apiuser:nogroup /tmp/outdeck-guided-briefing-fixture.json
docker exec pptx-api node /tmp/outdeck-guided-briefing-live-validation.cjs --start
