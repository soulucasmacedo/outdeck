set -Eeuo pipefail
release=/root/outdeck-release-20261005/palette-adaptation
test -s "$release/deploy.ok"
docker exec n8n n8n export:workflow --id=outdeckrefv5a1005 --output=/tmp/outdeck-palette-verified-20261005.json >/dev/null
docker cp n8n:/tmp/outdeck-palette-verified-20261005.json "$release/workflow-verified.json" >/dev/null
chmod 600 "$release/workflow-verified.json"
python3 - "$release" <<'PY'
import hashlib,json,sys
from pathlib import Path
release=Path(sys.argv[1])
before=json.loads((release/'workflow-before.json').read_text())[0]
after=json.loads((release/'workflow-verified.json').read_text())[0]
patch=json.loads((release/'code-patch.json').read_text())
nodes={n['name']:n for n in after['nodes']}
assert after['active'] and after['activeVersionId']==after['versionId']
for change in patch['changes']:
 assert hashlib.sha256(nodes[change['name']]['parameters']['jsCode'].encode()).hexdigest()==change['after_sha256']
for node in before['nodes']:
 old=json.loads(json.dumps(node));new=json.loads(json.dumps(nodes[node['name']]))
 if any(c['name']==node['name'] for c in patch['changes']):
  old['parameters'].pop('jsCode');new['parameters'].pop('jsCode')
 assert old==new,'Unexpected change outside palette code: '+node['name']
assert before['connections']==after['connections']
print(json.dumps({'active_workflow':'reference-v5','published_code_hashes':'matched','http_credentials_connections':'unchanged','backup':'available'}))
PY
printf 'v4_backup_workflow='
docker exec postgres psql -U admin -d n8n_db -Atc "SELECT count(*) FROM workflow_entity WHERE id='outdeckrefv4a1004' AND active=true"
printf 'v5_webhook='
docker exec postgres psql -U admin -d n8n_db -Atc "SELECT count(*) FROM webhook_entity WHERE \"workflowId\"='outdeckrefv5a1005'"
printf 'api_health='
curl --silent --show-error --fail http://127.0.0.1:8084/health
printf '\n'
curl --silent --show-error --fail https://outdeck.figueira.cloud/ | grep -oE 'assets/index-[A-Za-z0-9_-]+\.(js|css)'
printf 'processor_health='
docker inspect outdeck-processor-reference-v4 --format '{{.State.Health.Status}}'
