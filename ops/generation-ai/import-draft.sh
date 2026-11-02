#!/usr/bin/env bash
# Imports one reviewed OutDeck draft; publication happens through the existing n8n UI.
set -Eeuo pipefail
test "${1:-}" = --apply-production
test "$#" -eq 1
R=/root/outdeck-release-20261031/generation-ai-20261101
test "$(realpath "$R")" = /root/outdeck-release-20261031/generation-ai-20261101
exec 9>/run/lock/outdeck-generation-workflow.lock
flock -n 9
test ! -e "$R/workflow-draft-imported.txt"
python3 - "$R" <<'PY'
import json,pathlib,subprocess,sys,re
r=pathlib.Path(sys.argv[1])
before=json.loads((r/'private/workflow-before.json').read_text())[0]
after=json.loads((r/'private/workflow-generation-accounts.json').read_text())[0]
allowed={'Workers AI - Copy e Storyboard','Workers AI - Revisar copy','Conferir resposta Workers AI - Copy','Conferir resposta Workers AI - Revisão'}
assert before['id']==after['id']=='outdeckrefv5a1005'
assert before['connections']==after['connections'] and len(before['nodes'])==len(after['nodes'])
for node in before['nodes']:
 updated=next(n for n in after['nodes'] if n['id']==node['id'])
 if node['name'] not in allowed:assert node==updated
def sql(db,q):return subprocess.check_output(['docker','exec','postgres','psql','-U','admin','-d',db,'-Atc',q],text=True).strip()
assert sql('n8n_db',"SELECT \"versionId\" FROM workflow_entity WHERE id='outdeckrefv5a1005'")==before['versionId'],'Workflow changed after preparation'
assert sql('pptx_studio',"SELECT count(*) FROM jobs WHERE status NOT IN ('COMPLETED','FAILED','CANCELLED','TIMED_OUT')")=='0','Generation already active'
chat=dict(line.split('=',1) for line in pathlib.Path('/root/outdeck-release-20261031/api.env').read_text().splitlines() if '=' in line).get('WORKERS_AI_ACCOUNT_ID')
for node in after['nodes']:
 if node['name'].startswith('Workers AI - '):
  account=re.search(r'/accounts/([a-f0-9]{32})/',node['parameters']['url']).group(1)
  assert account!=chat and node['credentials']=={'cloudflareApi':{'id':'gENTDpNug4x6mTE0','name':'Cloudflare account 2'}}
print('reviewed_scope_four_nodes_and_separate_accounts')
PY
umask 077
docker exec postgres pg_dump -Fc -U admin -d n8n_db -t workflow_entity -t workflow_history -t workflow_publish_history -t shared_workflow > "$R/workflow-tables-before.dump"
docker exec -i postgres pg_restore -l < "$R/workflow-tables-before.dump" >/dev/null
docker cp "$R/private/workflow-generation-accounts.json" n8n:/tmp/outdeck-generation-accounts-reviewed.json
docker exec n8n n8n import:workflow --input=/tmp/outdeck-generation-accounts-reviewed.json > "$R/import-draft.log" 2>&1
docker exec postgres psql -X -v ON_ERROR_STOP=1 -U admin -d n8n_db -Atc \
  "SELECT id||' '||\"versionId\" FROM workflow_entity WHERE id='outdeckrefv5a1005' AND \"activeVersionId\" IS NULL" > "$R/workflow-draft-imported.txt"
test -s "$R/workflow-draft-imported.txt"
echo outdeck_draft_imported_publish_in_existing_n8n_session
