set -Eeuo pipefail
python3 - <<'PY'
import json,re,subprocess
job='827c96f1-007c-44a2-9f84-b716649e7d96'
q="SELECT d.data FROM execution_entity e JOIN execution_data d ON d.\"executionId\"=e.id WHERE e.\"workflowId\"='outdeckrefv5a1005' AND d.data LIKE '%"+job+"%' ORDER BY e.id DESC LIMIT 1"
pool=json.loads(subprocess.check_output(['docker','exec','postgres','psql','-U','admin','-d','n8n_db','-Atc',q],text=True));cache={}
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
def safe(value):
 value=re.sub(r'Bearer\s+\S+','[redacted]',str(value),flags=re.I)
 return re.sub(r'[A-Za-z0-9_+/=-]{24,}','[redacted]',value)[:1600]
def metadata(value,path='',depth=0,seen=None):
 if seen is None:seen=set()
 if depth>6 or not isinstance(value,(dict,list)) or id(value) in seen:return []
 seen.add(id(value));output=[]
 for k,v in value.items() if isinstance(value,dict) else enumerate(value):
  if str(k).lower() in ['headers','request','config','options','requestoptions','requestheaders','credentials']:continue
  p=path+'.'+str(k)
  if isinstance(v,(dict,list)):output.extend(metadata(v,p,depth+1,seen))
  elif str(k).lower() in ['message','description','code','status','statuscode','httpcode','body','response','data','reason','rawerrormessage']:output.append({'path':p,'value':safe(v)})
 return output
runs=expand(0).get('resultData',{}).get('runData',{})
for name in ['Workers AI - Copy e Storyboard','Workers AI - Revisar copy']:
 for run in runs.get(name,[]):
  errors=[run.get('error')]+[item.get('json',{}).get('error') for branch in run.get('data',{}).get('main',[]) for item in branch or []]
  for error in errors:
   if error:print(json.dumps({'node':name,'error_metadata':metadata(error)},ensure_ascii=False))
q="SELECT json_agg(json_build_object('name',n->>'name','model',regexp_replace(n->'parameters'->>'url','^.*?/ai/','/ai/'),'retryOnFail',n->'retryOnFail','maxTries',n->'maxTries','waitBetweenTries',n->'waitBetweenTries','body_expression',n->'parameters'->>'jsonBody','option_names',jsonb_object_keys(n->'parameters'->'options'))) FROM workflow_entity w CROSS JOIN LATERAL jsonb_array_elements(w.nodes::jsonb)n WHERE w.id='outdeckrefv5a1005' AND n->>'name' LIKE 'Workers AI%'"
# Avoid nested HTTP parameters and authorization fields; show only model and retry settings.
q="SELECT json_agg(json_build_object('name',n->>'name','model',regexp_replace(n->'parameters'->>'url','^.*?/ai/','/ai/'),'retryOnFail',n->'retryOnFail','maxTries',n->'maxTries','waitBetweenTries',n->'waitBetweenTries','body_expression',n->'parameters'->>'jsonBody')) FROM workflow_entity w CROSS JOIN LATERAL jsonb_array_elements(w.nodes::jsonb)n WHERE w.id='outdeckrefv5a1005' AND n->>'name' LIKE 'Workers AI%'"
nodes=json.loads(subprocess.check_output(['docker','exec','postgres','psql','-U','admin','-d','n8n_db','-Atc',q],text=True))
print(json.dumps({'current_provider_nodes':nodes},ensure_ascii=False))
q="SELECT json_build_object('status',status,'current_step',current_step,'error_message',error_message,'slide_count',input_payload->>'slideCount','created_at',created_at,'updated_at',updated_at) FROM jobs WHERE id='"+job+"'"
print(subprocess.check_output(['docker','exec','postgres','psql','-U','admin','-d','pptx_studio','-Atc',q],text=True).strip())
PY
