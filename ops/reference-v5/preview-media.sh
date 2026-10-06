set -Eeuo pipefail
docker cp /tmp/outdeck-v5-preview-media.cjs pptx-api:/tmp/outdeck-v5-preview-media.cjs >/dev/null
docker exec pptx-api node /tmp/outdeck-v5-preview-media.cjs
docker cp pptx-api:/tmp/outdeck-v5-preview-media.json /tmp/outdeck-v5-preview-media.json >/dev/null
chmod 600 /tmp/outdeck-v5-preview-media.json
