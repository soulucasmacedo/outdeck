set -Eeuo pipefail
active=$(docker exec postgres psql -U admin -d n8n_db -Atc "SELECT count(*) FROM execution_entity WHERE status IN ('new','running','waiting')")
test "$active" = 0
release=/root/outdeck-release-20261005/reference-v5
cp -a "$release/workflow-v5.json" "$release/workflow-v5.initial.json"
cp /tmp/outdeck-reference-v5-final.json "$release/workflow-v5.json"
chmod 600 "$release/workflow-v5.json"
docker cp "$release/workflow-v5.json" n8n:/tmp/outdeck-reference-v5-workflow.json >/dev/null
docker exec -u 0 n8n chown node:node /tmp/outdeck-reference-v5-workflow.json
if ! docker exec n8n n8n import:workflow --input=/tmp/outdeck-reference-v5-workflow.json > "$release/import-final.log" 2>&1;then
  printf 'import_failed\n';grep -E 'Error|constraint|duplicate|Cannot|unique|failed' "$release/import-final.log" | cut -c 1-220 || true;exit 1
fi
if ! docker exec n8n n8n publish:workflow --id=outdeckrefv5a1005 > "$release/publish-final.log" 2>&1;then
  printf 'publish_failed\n';grep -E 'Error|constraint|duplicate|Cannot|unique|failed' "$release/publish-final.log" | cut -c 1-220 || true;exit 1
fi
docker restart n8n >/dev/null
registered=false
for _ in $(seq 1 30);do
 count=$(docker exec postgres psql -U admin -d n8n_db -Atc "SELECT count(*) FROM webhook_entity WHERE \"workflowId\"='outdeckrefv5a1005'")
 if curl --silent --fail http://127.0.0.1:5678/healthz >/dev/null&&[ "$count" -gt 0 ];then registered=true;break;fi;sleep 1
done
test "$registered" = true
printf 'workflow_v5_final=published old_v4=preserved\n'
