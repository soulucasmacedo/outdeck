set -Eeuo pipefail
umask 077
python3 - <<'PY'
import json,subprocess
job=subprocess.check_output(['docker','exec','pptx-api','node','-e',"console.log(JSON.parse(require('fs').readFileSync('/tmp/outdeck-project-design-live-20261006.json','utf8')).jobId)"],text=True).strip()
assert len(job)==36 and all(c in '0123456789abcdef-' for c in job)
query="SELECT e.id,e.status,e.\"startedAt\",e.\"stoppedAt\" FROM execution_entity e JOIN execution_data d ON d.\"executionId\"=e.id WHERE e.\"workflowId\"='outdeckrefv5a1005' AND d.data LIKE '%"+job+"%' ORDER BY e.id DESC LIMIT 1"
row=subprocess.check_output(['docker','exec','postgres','psql','-U','admin','-d','n8n_db','-Atc',query],text=True).strip()
print(json.dumps({'job':job,'execution':row}))
query="SELECT d.data FROM execution_entity e JOIN execution_data d ON d.\"executionId\"=e.id WHERE e.\"workflowId\"='outdeckrefv5a1005' AND d.data LIKE '%"+job+"%' ORDER BY e.id DESC LIMIT 1"
serialized=subprocess.check_output(['docker','exec','postgres','psql','-U','admin','-d','n8n_db','-Atc',query],text=True).strip()
if not serialized:raise SystemExit(0)
pool=json.loads(serialized);cache={}
def expand(i):
 if i in cache:return cache[i]
 value=pool[i]
 if not isinstance(value,(dict,list)):return value
 result={} if isinstance(value,dict) else [];cache[i]=result
 for k,v in value.items() if isinstance(value,dict) else enumerate(value):
  decoded=expand(int(v)) if isinstance(v,str) and v.isdecimal() else v
  if isinstance(result,dict):result[k]=decoded
  else:result.append(decoded)
 return result
data=expand(0);result=data.get('resultData',{});runs=result.get('runData',{})
print(json.dumps({'last_node':result.get('lastNodeExecuted'),'recorded_nodes':list(runs),'error_node':result.get('error',{}).get('node',{}).get('name')}))
for name in ['Conferir resposta Workers AI - Copy','Conferir resposta Workers AI - Revisão','Preparar revisão de copy']:
 for run in runs.get(name,[]):
  for branch in run.get('data',{}).get('main',[]):
   for item in branch or []:
    j=item.get('json',{});print(json.dumps({'node':name,'keys':list(j),'mode':j.get('mode'),'target_indices':j.get('target_indices'),'approved':j.get('approved'),'attempt':j.get('attempt'),'status_code':j.get('statusCode')}))
PY
