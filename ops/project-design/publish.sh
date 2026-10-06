set -Eeuo pipefail
umask 077
release=/root/outdeck-release-20261006/project-design
webroot=/var/www/outdeck
processor=outdeck-processor-reference-v4
previous=outdeck-processor-before-project-design-20261006
test -d "$release/private"
test ! -e "$release/deploy.ok"
test -s /tmp/outdeck-project-code-20261006.json
test -s /tmp/outdeck-project-web-20261006.tar
test -s /tmp/outdeck-project-patch-20261006.cjs
test -z "$(docker ps -a --filter name=^/${previous}$ --format '{{.Names}}')"
docker image inspect outdeck-processor:project-design-20261006 >/dev/null
active=$(docker exec postgres psql -U admin -d n8n_db -Atc "SELECT count(*) FROM execution_entity WHERE status IN ('new','running','waiting')")
test "$active" = 0
active_api=$(docker exec postgres psql -U admin -d pptx_studio -Atc "SELECT count(*) FROM jobs WHERE status IN ('QUEUED','DISPATCHED','GENERATING_OUTLINE','EXPANDING_SLIDES','WAITING_FOR_ASSETS','RENDERING_PPTX','GENERATING_PREVIEWS','PERSISTING_RESULTS','RETRYING')")
test "$active_api" = 0
mkdir -p "$release/web-stage"
tar -xf /tmp/outdeck-project-web-20261006.tar -C "$release/web-stage"
test -s "$release/web-stage/index.html"
# Use an export taken immediately before publication, preserving any intervening edits.
docker exec n8n n8n export:workflow --id=outdeckrefv5a1005 --output=/tmp/outdeck-project-deploy-before-20261006.json >/dev/null
docker cp n8n:/tmp/outdeck-project-deploy-before-20261006.json "$release/private/workflow-deploy-before.json" >/dev/null
chmod 600 "$release/private/workflow-deploy-before.json"
python3 - "$release" /tmp/outdeck-project-code-20261006.json <<'PY'
import json,sys
from pathlib import Path
r=Path(sys.argv[1]);names=json.loads(Path(sys.argv[2]).read_text())['code_nodes']
old=json.loads((r/'private/workflow-before.json').read_text())[0]
new=json.loads((r/'private/workflow-deploy-before.json').read_text())[0]
old_nodes={n['name']:n for n in old['nodes']};new_nodes={n['name']:n for n in new['nodes']}
for name in names:
 assert old_nodes[name]['parameters']['jsCode']==new_nodes[name]['parameters']['jsCode'], 'Production code changed during validation: '+name
print('reviewed_code_baseline=matched')
PY
node /tmp/outdeck-project-patch-20261006.cjs "$release/private/workflow-deploy-before.json" /tmp/outdeck-project-code-20261006.json "$release/private/workflow-deploy-after.json"
cp -a "$webroot" "$release/web-before"
workflow_changed=false
processor_changed=false
web_changed=false
rollback() {
 local failure=$?
 trap - ERR
 set +e
 if [ "$web_changed" = true ];then cp -a "$release/web-before/." "$webroot/";fi
 if [ "$processor_changed" = true ];then
  docker rm -f "$processor" >/dev/null 2>&1
  docker rename "$previous" "$processor"
  docker network connect studio-internal-net "$processor"
  docker update --restart unless-stopped "$processor" >/dev/null
  docker start "$processor" >/dev/null
 fi
 if [ "$workflow_changed" = true ];then
  docker cp "$release/private/workflow-deploy-before.json" n8n:/tmp/outdeck-project-rollback-20261006.json >/dev/null
  docker exec -u 0 n8n chown node:node /tmp/outdeck-project-rollback-20261006.json
  docker exec n8n n8n import:workflow --input=/tmp/outdeck-project-rollback-20261006.json > "$release/rollback.log" 2>&1
  docker exec n8n n8n publish:workflow --id=outdeckrefv5a1005 >> "$release/rollback.log" 2>&1
  docker restart n8n >/dev/null
 fi
 printf 'Publication failed; previous services restored. See private rollback log.\n' >&2
 exit "$failure"
}
trap rollback ERR
docker stop "$processor" >/dev/null
if ! docker rename "$processor" "$previous";then docker start "$processor" >/dev/null;exit 1;fi
processor_changed=true
docker network disconnect studio-internal-net "$previous"
docker update --restart no "$previous" >/dev/null
docker run -d --name "$processor" --restart unless-stopped --network studio-internal-net --env-file "$release/private/processor.env" --mount type=volume,source=pptx_storage,target=/data outdeck-processor:project-design-20261006 >/dev/null
healthy=false
for _ in $(seq 1 30);do
 if docker exec "$processor" node -e "fetch('http://127.0.0.1:5000/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))";then healthy=true;break;fi;sleep 1
done
test "$healthy" = true
docker cp "$release/private/workflow-deploy-after.json" n8n:/tmp/outdeck-project-workflow-after-20261006.json >/dev/null
docker exec -u 0 n8n chown node:node /tmp/outdeck-project-workflow-after-20261006.json
workflow_changed=true
docker exec n8n n8n import:workflow --input=/tmp/outdeck-project-workflow-after-20261006.json > "$release/import.log" 2>&1
docker exec n8n n8n publish:workflow --id=outdeckrefv5a1005 > "$release/publish.log" 2>&1
docker restart n8n >/dev/null
registered=false
for _ in $(seq 1 45);do
 count=$(docker exec postgres psql -U admin -d n8n_db -Atc "SELECT count(*) FROM webhook_entity WHERE \"workflowId\"='outdeckrefv5a1005'")
 if curl -fsS http://127.0.0.1:5678/healthz >/dev/null && [ "$count" -gt 0 ];then registered=true;break;fi;sleep 1
done
test "$registered" = true
web_changed=true
cp -a "$release/web-stage/." "$webroot/"
chmod -R a+rX "$webroot"
expected_js=$(basename "$release/web-stage"/assets/index-*.js)
live_index=$(curl -fsS https://outdeck.figueira.cloud/)
[[ "$live_index" == *"$expected_js"* ]]
curl -fsS --output /dev/null "https://outdeck.figueira.cloud/assets/$expected_js"
curl -fsS http://127.0.0.1:8084/health
docker exec n8n n8n export:workflow --id=outdeckrefv5a1005 --output=/tmp/outdeck-project-workflow-verified-20261006.json >/dev/null
docker cp n8n:/tmp/outdeck-project-workflow-verified-20261006.json "$release/private/workflow-verified.json" >/dev/null
chmod 600 "$release/private/workflow-verified.json"
python3 - "$release" <<'PY'
import json,sys
from pathlib import Path
r=Path(sys.argv[1]);expected=json.loads((r/'private/workflow-deploy-after.json').read_text())[0];actual=json.loads((r/'private/workflow-verified.json').read_text())[0]
assert actual['active'] and actual['activeVersionId']==actual['versionId']
assert actual['nodes']==expected['nodes'] and actual['connections']==expected['connections']
print(json.dumps({'published_nodes_and_connections':'matched','workflow_nodes':len(actual['nodes'])}))
PY
trap - ERR
printf '%s\n' "$expected_js" > "$release/deploy.ok"
printf 'project_design=published frontend=%s backup=%s\n' "$expected_js" "$release"
