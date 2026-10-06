set -Eeuo pipefail
python3 - <<'PY'
import json, re, subprocess
job='78b8957e-784a-48cd-b97b-4deae0620835'
query="SELECT json_build_object('id',e.id,'status',e.status,'data',d.data) FROM execution_entity e JOIN execution_data d ON d.\"executionId\"=e.id WHERE e.\"workflowId\"='outdeckrefv5a1005' AND d.data LIKE '%"+job+"%' ORDER BY e.id DESC LIMIT 1"
raw=subprocess.check_output(['docker','exec','postgres','psql','-U','admin','-d','n8n_db','-Atc',query],text=True)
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
data=expand(0);errors=[]
for name,runs in data.get('resultData',{}).get('runData',{}).items():
 for run in runs:
  candidates=[run.get('error')]
  for branch in run.get('data',{}).get('main',[]):
   for item in branch or []:
    payload=item.get('json',{});candidates.append(payload.get('error'))
  for error in candidates:
   if not error:continue
   if isinstance(error,str):error={'message':error}
   message=re.sub(r'Bearer\s+\S+','[redacted]',str(error.get('message','')),flags=re.I)
   message=re.sub(r'[A-Za-z0-9_+/=-]{24,}','[redacted]',message)
   description=re.sub(r'[A-Za-z0-9_+/=-]{24,}','[redacted]',str(error.get('description','')))
   code=re.sub(r'[A-Za-z0-9_+/=-]{24,}','[redacted]',str(error.get('code','')))
   errors.append({'node':name,'message':message[:250],'description':description[:350],'code':code[:700],'httpCode':error.get('status') or error.get('httpCode') or error.get('statusCode') or error.get('context',{}).get('httpCode')})
print(json.dumps({'executionId':record['id'],'status':record['status'],'errors':errors},ensure_ascii=False))
PY
