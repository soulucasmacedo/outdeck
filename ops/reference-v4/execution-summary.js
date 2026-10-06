const fs=require('node:fs');
const r=require('node:module').createRequire('/usr/local/lib/node_modules/n8n/package.json');
const data=r('flatted').parse(fs.readFileSync(0,'utf8').trim());
const runData=data.resultData.runData??{};
const safe=v=>String(v??'').replace(/Bearer\s+\S+/gi,'[redacted]').replace(/[0-9a-f]{40,}/gi,'[redacted]').slice(0,700);
for(const [name,runs] of Object.entries(runData))for(const run of runs){
  const errors=[];
  if(run.error)errors.push(safe(run.error.message));
  for(const items of run.data?.main??[])for(const item of items??[])if(item.json?.error)errors.push(safe(item.json.error.message??item.json.error));
  console.log(JSON.stringify({node:name,time:run.executionTime,errors}));
}
const chosen={};
const ai=runData['Workers AI - Copy e Storyboard']?.[0]?.data?.main?.[0]?.[0]?.json;
if(ai){const body=ai.body??ai;chosen.model_response={choices:body.choices,usage:body.usage};}
const reviewer=runData['Workers AI - Revisar copy']?.[0]?.data?.main?.[0]?.[0]?.json;
if(reviewer){const body=reviewer.body??reviewer;chosen.review_response={choices:body.choices,usage:body.usage};}
for(const name of ['Normalizar Briefing','Planejador de Narrativa','Preparar buscas Pexels','Buscar imagens Pexels','Juntar Pexels e roteiro','Juntar patterns Cloudinary','Juntar SVGs','Refinar canvas - Contraste e integridade','Aplicar assets Pexels']){
  const runs=runData[name];if(!runs)continue;
  chosen[name]=runs.flatMap(run=>run.data?.main?.[0]??[]).map(item=>({json:item.json}));
}
fs.writeFileSync('/tmp/reference-v4-safe-execution.json',JSON.stringify(chosen));
