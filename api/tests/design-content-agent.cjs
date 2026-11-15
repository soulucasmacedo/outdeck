// Controller and native core are real; the model dependency is an in-process fixture.
const {test}=require('node:test'),assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
const {runDesignAgentTurn}=require('../dist/services/design-agent.js');
const {designCore}=require('../dist/services/design-core.js');
const direction={concept:'Uma cartografia da floresta conecta suas camadas naturais.',typography:'Títulos editoriais e texto de leitura em contraste.',imagery:'Faixas verticais representam as camadas da vegetação.',rhythm:'Alternar visões amplas e detalhes de cada camada.',palette:{paper:'#F0F4E8',ink:'#20352B',accent:'#52753E',muted:'#718270',card:'#DDE7CC',alternate:'#C0D4A5'}};
function environment(t){const keys=['DESIGN_FREE_COMPOSITION','DESIGN_ART_DIRECTION_APPROVAL','DESIGN_AGENT_MAX_MODEL_CALLS_PER_TURN'],old=Object.fromEntries(keys.map(k=>[k,process.env[k]]));delete process.env.DESIGN_FREE_COMPOSITION;process.env.DESIGN_ART_DIRECTION_APPROVAL='1';process.env.DESIGN_AGENT_MAX_MODEL_CALLS_PER_TURN='1';t.after(()=>{for(const[k,v]of Object.entries(old))if(v===undefined)delete process.env[k];else process.env[k]=v;});}
async function fixture(){let state={document:(await designCore({action:'create',id:randomUUID()})).document,canUndo:false,canRedo:false};const task={id:randomUUID(),status:'running',context:{}},principal={kind:'user',id:randomUUID(),role:'member'};let commits=0;return{task,get state(){return state;},get commits(){return commits;},run:(message,model)=>runDesignAgentTurn({input:{message_id:randomUUID(),message},state,task,principal,emit:()=>{}},{model:model??(async()=>{throw Error('Approval must not call the model');}),checkpoint:async()=>{},mutate:async input=>{commits++;const result=await designCore({action:'apply',document:state.document,base_version:input.base_version,transaction_id:input.operation_id,actor:'agent',editable_node_ids:input.editable_node_ids,operations:input.operations});state={document:result.document,canUndo:true,canRedo:false,receipt:result.receipt};return state;}})};}
function composition(units,count=units.length){return{tools:[{name:'compose_scene',title:'Camadas da floresta',direction,artboards:Array.from({length:count},(_,i)=>({name:`Camada ${i+1}`,width:1600,height:900,background:direction.palette.paper,nodes:[{id:'heading',kind:'text',box:[80,70,1300,100],text:`Camada ${i+1}`,size:48,role:'title'},...units.filter((_,j)=>j%count===i).map((unit,j)=>({id:`body-${j}`,kind:'text',box:[80,220+j*150,1300,130],content_ref:unit.id,size:24,role:'body'}))]}))}],done:true};}
const paragraphs=Array.from({length:7},(_,i)=>`A camada ${i+1} da floresta abriga formas próprias de vida e participa do equilíbrio do ambiente.`);
const source='Crie uma apresentação usando todo o texto abaixo.\nTexto:\n'+paragraphs.join('\n\n');
test('new creation uses free composition by default, preserves source refs and approves the chosen page count',async t=>{
 environment(t);const f=await fixture();let calls=0;
 const result=await f.run(source,async messages=>{calls++;const context=JSON.parse(messages.findLast(m=>m.role==='user').content);assert.equal(context.free_composition_required,true);assert.equal(context.creation_request.count_policy,'auto');assert.equal(context.creation_request.content_plan.units.length,7);assert.doesNotMatch(messages[0].content,/tem seis slides/);return composition(context.creation_request.content_plan.units);});
 assert.equal(result.status,'waiting',JSON.stringify(f.task.context.last_failure));assert.ok(f.task.context.proposal,JSON.stringify(f.task.context.last_failure));assert.equal(f.commits,0);assert.equal(f.task.context.generation_plan.count,7);
 assert.equal((await f.run('aprovo')).status,'completed');assert.equal(calls,1);assert.equal(f.state.document.artboards.length,7);
 const text=Object.values(f.state.document.nodes).flatMap(n=>n.kind==='text'?n.text.runs.map(r=>r.text):[]).join('\n');for(const paragraph of paragraphs)assert.ok(text.includes(paragraph));
});
test('omitted source units are rejected before proposal or mutation',async t=>{
 environment(t);const f=await fixture();await f.run(source,async messages=>{const context=JSON.parse(messages.findLast(m=>m.role==='user').content);return composition(context.creation_request.content_plan.units.slice(0,-1));});
 assert.equal(f.task.context.last_failure.code,'DESIGN_CONTENT_MISSING');assert.equal(f.task.context.proposal,undefined);assert.equal(f.commits,0);assert.ok(f.task.context.generation_plan.content_plan.source_text.includes(paragraphs.at(-1)));
});
test('an explicit page count remains fixed even when the model proposes another count',async t=>{
 environment(t);const f=await fixture();await f.run('Crie exatamente 2 slides sobre florestas.',async messages=>{const context=JSON.parse(messages.findLast(m=>m.role==='user').content);assert.equal(context.creation_request.count_policy,'fixed');return composition([],3);});
 assert.equal(f.task.context.last_failure.code,'DESIGN_PAGE_COUNT');assert.equal(f.commits,0);
});
test('compiled text overrides cannot bypass the coverage check',async t=>{
 environment(t);const f=await fixture();await f.run(source,async messages=>{const context=JSON.parse(messages.findLast(m=>m.role==='user').content),answer=composition(context.creation_request.content_plan.units);answer.tools[0].artboards.at(-1).nodes.at(-1).text_style={runs:[{text:'Conteúdo omitido',font_id:'font:manrope',font_size:24}]};return answer;});
 assert.equal(f.task.context.last_failure.code,'DESIGN_CONTENT_MISSING');assert.equal(f.commits,0);
});
