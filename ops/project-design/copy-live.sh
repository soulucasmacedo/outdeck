set -Eeuo pipefail
umask 077
release=/root/outdeck-release-20261006/project-design
docker cp /tmp/outdeck-project-copy-live-20261006.cjs pptx-api:/tmp/outdeck-project-copy-live-20261006.cjs >/dev/null
docker exec -u 0 pptx-api chown 1001:65534 /tmp/outdeck-project-copy-live-20261006.cjs
docker exec pptx-api node /tmp/outdeck-project-copy-live-20261006.cjs
mkdir -p "$release/live-evidence/live"
docker cp pptx-api:/tmp/outdeck-project-design-live-evidence/. "$release/live-evidence/live/" >/dev/null
docker exec -u 0 outdeck-processor-reference-v4 mkdir -p /tmp/outdeck-project-design-live-evidence
docker cp "$release/live-evidence/live/." outdeck-processor-reference-v4:/tmp/outdeck-project-design-live-evidence/ >/dev/null
docker exec -u 0 outdeck-processor-reference-v4 chown -R 1001:1001 /tmp/outdeck-project-design-live-evidence
docker exec outdeck-processor-reference-v4 sh -c 'pdftotext -raw /tmp/outdeck-project-design-live-evidence/presentation.pdf /tmp/outdeck-project-design-live-evidence/presentation-text.txt;pdffonts /tmp/outdeck-project-design-live-evidence/presentation.pdf > /tmp/outdeck-project-design-live-evidence/presentation-fonts.txt'
docker cp outdeck-processor-reference-v4:/tmp/outdeck-project-design-live-evidence/. "$release/live-evidence/live/" >/dev/null
tar -czf /tmp/outdeck-project-live-evidence-20261006.tar.gz -C "$release/live-evidence" .
