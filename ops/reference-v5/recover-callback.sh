set -Eeuo pipefail
docker cp /tmp/outdeck-v5-recovered-callback.json pptx-api:/tmp/outdeck-v5-recovered-callback.json >/dev/null
docker cp /tmp/outdeck-v5-recover-callback.cjs pptx-api:/tmp/outdeck-v5-recover-callback.cjs >/dev/null
docker exec pptx-api node /tmp/outdeck-v5-recover-callback.cjs
