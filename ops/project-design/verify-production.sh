set -Eeuo pipefail
release=/root/outdeck-release-20261006/project-design
test -s "$release/deploy.ok"
test -s "$release/media-deploy.ok"
test -s "$release/private/workflow-deploy-before.json"
test -s "$release/private/workflow-refinement-verified.json"
test -s "$release/web-before/index.html"
docker inspect outdeck-processor-reference-v4 --format '{{.Name}} {{.Config.Image}} {{.State.Status}}'
test "$(docker inspect outdeck-processor-reference-v4 --format '{{.Config.Image}}')" = outdeck-processor:project-design-20261006
test "$(docker inspect outdeck-processor-before-project-design-20261006 --format '{{.State.Status}}')" = exited
test "$(docker inspect outdeck-processor-before-project-design-20261006 --format '{{.HostConfig.RestartPolicy.Name}}')" = no
printf 'api_health='
curl -fsS http://127.0.0.1:8084/health
printf '\nn8n_health='
curl -fsS http://127.0.0.1:5678/healthz
printf '\nprocessor_health='
docker exec outdeck-processor-reference-v4 node -e "fetch('http://127.0.0.1:5000/health').then(r=>{if(!r.ok)process.exit(1);return r.text()}).then(console.log)"
expected_js=$(cat "$release/deploy.ok")
live_index=$(curl -fsS https://outdeck.figueira.cloud/)
[[ "$live_index" == *"$expected_js"* ]]
printf 'frontend_asset_http='
curl -fsS --output /dev/null --write-out '%{http_code}\n' "https://outdeck.figueira.cloud/assets/$expected_js"
docker exec n8n n8n export:workflow --id=outdeckrefv5a1005 --output=/tmp/outdeck-project-health-verified.json >/dev/null
docker cp n8n:/tmp/outdeck-project-health-verified.json "$release/private/workflow-health-verified.json" >/dev/null
chmod 600 "$release/private/workflow-health-verified.json"
python3 - "$release" <<'PY'
import json,sys
from pathlib import Path
r=Path(sys.argv[1]);before=json.loads((r/'private/workflow-deploy-before.json').read_text())[0];after=json.loads((r/'private/workflow-health-verified.json').read_text())[0];published=json.loads((r/'private/workflow-refinement-verified.json').read_text())[0]
assert after['nodes']==published['nodes'] and after['connections']==published['connections']
allowed={'Normalizar Briefing','Preparar contrato de copy','Validar copy inicial','Preparar revisão de copy','Validar copy revisada','Resolver direção visual','Compor slides - Regras editoriais OutDeck','Refinar canvas - Contraste e integridade','Conferir canvas final'}
after_nodes={n['name']:n for n in after['nodes']};preserved=0
for n in before['nodes']:
 if n['name'] not in allowed:
  assert n==after_nodes[n['name']];preserved+=1
assert before['connections']==after['connections']
assert after['active'] and after['activeVersionId']==after['versionId']
print(json.dumps({'unchanged_nodes':preserved,'connections':'preserved','active_version':'matched','backup':'available'}))
PY
