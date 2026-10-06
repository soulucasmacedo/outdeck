set -Eeuo pipefail
python3 - <<'PY'
import json,re,subprocess
job='bfcc8ce1-b170-4326-ae5a-9363caa3ada4'
query="SELECT json_build_object('id',e.id,'status',e.status,'data',d.data) FROM execution_entity e JOIN execution_data d ON d.\"executionId\"=e.id WHERE e.\"workflowId\"='outdeckrefv5a1005' AND d.data LIKE '%"+job+"%' ORDER BY e.id DESC LIMIT 1"
raw=subprocess.check_output(['docker','exec','postgres','psql','-U','admin','-d','n8n_db','-Atc',query],text=True).strip()
if not raw:print('execution_not_saved_yet');raise SystemExit()
record=json.loads(raw);pool=json.loads(record['data']);cache={}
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
safe=lambda value:re.sub(r'[A-Za-z0-9_+/=-]{24,}','[redacted]',re.sub(r'Bearer\s+\S+','[redacted]',str(value),flags=re.I))[:700]
data=expand(0);summary=[]
for name,runs in data.get('resultData',{}).get('runData',{}).items():
 info={'node':name,'runs':len(runs)}
 errors=[];responses=[]
 for run in runs:
  items=[item.get('json',{}) for branch in run.get('data',{}).get('main',[]) for item in branch or []]
  for error in [run.get('error')]+[item.get('error') for item in items]:
   if error:errors.append(safe(error.get('message','') if isinstance(error,dict) else error))
  if name.startswith('Workers AI'):
   for item in items:
    body=item.get('body',{})
    if isinstance(body,str):
     try:body=json.loads(body)
     except:body={}
    responses.append({'status':item.get('statusCode'),'provider_errors':[{'code':e.get('code'),'message':safe(e.get('message',''))} for e in body.get('errors',[]) if isinstance(e,dict)]})
 if errors:info['errors']=errors
 if responses:info['responses']=responses
 summary.append(info)
print(json.dumps({'executionId':record['id'],'status':record['status'],'lastNode':data.get('resultData',{}).get('lastNodeExecuted'),'nodes':summary},ensure_ascii=False))
PY
