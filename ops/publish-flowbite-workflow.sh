#!/usr/bin/env bash
set -Eeuo pipefail

workflow_id=2QaYJOqfyK2WY58Q
release=/root/outdeck-release-20261003/svg-catalog
ops=/tmp/outdeck-svg-catalog-ops
run_id=$(date -u +%Y%m%dT%H%M%SZ)
before_host="$release/workflow-before-flowbite-$run_id.json"
before_container="$ops/workflow-before-flowbite-$run_id.json"
updated_container="$ops/workflow-flowbite-updated-$run_id.json"
updated_host="$release/workflow-flowbite-updated-$run_id.json"
workflow_changed=false

test -s "$release/patch-n8n-svg-catalog.mjs"
test -s "$release/presentation-spec-validator.js.txt"
test ! -e "$before_host"
docker exec n8n mkdir -p "$ops"
docker exec n8n n8n export:workflow --id="$workflow_id" --output="$before_container"
docker cp "n8n:$before_container" "$before_host" >/dev/null
docker cp "$release/patch-n8n-svg-catalog.mjs" "n8n:$ops/patch-n8n-svg-catalog.mjs" >/dev/null
docker cp "$release/presentation-spec-validator.js.txt" "n8n:$ops/presentation-spec-validator.js.txt" >/dev/null
docker exec n8n node "$ops/patch-n8n-svg-catalog.mjs" "$before_container" "$updated_container"
docker cp "n8n:$updated_container" "$updated_host" >/dev/null
docker cp "$updated_host" "n8n:$updated_container" >/dev/null

rollback() {
  status=$?
  trap - ERR
  set +e
  if [ "$workflow_changed" = true ]; then
    docker cp "$before_host" "n8n:$ops/workflow-flowbite-restore.json" >/dev/null
    docker exec n8n n8n import:workflow --input="$ops/workflow-flowbite-restore.json" >/dev/null
    docker exec n8n n8n publish:workflow --id="$workflow_id" >/dev/null
    docker restart n8n >/dev/null
    for _ in $(seq 1 45); do
      curl --silent --fail --output /dev/null http://127.0.0.1:5678/healthz && break
      sleep 2
    done
  fi
  exit "$status"
}
trap rollback ERR

workflow_changed=true
docker exec n8n n8n import:workflow --input="$updated_container"
docker exec n8n n8n publish:workflow --id="$workflow_id"
docker restart n8n >/dev/null

healthy=false
for _ in $(seq 1 45); do
  if curl --silent --show-error --fail --output /dev/null http://127.0.0.1:5678/healthz; then healthy=true; break; fi
  sleep 2
done
if [ "$healthy" != true ]; then
  printf 'n8n failed health check after workflow update\n' >&2
  false
fi

after_container="$ops/workflow-after-flowbite-$run_id.json"
docker exec n8n n8n export:workflow --id="$workflow_id" --output="$after_container" >/dev/null
docker exec n8n node -e 'const raw=require(process.argv[1]);const w=Array.isArray(raw)?raw.find(x=>x.id==="2QaYJOqfyK2WY58Q")??raw[0]:raw;const names=w.nodes.map(n=>n.name);const required=["Preparar buscas SVG","Buscar SVGs","Juntar SVGs"];if(required.some(n=>!names.includes(n)))process.exit(1);const join=w.nodes.find(n=>n.name==="Juntar SVGs");if(!String(join.parameters.jsCode).includes("flowbite"))process.exit(1);console.log(JSON.stringify({workflow:w.name,svgNodes:required,flowbiteCandidatesEnabled:true}))' "$after_container"

trap - ERR
printf 'workflow=published id=%s backup=%s\n' "$workflow_id" "$before_host"
