set -Eeuo pipefail
python3 - <<'PY'
import json,subprocess
q="SELECT json_build_object('nodes',nodes,'connections',connections) FROM workflow_entity WHERE id='outdeckrefv5a1005'"
w=json.loads(subprocess.check_output(['docker','exec','postgres','psql','-U','admin','-d','n8n_db','-Atc',q],text=True))
names=['Workers AI - Copy e Storyboard','Workers AI - Revisar copy','Validar copy inicial','Preparar revisão de copy','Validar copy revisada','Status - FAILED']
for n in w['nodes']:
 if n['name'] in names or n['name'].startswith('Status - FAILED'):
  p=n['parameters']
  print(json.dumps({'name':n['name'],'type':n['type'],'onError':n.get('onError'),'options':p.get('options') if n['name'].startswith('Workers AI') else None,'jsCode':p.get('jsCode') if n['name'].startswith('Validar copy') else None,'callback':p.get('jsonBody') if n['name'].startswith('Status - FAILED') else None,'connections':w['connections'].get(n['name'])},ensure_ascii=False))
print(json.dumps({'node_types':[(n['name'],n['type']) for n in w['nodes']], 'connections':w['connections']},ensure_ascii=False))
PY
