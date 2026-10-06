set -Eeuo pipefail
umask 077
release=/root/outdeck-release-20261006/workers-ai-recovery
test ! -e "$release"
active=$(docker exec postgres psql -U admin -d n8n_db -Atc "SELECT count(*) FROM execution_entity WHERE status IN ('new','running','waiting')")
test "$active" = 0
active_api=$(docker exec postgres psql -U admin -d pptx_studio -Atc "SELECT count(*) FROM jobs WHERE status IN ('QUEUED','DISPATCHED','GENERATING_OUTLINE','EXPANDING_SLIDES','WAITING_FOR_ASSETS','RENDERING_PPTX','GENERATING_PREVIEWS','PERSISTING_RESULTS','RETRYING')")
test "$active_api" = 0
mkdir -p "$release"
cp /tmp/outdeck-provider-response-20261006.js "$release/provider-response.js"
cp /tmp/outdeck-patch-provider-20261006.py "$release/patch-workflow.py"
docker exec n8n n8n export:workflow --id=outdeckrefv5a1005 --output=/tmp/outdeck-provider-before-20261006.json >/dev/null
docker cp n8n:/tmp/outdeck-provider-before-20261006.json "$release/workflow-before.json" >/dev/null
python3 "$release/patch-workflow.py" "$release"
docker cp "$release/workflow-after.json" n8n:/tmp/outdeck-provider-after-20261006.json >/dev/null
docker exec -u 0 n8n chown node:node /tmp/outdeck-provider-after-20261006.json
rollback() {
 docker cp "$release/workflow-before.json" n8n:/tmp/outdeck-provider-rollback-20261006.json >/dev/null
 docker exec -u 0 n8n chown node:node /tmp/outdeck-provider-rollback-20261006.json
 docker exec n8n n8n import:workflow --input=/tmp/outdeck-provider-rollback-20261006.json > "$release/rollback.log" 2>&1
 docker exec n8n n8n publish:workflow --id=outdeckrefv5a1005 >> "$release/rollback.log" 2>&1
 docker restart n8n >/dev/null
 printf 'Previous workflow restored\n' >&2
}
trap rollback ERR
docker exec n8n n8n import:workflow --input=/tmp/outdeck-provider-after-20261006.json > "$release/import.log" 2>&1
docker exec n8n n8n publish:workflow --id=outdeckrefv5a1005 > "$release/publish.log" 2>&1
docker restart n8n >/dev/null
registered=false
for _ in $(seq 1 45);do
 count=$(docker exec postgres psql -U admin -d n8n_db -Atc "SELECT count(*) FROM webhook_entity WHERE \"workflowId\"='outdeckrefv5a1005'")
 if curl --silent --fail http://127.0.0.1:5678/healthz >/dev/null && [ "$count" -gt 0 ];then registered=true;break;fi;sleep 1
done
test "$registered" = true
trap - ERR
printf 'workers_ai_recovery=published backup=%s\n' "$release"
