const fs=require('node:fs');
const context=require('./execution.json'),workflow=require('./workflow.json')[0];
const brief=context['Normalizar Briefing'][0].json;
const run=(name,input)=>new Function('$input','$items','$',workflow.nodes.find(n=>n.name===name).parameters.jsCode)(
 {first:()=>({json:input}),all:()=>[{json:input}]},name=>context[name]??[],name=>({first:()=>({json:context[name]?.[0]?.json??brief})}))[0].json;
const composed=run('Compor slides - Regras editoriais OutDeck',context['Juntar SVGs'][0].json);
const refined=run('Refinar canvas - Contraste e integridade',composed);
context['Refinar canvas - Contraste e integridade']=[{json:refined}];
const validated=run('Validar presentation_spec',refined);
fs.writeFileSync(__dirname+'/replay-result.json',JSON.stringify(validated));
console.log(JSON.stringify({slides:validated.slides.map(s=>({title:s.title,elements:s.elements.length})),audit:refined.design_audit.canvas,photos:refined.design_audit.photos,texture:context['Juntar SVGs'][0].json.cloudinary_texture_candidates?.length,warnings:refined.design_audit.warnings}));
