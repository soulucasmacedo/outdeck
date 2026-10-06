#!/usr/bin/env bash
set -Eeuo pipefail
release=/root/outdeck-release-20261004/reference-v4
umask 077
mkdir -p "$release"
tar -xzf /tmp/outdeck-reference-v4.tar.gz -C "$release"
fontdir="$release/processor/assets/fonts"
fetch_font() { curl --fail --silent --show-error --retry 2 --max-time 60 "$1" -o "$fontdir/$2"; }
base=https://raw.githubusercontent.com/google/fonts/main/ofl
fetch_font "$base/poppins/Poppins-Regular.ttf" Poppins-Regular.ttf
fetch_font "$base/poppins/Poppins-Bold.ttf" Poppins-Bold.ttf
fetch_font "$base/poppins/OFL.txt" OFL-Poppins.txt
fetch_font "$base/montserrat/Montserrat%5Bwght%5D.ttf" Montserrat-Variable.ttf
fetch_font "$base/montserrat/OFL.txt" OFL-Montserrat.txt
fetch_font "$base/barlowcondensed/BarlowCondensed-Regular.ttf" BarlowCondensed-Regular.ttf
fetch_font "$base/barlowcondensed/BarlowCondensed-Bold.ttf" BarlowCondensed-Bold.ttf
fetch_font "$base/barlowcondensed/OFL.txt" OFL-BarlowCondensed.txt
if ! docker container inspect outdeck-processor-reference-v4 >/dev/null 2>&1; then
  docker build --pull=false -t outdeck-processor:reference-v4 "$release/processor" > "$release/build.log" 2>&1 || { tail -n 35 "$release/build.log"; exit 1; }
  docker run -d --name outdeck-processor-reference-v4 --restart unless-stopped --network studio-internal-net --memory=1200m --cpus=0.85 \
    -v pptx_storage:/data --env-file /root/outdeck-release-20261003/processor.env outdeck-processor:reference-v4 >/dev/null
fi
healthy=false
for _ in $(seq 1 30); do
  if [ "$(docker inspect outdeck-processor-reference-v4 --format '{{.State.Health.Status}}')" = healthy ]; then healthy=true; break; fi
  sleep 2
done
test "$healthy" = true
for font in Poppins Montserrat 'Barlow Condensed'; do
  matched=$(docker exec outdeck-processor-reference-v4 fc-match --format '%{family}' "$font")
  if [[ "$matched" != *"$font"* ]]; then printf 'Font mismatch: %s\n' "$font"; exit 1; fi
  printf 'font=%s installed\n' "$font"
done
printf 'renderer=healthy baseline_processor=unchanged\n'
active_count=$(docker exec postgres psql -U admin -d n8n_db -Atc "SELECT count(*) FROM execution_entity WHERE status IN ('new','running','waiting')")
if [ "$active_count" != 0 ]; then printf 'Workflow import deferred: executions active=%s\n' "$active_count"; exit 2; fi
# Store immutable baseline with private permissions. This export contains internal header credentials.
if [ ! -f "$release/workflow-backup-immutable.json" ]; then
  cp /tmp/outdeck-editorial-before-v4.json "$release/workflow-backup-immutable.json"
  chmod 600 "$release/workflow-backup-immutable.json"
fi
docker cp "$release/workflow.json" n8n:/tmp/outdeck-reference-v4-workflow.json >/dev/null
docker exec n8n n8n import:workflow --input=/tmp/outdeck-reference-v4-workflow.json >/dev/null
docker exec n8n n8n publish:workflow --id=outdeckrefv4a1004 >/dev/null
docker restart n8n >/dev/null
for _ in $(seq 1 30); do curl --silent --fail http://127.0.0.1:5678/healthz >/dev/null && break; sleep 2; done
curl --silent --fail http://127.0.0.1:5678/healthz >/dev/null
docker exec postgres psql -U admin -d n8n_db -Atc "SELECT id || ' ' || active::text FROM workflow_entity WHERE id IN ('74ecb7f88caa4952','2QaYJOqfyK2WY58Q','outdeckrefv4a1004') ORDER BY id"
printf 'new_workflow=published old_workflows=preserved webhook=pptx-generate-reference-v4\n'
