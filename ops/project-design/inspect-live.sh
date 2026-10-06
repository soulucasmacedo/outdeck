set -Eeuo pipefail
python3 - <<'PY'
import json,subprocess
from pathlib import Path
job='f7f32a44-0820-426e-8eb7-050c67c65dc8'
query="SELECT d.data FROM execution_entity e JOIN execution_data d ON d.\"executionId\"=e.id WHERE e.\"workflowId\"='outdeckrefv5a1005' AND d.data LIKE '%"+job+"%' ORDER BY e.id DESC LIMIT 1"
pool=json.loads(subprocess.check_output(['docker','exec','postgres','psql','-U','admin','-d','n8n_db','-Atc',query],text=True));cache={}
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
data=expand(0)
context={}
for name in ['Resolver direção visual','Planejador de Narrativa','Preparar buscas Pexels','Buscar imagens Pexels','Juntar Pexels e roteiro','Juntar patterns Cloudinary','Juntar SVGs']:
 context[name]=[{'json':item['json']} for run in data['resultData']['runData'].get(name,[]) for branch in run.get('data',{}).get('main',[]) for item in branch or []]
destination=Path('/root/outdeck-release-20261006/project-design/private/live-context.json')
destination.write_text(json.dumps(context,ensure_ascii=False),encoding='utf-8');destination.chmod(0o600)
for name in ['Preparar buscas Pexels','Buscar imagens Pexels','Juntar Pexels e roteiro','Juntar patterns Cloudinary','Juntar SVGs']:
 for run in data.get('resultData',{}).get('runData',{}).get(name,[]):
  for branch in run.get('data',{}).get('main',[]):
   for item in branch or []:
    j=item.get('json',{});print(json.dumps({'node':name,'keys':list(j),'photos':len(j.get('photos',[])),'pexels_candidates':len(j.get('pexels_candidates',[])),'textures':len(j.get('cloudinary_texture_candidates',[])),'error_code':j.get('error') if isinstance(j.get('error'),str) and len(j['error'])<60 else None,'query':j.get('query'),'slide_index':j.get('slide_index'),'photo_alts':[{'id':p.get('id'),'alt':p.get('alt'),'width':p.get('width'),'height':p.get('height')} for p in j.get('photos',[])]},ensure_ascii=False))
PY
