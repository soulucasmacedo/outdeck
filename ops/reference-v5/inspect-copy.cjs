const fs=require('node:fs'),path=require('node:path');
const pool=JSON.parse(fs.readFileSync(path.join(__dirname,'private/latest-execution.json'),'utf8')),cache=new Map();
function expand(i){if(cache.has(i))return cache.get(i);const value=pool[i];if(!value||typeof value!=='object')return value;const out=Array.isArray(value)?[]:{};cache.set(i,out);for(const [k,v]of Object.entries(value))out[k]=typeof v==='string'?expand(Number(v)):v;return out;}
const data=expand(0),runs=data.resultData.runData;
const first=name=>runs[name]?.[0]?.data?.main?.[0]?.[0]?.json;
const funcs=new Function(fs.readFileSync(path.join(__dirname,'copy-json.js'),'utf8')+'\n'+fs.readFileSync(path.join(__dirname,'copy-validation.js'),'utf8')+';return {decodeCopyJson,copyResponseContent,inspectCopy}')();
const brief=first('Normalizar Briefing');
for(const name of ['Workers AI - Copy e Storyboard','Preparar revisão de copy','Workers AI - Revisar copy']){
 const raw=first(name);if(!raw)continue;
 if(name==='Preparar revisão de copy'){console.log(JSON.stringify({node:name,mode:raw.mode,targets:raw.target_indices,diagnostics:raw.user_brief.slides_to_correct?.map(s=>s.validation)}));continue;}
 const plan=funcs.decodeCopyJson(funcs.copyResponseContent(raw)),issues=funcs.inspectCopy(plan,brief).issues;
 console.log(JSON.stringify({node:name,direction:plan.design_direction,issues,slides:plan.slides_outline?.map(s=>({index:s.slide_index,role:s.role,body_words:String(s.body_copy??'').split(/\s+/).length,body_length:String(s.body_copy??'').length,body:s.body_copy,points:s.key_points}))}));
}
const composed=first('Conferir canvas final');if(composed)fs.writeFileSync(path.join(__dirname,'private/live-canvas.json'),JSON.stringify(composed));
for(const [name,value]of Object.entries(runs))if(value[0].error)console.log(JSON.stringify({node:name,error:value[0].error.message}));
