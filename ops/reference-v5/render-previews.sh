set -Eeuo pipefail
mkdir -p /tmp/outdeck-v5-render-preview
tar -xf /tmp/outdeck-v5-previews.tar -C /tmp/outdeck-v5-render-preview
docker cp /tmp/outdeck-v5-render-preview outdeck-processor-reference-v4:/tmp/ >/dev/null
docker cp /tmp/outdeck-v5-render-previews.cjs outdeck-processor-reference-v4:/tmp/outdeck-v5-render-previews.cjs >/dev/null
docker exec -u 0 outdeck-processor-reference-v4 chown -R 1001:1001 /tmp/outdeck-v5-render-preview
docker exec outdeck-processor-reference-v4 node /tmp/outdeck-v5-render-previews.cjs
docker cp outdeck-processor-reference-v4:/tmp/outdeck-v5-render-preview/output /tmp/outdeck-v5-render-preview/ >/dev/null
tar -czf /tmp/outdeck-v5-rendered.tar.gz -C /tmp/outdeck-v5-render-preview/output .
printf 'preview_archive=ready\n'
