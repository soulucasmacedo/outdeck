set -Eeuo pipefail
release=/root/outdeck-release-20261006/project-design
docker exec outdeck-processor-project-proof sh -c 'for pdf in /tmp/outdeck-project-design-proof/output/*/presentation.pdf;do pdftotext -raw "$pdf" "${pdf%.pdf}-text.txt";pdffonts "$pdf" > "${pdf%.pdf}-fonts.txt";done'
docker cp outdeck-processor-project-proof:/tmp/outdeck-project-design-proof/output/. "$release/proof/output/" >/dev/null
tar -czf /tmp/outdeck-project-rendered-20261006.tar.gz -C "$release/proof/output" .
