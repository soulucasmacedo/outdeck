set -Eeuo pipefail
release=/root/outdeck-release-20261006/project-design
tar -xf /tmp/outdeck-project-fixtures-20261006.tar -C "$release/proof"
docker cp "$release/proof/." outdeck-processor-project-proof:/tmp/outdeck-project-design-proof/ >/dev/null
docker exec -u 0 outdeck-processor-project-proof chown -R 1001:1001 /tmp/outdeck-project-design-proof
docker exec outdeck-processor-project-proof node /tmp/render-project-design.cjs
docker cp outdeck-processor-project-proof:/tmp/outdeck-project-design-proof/output/. "$release/proof/output/" >/dev/null
tar -czf /tmp/outdeck-project-rendered-20261006.tar.gz -C "$release/proof/output" .
