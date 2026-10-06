set -Eeuo pipefail
umask 077
release=/root/outdeck-release-20261005/palette-adaptation
webroot=/var/www/outdeck
test ! -e "$release"
test -s /tmp/outdeck-palette-code-20261005.json
test -s /tmp/outdeck-palette-web-20261005.tar
active=$(docker exec postgres psql -U admin -d n8n_db -Atc "SELECT count(*) FROM execution_entity WHERE status IN ('new','running','waiting')")
test "$active" = 0
active_api=$(docker exec postgres psql -U admin -d pptx_studio -Atc "SELECT count(*) FROM jobs WHERE status IN ('QUEUED','DISPATCHED','GENERATING_OUTLINE','EXPANDING_SLIDES','WAITING_FOR_ASSETS','RENDERING_PPTX','GENERATING_PREVIEWS','PERSISTING_RESULTS','RETRYING')")
test "$active_api" = 0
mkdir -p "$release/web-stage"
tar -xf /tmp/outdeck-palette-web-20261005.tar -C "$release/web-stage"
docker exec n8n n8n export:workflow --id=outdeckrefv5a1005 --output=/tmp/outdeck-palette-workflow-before-20261005.json >/dev/null
docker cp n8n:/tmp/outdeck-palette-workflow-before-20261005.json "$release/workflow-before.json" >/dev/null
chmod 600 "$release/workflow-before.json"
python3 - "$release" <<'PY'
import hashlib,json,sys,uuid
from pathlib import Path
release=Path(sys.argv[1])
workflow=json.loads((release/'workflow-before.json').read_text())
patch=json.loads(Path('/tmp/outdeck-palette-code-20261005.json').read_text())
assert len(workflow)==1 and workflow[0]['id']==patch['workflow_id']
nodes={n['name']:n for n in workflow[0]['nodes']}
for change in patch['changes']:
    node=nodes[change['name']]
    current=node['parameters']['jsCode']
    assert hashlib.sha256(current.encode()).hexdigest()==change['before_sha256'], 'Changed production baseline: '+change['name']
    assert hashlib.sha256(change['jsCode'].encode()).hexdigest()==change['after_sha256']
    node['parameters']['jsCode']=change['jsCode']
workflow[0]['versionId']=str(uuid.uuid4())
for key in ['activeVersionId','activeVersion','triggerCount','shared','createdAt','updatedAt']:
    workflow[0].pop(key,None)
(release/'workflow-after.json').write_text(json.dumps(workflow,ensure_ascii=False))
(release/'code-patch.json').write_text(json.dumps(patch,ensure_ascii=False))
print('baseline_hashes=matched changed_code_nodes=5 http_and_credentials=preserved')
PY
cp -a "$webroot" "$release/web-before"
rollback() {
 cp -a "$release/web-before"/. "$webroot"/
 docker cp "$release/workflow-before.json" n8n:/tmp/outdeck-palette-rollback-20261005.json >/dev/null
 docker exec -u 0 n8n chown node:node /tmp/outdeck-palette-rollback-20261005.json
 docker exec n8n n8n import:workflow --input=/tmp/outdeck-palette-rollback-20261005.json > "$release/rollback.log" 2>&1
 docker exec n8n n8n publish:workflow --id=outdeckrefv5a1005 >> "$release/rollback.log" 2>&1
 docker restart n8n >/dev/null
 printf 'Previous workflow and frontend restored\n' >&2
}
trap rollback ERR
docker cp "$release/workflow-after.json" n8n:/tmp/outdeck-palette-workflow-after-20261005.json >/dev/null
docker exec -u 0 n8n chown node:node /tmp/outdeck-palette-workflow-after-20261005.json
docker exec n8n n8n import:workflow --input=/tmp/outdeck-palette-workflow-after-20261005.json > "$release/import.log" 2>&1
docker exec n8n n8n publish:workflow --id=outdeckrefv5a1005 > "$release/publish.log" 2>&1
docker restart n8n >/dev/null
registered=false
for _ in $(seq 1 45);do
 count=$(docker exec postgres psql -U admin -d n8n_db -Atc "SELECT count(*) FROM webhook_entity WHERE \"workflowId\"='outdeckrefv5a1005'")
 if curl --silent --fail http://127.0.0.1:5678/healthz >/dev/null && [ "$count" -gt 0 ];then registered=true;break;fi;sleep 1
done
test "$registered" = true
cp -a "$release/web-stage"/. "$webroot"/
chmod -R a+rX "$webroot"
expected_js=$(basename "$release/web-stage"/assets/index-*.js)
expected_css=$(basename "$release/web-stage"/assets/index-*.css)
live_index=$(curl --silent --show-error --fail https://outdeck.figueira.cloud/)
[[ "$live_index" == *"$expected_js"* ]]
[[ "$live_index" == *"$expected_css"* ]]
curl --silent --show-error --fail --output /dev/null "https://outdeck.figueira.cloud/assets/$expected_js"
curl --silent --show-error --fail http://127.0.0.1:8084/health
printf '\n'
trap - ERR
printf '%s\n' "$expected_js" > "$release/deploy.ok"
printf 'palette_workflow=published frontend=%s backup=%s\n' "$expected_js" "$release"
