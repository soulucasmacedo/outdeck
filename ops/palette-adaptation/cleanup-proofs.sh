set -Eeuo pipefail
test -s /root/outdeck-release-20261005/palette-adaptation/deploy.ok
docker cp /tmp/outdeck-palette-cleanup-20261005.cjs outdeck-processor-reference-v4:/tmp/outdeck-palette-cleanup-20261005.cjs >/dev/null
docker exec outdeck-processor-reference-v4 node /tmp/outdeck-palette-cleanup-20261005.cjs
printf 'own_proof_storage=cleaned\n'
