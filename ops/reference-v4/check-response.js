const e=require('./execution.json'),w=require('./workflow.json')[0];
const p=new Function('$input','$',w.nodes.find(n=>n.name==='Planejador de Narrativa').parameters.jsCode)({first:()=>({json:e.model_response})},()=>({first:()=>({json:e['Normalizar Briefing'][0].json})}));
console.log(JSON.stringify({slides:p[0].json.slides_outline.length,titles:p[0].json.slides_outline.map(s=>s.title_suggestion)}));
