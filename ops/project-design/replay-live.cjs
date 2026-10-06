// Regression against the public content and media of our own production validation job.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const context=JSON.parse(fs.readFileSync(path.join(__dirname,'private/live-context.json'),'utf8'));
const code=JSON.parse(fs.readFileSync(path.join(__dirname,'private/code-package.json'),'utf8')).code_nodes;
const before=JSON.parse(fs.readFileSync(path.join(__dirname,'private/workflow-before.json'),'utf8'))[0];
const run=(name,input)=>new Function('$input','$items','$',code[name]??before.nodes.find(n=>n.name===name).parameters.jsCode)({first:()=>({json:input})},name=>context[name]??[],name=>({first:()=>context[name]?.[0],item:context[name]?.[0]}))[0].json;
let result=run('Compor slides - Regras editoriais OutDeck',{});
result=run('Refinar canvas - Contraste e integridade',result);context['Refinar canvas - Contraste e integridade']=[{json:result}];
// The validator reads the normalized briefing.
context['Normalizar Briefing']=context['Resolver direção visual'];
result=run('Validar presentation_spec',result);result=run('Conferir canvas final',result);
assert.equal(result.slides.length,8);assert.ok(result.design_audit.photos.length>=2);assert.ok(result.slides[0].elements.some(e=>e.type==='image'));assert.ok(result.slides[4].elements.some(e=>e.type==='image'));
assert.equal(result.design_audit.canvas.text_overlap,'passed');
const plan=context['Planejador de Narrativa'][0].json,brief=context['Resolver direção visual'][0].json;
fs.writeFileSync(path.join(__dirname,'artifacts/live-replay.json'),JSON.stringify({job_id:crypto.randomUUID(),presentation_title:plan.presentation_title,theme_config:brief.theme_config,slides:result.slides,design_audit:result.design_audit}));
console.log(JSON.stringify({production_media_regression:'passed',slides:8,photos:result.design_audit.photos.map(p=>({slide:p.slide,id:p.id})),canvas:result.design_audit.canvas}));
