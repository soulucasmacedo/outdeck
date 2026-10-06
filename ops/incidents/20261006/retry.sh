set -Eeuo pipefail
docker cp /tmp/outdeck-retry-presentation-20261006.cjs pptx-api:/tmp/outdeck-retry-presentation-20261006.cjs >/dev/null
docker exec pptx-api node /tmp/outdeck-retry-presentation-20261006.cjs --start
