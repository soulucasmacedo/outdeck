set -Eeuo pipefail
release=/root/outdeck-release-20261006/workers-ai-recovery
docker exec n8n n8n export:workflow --id=outdeckrefv5a1005 --output=/tmp/outdeck-provider-verified-20261006.json >/dev/null
docker cp n8n:/tmp/outdeck-provider-verified-20261006.json "$release/workflow-verified.json" >/dev/null
chmod 600 "$release/workflow-verified.json"
python3 - "$release" <<'PY'
import json,subprocess,sys
from pathlib import Path
release=Path(sys.argv[1])
expected=json.loads((release/'workflow-after.json').read_text())[0]
actual=json.loads((release/'workflow-verified.json').read_text())[0]
assert actual['active'] and actual['activeVersionId']==actual['versionId']
assert actual['nodes']==expected['nodes'] and actual['connections']==expected['connections']
print(json.dumps({'published_nodes_and_connections':'matched','backup':'available','workflow_nodes':len(actual['nodes'])}))
q="SELECT json_build_object('status',j.status,'requested_slides',j.input_payload->>'slideCount','family',j.result_metadata->'manifest'->'theme_config'->>'resolved_design_family','palette_preserved',(j.input_payload->'themeConfig'->'brand_palette')::jsonb=(j.result_metadata->'manifest'->'theme_config'->'brand_palette')::jsonb,'revision_created',j.revision_id IS NOT NULL) FROM jobs j WHERE j.id='bfcc8ce1-b170-4326-ae5a-9363caa3ada4'"
summary=json.loads(subprocess.check_output(['docker','exec','postgres','psql','-U','admin','-d','pptx_studio','-Atc',q],text=True))
assert summary['status']=='COMPLETED' and summary['palette_preserved'] and summary['revision_created']
print(json.dumps({'recovered_presentation':summary}))
PY
printf 'api_health='
curl --silent --show-error --fail http://127.0.0.1:8084/health
printf '\n'
printf 'n8n_health='
curl --silent --show-error --fail http://127.0.0.1:5678/healthz
printf '\n'
printf 'dashboard_http='
curl --silent --show-error --fail --output /dev/null --write-out '%{http_code}\n' https://outdeck.figueira.cloud/
