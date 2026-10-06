set -Eeuo pipefail
test -s /root/outdeck-release-20261006/project-design/deploy.ok
docker cp /tmp/outdeck-project-live-20261006.cjs pptx-api:/tmp/outdeck-project-live-20261006.cjs >/dev/null
docker exec -u 0 pptx-api chown 1001:65534 /tmp/outdeck-project-live-20261006.cjs
docker exec pptx-api node /tmp/outdeck-project-live-20261006.cjs --start
