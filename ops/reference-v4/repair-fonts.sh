#!/usr/bin/env bash
set -Eeuo pipefail
release=/root/outdeck-release-20261004/reference-v4
active=$(docker exec postgres psql -U admin -d n8n_db -Atc "SELECT count(*) FROM execution_entity WHERE \"workflowId\"='outdeckrefv4a1004' AND status IN ('new','running','waiting')")
test "$active" = 0
docker build --pull=false -t outdeck-processor:reference-v4 "$release/processor" > "$release/build.log" 2>&1 || { tail -n 20 "$release/build.log"; exit 1; }
docker rm -f outdeck-processor-reference-v4 >/dev/null
docker run -d --name outdeck-processor-reference-v4 --restart unless-stopped --network studio-internal-net --memory=1200m --cpus=0.85 \
  -v pptx_storage:/data --env-file /root/outdeck-release-20261003/processor.env outdeck-processor:reference-v4 >/dev/null
for _ in $(seq 1 30); do
  if [ "$(docker inspect outdeck-processor-reference-v4 --format '{{.State.Health.Status}}')" = healthy ]; then break; fi
  sleep 2
done
test "$(docker inspect outdeck-processor-reference-v4 --format '{{.State.Health.Status}}')" = healthy
for font in Poppins Montserrat 'Barlow Condensed'; do
  matched=$(docker exec outdeck-processor-reference-v4 fc-match --format '%{family}' "$font")
  [[ "$matched" == *"$font"* ]]
  printf 'font=%s installed\n' "$font"
done
