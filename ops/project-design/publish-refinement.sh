set -Eeuo pipefail
umask 077
release=/root/outdeck-release-20261006/project-design
test -s "$release/media-deploy.ok"
test ! -e "$release/refinement-deploy.ok"
test -s /tmp/outdeck-project-code-refinement-20261006.json
active=$(docker exec postgres psql -U admin -d n8n_db -Atc "SELECT count(*) FROM execution_entity WHERE status IN ('new','running','waiting')")
test "$active" = 0
active_api=$(docker exec postgres psql -U admin -d pptx_studio -Atc "SELECT count(*) FROM jobs WHERE status IN ('QUEUED','DISPATCHED','GENERATING_OUTLINE','EXPANDING_SLIDES','WAITING_FOR_ASSETS','RENDERING_PPTX','GENERATING_PREVIEWS','PERSISTING_RESULTS','RETRYING')")
test "$active_api" = 0
docker exec n8n n8n export:workflow --id=outdeckrefv5a1005 --output=/tmp/outdeck-project-refinement-before.json >/dev/null
docker cp n8n:/tmp/outdeck-project-refinement-before.json "$release/private/workflow-refinement-before.json" >/dev/null
chmod 600 "$release/private/workflow-refinement-before.json"
node /tmp/outdeck-project-patch-refinement-20261006.cjs "$release/private/workflow-refinement-before.json" /tmp/outdeck-project-code-refinement-20261006.json "$release/private/workflow-refinement-after.json"
changed=false
rollback(){
 local failure=$?;trap - ERR;set +e
 if [ "$changed" = true ];then
  docker cp "$release/private/workflow-refinement-before.json" n8n:/tmp/outdeck-project-refinement-rollback.json >/dev/null
  docker exec -u 0 n8n chown node:node /tmp/outdeck-project-refinement-rollback.json
  docker exec n8n n8n import:workflow --input=/tmp/outdeck-project-refinement-rollback.json > "$release/refinement-rollback.log" 2>&1
  docker exec n8n n8n publish:workflow --id=outdeckrefv5a1005 >> "$release/refinement-rollback.log" 2>&1
  docker restart n8n >/dev/null
 fi
 exit "$failure"
}
trap rollback ERR
docker cp "$release/private/workflow-refinement-after.json" n8n:/tmp/outdeck-project-refinement-after.json >/dev/null
docker exec -u 0 n8n chown node:node /tmp/outdeck-project-refinement-after.json
changed=true
docker exec n8n n8n import:workflow --input=/tmp/outdeck-project-refinement-after.json > "$release/refinement-import.log" 2>&1
docker exec n8n n8n publish:workflow --id=outdeckrefv5a1005 > "$release/refinement-publish.log" 2>&1
docker restart n8n >/dev/null
healthy=false
for _ in $(seq 1 45);do
 if curl -fsS http://127.0.0.1:5678/healthz >/dev/null 2>&1 && [ "$(docker exec postgres psql -U admin -d n8n_db -Atc "SELECT count(*) FROM webhook_entity WHERE \"workflowId\"='outdeckrefv5a1005'")" -gt 0 ];then healthy=true;break;fi;sleep 1
done
test "$healthy" = true
docker exec n8n n8n export:workflow --id=outdeckrefv5a1005 --output=/tmp/outdeck-project-refinement-verified.json >/dev/null
docker cp n8n:/tmp/outdeck-project-refinement-verified.json "$release/private/workflow-refinement-verified.json" >/dev/null
chmod 600 "$release/private/workflow-refinement-verified.json"
python3 - "$release" <<'PY'
import json,sys
from pathlib import Path
r=Path(sys.argv[1]);expected=json.loads((r/'private/workflow-refinement-after.json').read_text())[0];actual=json.loads((r/'private/workflow-refinement-verified.json').read_text())[0]
assert actual['active'] and actual['activeVersionId']==actual['versionId']
assert actual['nodes']==expected['nodes'] and actual['connections']==expected['connections']
print(json.dumps({'published_refinement':'matched','workflow_nodes':len(actual['nodes']),'connections':'preserved'}))
PY
trap - ERR
printf 'published\n' > "$release/refinement-deploy.ok"
