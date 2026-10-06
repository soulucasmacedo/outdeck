set -Eeuo pipefail
test -s /root/outdeck-release-20261006/project-design/refinement-deploy.ok
docker cp /tmp/outdeck-project-retry-final-20261006.cjs pptx-api:/tmp/outdeck-project-retry-final-20261006.cjs >/dev/null
docker exec -u 0 pptx-api chown 1001:65534 /tmp/outdeck-project-retry-final-20261006.cjs
docker exec pptx-api node /tmp/outdeck-project-retry-final-20261006.cjs --final
