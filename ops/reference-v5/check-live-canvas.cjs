const fs=require('node:fs'),path=require('node:path');
const root=__dirname,pool=JSON.parse(fs.readFileSync(path.join(root,'private/latest-execution.json'),'utf8')),cache=new Map();
function expand(i){if(cache.has(i))return cache.get(i);const v=pool[i];if(!v||typeof v!=='object')return v;const out=Array.isArray(v)?[]:{};cache.set(i,out);for(const[k,x]of Object.entries(v))out[k]=typeof x==='string'?expand(Number(x)):x;return out;}
const runs=expand(0).resultData.runData,context=Object.fromEntries(Object.entries(runs).map(([name,values])=>[name,values[0].data?.main?.[0]??[]]));
const workflow=JSON.parse(fs.readFileSync(path.join(root,'private/workflow-v5.json'),'utf8'))[0];
const families=JSON.parse(fs.readFileSync(path.join(root,'families.json'),'utf8'));
const {applyPalette}=new Function(fs.readFileSync(path.join(root,'palette.js'),'utf8')+';return {applyPalette};')();
const original=context['Resolver direção visual'][0].json;
const run=(name,input)=>new Function('$input','$items','$',workflow.nodes.find(n=>n.name===name).parameters.jsCode)({first:()=>({json:input})},name=>context[name]??[],name=>({first:()=>context[name]?.[0]}))[0].json;
for(const family of ['brutal_editorial','creator_portfolio','rounded_brand']){
 context['Resolver direção visual']=[{json:{...original,design_family:family,reference_family:applyPalette(families[family],original.brand_palette)}}];
 let result=run('Compor slides - Regras editoriais OutDeck',{});result=run('Refinar canvas - Contraste e integridade',result);context['Refinar canvas - Contraste e integridade']=[{json:result}];result=run('Validar presentation_spec',result);result=run('Conferir canvas final',result);
 const agenda=result.slides.find(s=>s.render_metadata.source_role==='contents');
 console.log(JSON.stringify({family,slides:result.slides.length,agendaTitles:agenda.elements.filter(e=>e.id.startsWith('agenda-title-')||e.id.startsWith('contents-label-')).length,canvas:result.design_audit.canvas}));
 if(family==='rounded_brand')fs.writeFileSync(path.join(root,'private/refined-canvas.json'),JSON.stringify(result));
}
