set -Eeuo pipefail
docker cp /tmp/outdeck-v5-cleanup-validation.cjs pptx-api:/tmp/outdeck-v5-cleanup-validation.cjs >/dev/null
docker cp /tmp/outdeck-v5-preview-media.json pptx-api:/tmp/outdeck-v5-preview-media.json >/dev/null
docker exec -u 0 pptx-api chown apiuser:nogroup /tmp/outdeck-v5-preview-media.json
if [ -f /tmp/outdeck-v5-previous-imported-assets.json ];then
 docker cp /tmp/outdeck-v5-previous-imported-assets.json pptx-api:/tmp/outdeck-v5-previous-imported-assets.json >/dev/null
 docker exec -u 0 pptx-api chown apiuser:nogroup /tmp/outdeck-v5-previous-imported-assets.json
fi
docker exec pptx-api node /tmp/outdeck-v5-cleanup-validation.cjs
docker cp pptx-api:/tmp/outdeck-v5-cleanup-summary.json /tmp/outdeck-v5-cleanup-summary.json >/dev/null
