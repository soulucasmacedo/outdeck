set -Eeuo pipefail
docker exec pptx-api id
docker exec -u 0 pptx-api stat -c '%u %g %a %n' /tmp/outdeck-v5-preview-media.json /tmp/outdeck-reference-v5-live-generation.json /app/storage/generated/2b8c161c-c75b-465d-a1d5-fdd28be9463e
