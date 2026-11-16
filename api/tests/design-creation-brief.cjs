// No inference: real user regression + pure contracts + real native core,
// with an in-process model fixture. Any unexpected HTTP request fails closed.
const {test}=require('node:test'),assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
const {readFileSync}=require('node:fs');
const brief=readFileSync(require('node:path').join(__dirname,'fixtures/retrofuturist-carousel.txt'),'utf8').trim();
const {planDesignContent,assertDesignContentCoverage}=require('../dist/services/design-content-plan.js');
const {explicitDesignConstraints,validateCreationOutline,assertCreationPageContent,appendCreationBatch,creationProgressContext,assertOutlinePageCopy}=require('../dist/services/design-creation-brief.js');
const {sampleArtDirection}=require('../dist/services/design-art-direction.js');
const {runDesignAgentTurn}=require('../dist/services/design-agent.js');
const {designCore,DesignError}=require('../dist/services/design-core.js');
const content=()=>planDesignContent(brief,{formats:[{width:1080,height:1350}]});
const direction={concept:'Retrofuturismo analógico encontra a medicina de precisão.',typography:'Display geométrica e apoio monoespaçado legível.',imagery:'Olho radar, sol em faixas, grade e monitor de nave.',rhythm:'Uma sequência de sete módulos com progresso contínuo.',palette:{paper:'#0B1A2A',ink:'#F2E8CF',accent:'#FF6B35',alternate:'#FFB627',card:'#0B1A2A',muted:'#3DDCFF'}};
function outline(plan=content(),count=7){return{title:'Olhar e precisão',understanding:'Explicar blefaroplastia com acolhimento, sem prometer resultados.',assumptions:[],requirements:[{quote:'DIREÇÃO DE DESIGN: RETROFUTURISMO',implementation:'Sistema analógico de módulos e olho radar.',pages:Array.from({length:count},(_,i)=>i+1)}],direction,pages:Array.from({length:count},(_,i)=>({index:i+1,title:`Módulo ${i+1}`,purpose:'Explicar o tema desta página.',visual:'Olho radar em uma moldura analógica.',content_refs:plan?.units.filter(u=>u.page_index===i+1).map(u=>u.id)??[],copy:plan?[]:[`Ideia ${i+1}`]}))};}
function planFixture(){return{count:7,count_policy:'fixed',min_count:7,max_count:7,content_plan:content()};}

test('real seven-page prompt separates exact copy, page assignment and production instructions',()=>{
 const plan=content();assert.ok(plan);assert.equal(plan.source_kind,'page_list');assert.equal(plan.page_count.requested,7);
 assert.equal(plan.units.length,8);assert.deepEqual([...new Set(plan.units.map(u=>u.page_index))],[1,2,3,4,5,6,7]);
 assert.equal(plan.units[0].text,'Olhar cansado mesmo depois de dormir bem?');
 assert.equal(plan.units[1].text,'Pode ser hora de entender a blefaroplastia.');
 assert.equal(plan.units.at(-1).text,'Agende sua avaliação no IPR Blefaroplastia');
 for(const unit of plan.units){assert.equal(plan.source_text.slice(unit.start,unit.end),unit.text);assert.doesNotMatch(unit.text,/DIREÇÃO|Tipografia|scanlines|espaço para @|CTA:/u);}
 assert.doesNotMatch(plan.source_text,/RETROFUTURISMO|#FF6B35/);assert.match(plan.instruction,/RETROFUTURISMO/);
});
test('all supplied HEX colors survive and display/body fonts retain their roles',()=>{
 const constraints=explicitDesignConstraints(brief),seed=sampleArtDirection(brief,{seed:'regression'});
 assert.equal(seed.composition.id,'user');assert.equal(seed.composition.name,'RETROFUTURISMO');
 assert.equal(seed.color.palette.paper,'#0B1A2A');for(const color of constraints.palette)assert.ok(Object.values(seed.color.palette).includes(color));
 assert.equal(seed.typography.families.find(f=>f.role==='text').family,'Space Mono');
 assert.notEqual(seed.typography.families.find(f=>f.role==='display').family,'IBM Plex Mono');
 assert.deepEqual(sampleArtDirection(brief.replace('grão de filme','grão analógico'),{seed:'regression'}).composition,seed.composition.brief.includes('grão de filme')?{...seed.composition,brief:seed.composition.brief.replace('grão de filme','grão analógico')}:seed.composition);
});
test('page-number contradictions and duplicate page numbers are rejected instead of silently dropping content',()=>{
 assert.throws(()=>planDesignContent(brief.replace('com 7 slides','com 6 slides')),e=>e.code==='DESIGN_CONTENT_COUNT');
 assert.throws(()=>planDesignContent('Crie 2 slides.\nCONTEÚDO POR SLIDE:\n1. A: Texto A.\n1. B: Texto B.'),e=>e.code==='DESIGN_CONTENT_PAGES');
});
test('informal inline page instructions still bind copy to its page without an expert prompt',()=>{
 const plan=planDesignContent('faz dois slides assim: Slide 1: Olá, mundo. Slide 2: Até amanhã.');
 assert.deepEqual(plan.units.map(u=>[u.page_index,u.text]),[[1,'Olá, mundo.'],[2,'Até amanhã.']]);
 const quoted=planDesignContent('Crie 1 slide.\nConteúdo por slide:\n1. Texto: A palavra "inovação" exige uma explicação completa.');
 assert.equal(quoted.units[0].text,'A palavra "inovação" exige uma explicação completa.');
 const numbered=planDesignContent('Crie 2 slides.\nConteúdo:\n1. Abertura: Uma ideia clara.\n2. Final: Uma conclusão útil.');
 assert.deepEqual(numbered.units.map(u=>[u.page_index,u.text]),[[1,'Uma ideia clara.'],[2,'Uma conclusão útil.']]);
});
test('plan validates provenance, full content, page ownership and explicit palette',()=>{
 const valid=outline();assert.equal(validateCreationOutline(valid,planFixture(),brief).pages.length,7);
 for(const [mutate,code]of [
 [p=>p.pages[0].content_refs.pop(),'DESIGN_PLAN_CONTENT'],
 [p=>p.pages[1].content_refs.push(p.pages[0].content_refs.pop()),'DESIGN_PLAN_CONTENT'],
 [p=>p.requirements[0].quote='An invented requirement','DESIGN_PLAN_EVIDENCE'],
 [p=>p.direction.palette.accent='#000000','DESIGN_BRIEF_PALETTE'],
 [p=>p.pages.pop(),'DESIGN_PAGE_COUNT'],
 ]){const bad=structuredClone(valid);mutate(bad);assert.throws(()=>validateCreationOutline(bad,planFixture(),brief),e=>e.code===code);}
});
test('global copy coverage cannot hide content placed on the wrong page',()=>{
 const plan=content(),boards=Array.from({length:7},(_,i)=>({name:`Page ${i+1}`,width:1080,height:1350,background:'#0B1A2A',nodes:plan.units.filter(u=>u.page_index===i+1).map(u=>({id:u.id,kind:'text',box:[0,0,100,100],text:u.text}))}));
 assertCreationPageContent(plan,boards);const bad=structuredClone(boards);[bad[0].nodes,bad[1].nodes]=[bad[1].nodes,bad[0].nodes];
 assertDesignContentCoverage(plan,bad.flatMap(b=>b.nodes.map(n=>n.text)));assert.throws(()=>assertCreationPageContent(plan,bad),e=>e.code==='DESIGN_CONTENT_MISSING');
});
test('simple prompts allow an authored narrative without fabricated source references',()=>{
 const simple=outline(null,2);simple.requirements=[];simple.pages.forEach(p=>p.content_refs=[]);
 assert.equal(validateCreationOutline(simple,{count:1,count_policy:'auto',max_count:50},'faz algo bonito sobre café').pages.length,2);
 const progress={outline:simple,batch_size:3};assert.throws(()=>assertOutlinePageCopy(progress,undefined,[['Texto diferente'],['Ideia 2']]),e=>e.code==='DESIGN_CONTENT_MISSING');
});

function environment(t,calls=4){const keys=['DESIGN_FREE_COMPOSITION','DESIGN_ART_DIRECTION_APPROVAL','DESIGN_AGENT_MAX_MODEL_CALLS_PER_TURN'],old=Object.fromEntries(keys.map(k=>[k,process.env[k]]));delete process.env.DESIGN_FREE_COMPOSITION;process.env.DESIGN_ART_DIRECTION_APPROVAL='1';process.env.DESIGN_AGENT_MAX_MODEL_CALLS_PER_TURN=String(calls);const fetch=global.fetch;global.fetch=async()=>{throw Error('Network forbidden in creation contract tests');};t.after(()=>{global.fetch=fetch;for(const[k,v]of Object.entries(old))if(v===undefined)delete process.env[k];else process.env[k]=v;});}
async function fixture(){let state={document:(await designCore({action:'create',id:randomUUID()})).document,canUndo:false,canRedo:false};const task={id:randomUUID(),status:'running',context:{}},snapshots=[];let commits=0;return{task,snapshots,get state(){return state;},get commits(){return commits;},run:(message,model)=>runDesignAgentTurn({input:{message_id:randomUUID(),message},state,task,principal:{kind:'user',id:randomUUID(),role:'member'},emit:()=>{}},{model:model??(async()=>{throw Error('Approval must not invoke the model');}),checkpoint:async()=>{snapshots.push(structuredClone(task.context));},mutate:async input=>{commits++;const result=await designCore({action:'apply',document:state.document,base_version:input.base_version,transaction_id:input.operation_id,actor:'agent',editable_node_ids:input.editable_node_ids,operations:input.operations});state={document:result.document,canUndo:true,canRedo:false,receipt:result.receipt};return state;}})};}
function batch(context){const progress=context.creation_progress;return{tools:[{name:'compose_scene',title:progress.title,direction:progress.direction,resources:{fonts:['gf-spacemono-400-normal']},artboards:progress.next_pages.map(page=>({name:page.title,width:1080,height:1350,background:direction.palette.paper,nodes:[{id:'title',kind:'text',box:[80,70,920,100],text:page.title,size:48,role:'title'},...page.content_refs.map((ref,i)=>({id:`body-${i}`,kind:'text',box:[80,240+i*220,920,180],content_ref:ref,size:28,role:'body',font_id:'font:gf-spacemono-400-normal'}))]}))}],done:true};}
function contextOf(messages){return JSON.parse(messages.findLast(m=>m.role==='user').content);}
function jsonb(value){return Array.isArray(value)?value.map(jsonb):value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().reverse().map(key=>[key,jsonb(value[key])])):value;}
test('plan identity, direction and resource aliases survive JSONB key reordering',()=>{
 const progress={outline:outline(),batch_size:3};progress.outline.direction.font_id=undefined;
 const context={creation_progress:creationProgressContext(progress),creation_request:{content_plan:content()}};
 const scene=batch(context).tools[0];delete scene.name;
 scene.resources.svgs=[{id:'eye',svg:'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><circle r="1"/></svg>'}];
 progress.staged=appendCreationBatch(progress,scene);const persisted=jsonb(JSON.parse(JSON.stringify(progress)));
 assert.equal(creationProgressContext(persisted).plan_id,creationProgressContext(progress).plan_id);
 const next=batch({creation_progress:creationProgressContext(persisted),creation_request:{content_plan:content()}}).tools[0];delete next.name;next.resources.svgs=scene.resources.svgs;
 assert.equal(appendCreationBatch(persisted,next).artboards.length,6);
 const bad=structuredClone(next);bad.resources.svgs[0].svg='<svg/>';assert.throws(()=>appendCreationBatch(persisted,bad),e=>e.code==='DESIGN_PLAN_RESOURCE');
});
test('seven pages plan and compose in four bounded calls, checkpoint batches and approve without inference',async t=>{
 environment(t);const f=await fixture();let calls=0;const batches=[];
 const result=await f.run(brief,async messages=>{calls++;const context=contextOf(messages);if(context.planning_required){assert.equal(calls,1);return{tools:[{name:'plan_creation',...outline(context.creation_request.content_plan)}],done:true};}batches.push(context.creation_progress.next_pages.map(p=>p.index));assert.equal(messages.length,2);return batch(context);});
 assert.equal(result.status,'waiting',JSON.stringify(f.task.context.last_failure));assert.ok(f.task.context.proposal,JSON.stringify(f.task.context.last_failure));assert.equal(calls,4);assert.deepEqual(batches,[[1,2,3],[4,5,6],[7]]);assert.equal(f.commits,0);
 assert.ok(f.snapshots.some(s=>s.generation_plan?.creation?.staged?.artboards.length===3));assert.ok(f.snapshots.some(s=>s.generation_plan?.creation?.staged?.artboards.length===6));
 assert.equal((await f.run('aprovo')).status,'completed');assert.equal(f.state.document.artboards.length,7);
 for(const [i,board]of f.state.document.artboards.entries()){const text=Object.values(f.state.document.nodes).filter(n=>n.artboard_id===board.id&&n.kind==='text').flatMap(n=>n.text.runs.map(r=>r.text));assertDesignContentCoverage({policy:'preserve',units:content().units.filter(u=>u.page_index===i+1)},text);}
});
test('timeout after a saved batch resumes only missing pages and preserves the live document',async t=>{
 environment(t);const f=await fixture();let calls=0;
 const failed=await f.run(brief,async messages=>{const context=contextOf(messages);calls++;if(context.planning_required)return{tools:[{name:'plan_creation',...outline(context.creation_request.content_plan)}]};if(calls===3)throw new DesignError(504,'DESIGN_AI_TIMEOUT','Simulated timeout');return batch(context);});
 assert.equal(failed.error_code,'DESIGN_AI_TIMEOUT');assert.equal(f.task.context.generation_plan.creation.staged.artboards.length,3);assert.equal(f.commits,0);
 f.task.context=jsonb(f.task.context);
 const resumed=[];const result=await f.run('continue',async messages=>{const context=contextOf(messages);assert.equal(context.planning_required,false);resumed.push(context.creation_progress.next_pages.map(p=>p.index));return batch(context);});
 assert.equal(result.status,'waiting',JSON.stringify(f.task.context.last_failure));assert.ok(f.task.context.proposal,JSON.stringify(f.task.context.last_failure));assert.deepEqual(resumed,[[4,5,6],[7]]);assert.equal(f.commits,0);
});
test('operator budget stops at the checkpoint and reports partial progress honestly',async t=>{
 environment(t,2);const f=await fixture();const result=await f.run(brief,async messages=>{const context=contextOf(messages);return context.planning_required?{tools:[{name:'plan_creation',...outline(context.creation_request.content_plan)}]}:batch(context);});
 assert.equal(result.status,'waiting');assert.match(result.reply,/3 de 7/);assert.equal(f.task.context.proposal,undefined);assert.equal(f.commits,0);
});
test('resuming an older failed seven-slide request repairs its missing source plan without regenerating anything automatically',async t=>{
 environment(t,1);const f=await fixture();
 Object.assign(f.task.context,{brief,generation_pending:true,generation_artboard_ids:[],generation_plan:{request_id:randomUUID(),count:7,count_policy:'fixed',min_count:7,max_count:7,width:1080,height:1350,title:''}});
 const result=await f.run('continue',async messages=>{const context=contextOf(messages);assert.equal(context.creation_request.content_plan.units.length,8);assert.equal(context.creative_context.art_direction_seed.composition.name,'RETROFUTURISMO');return{tools:[{name:'plan_creation',...outline(context.creation_request.content_plan)}]};});
 assert.equal(result.status,'waiting');assert.equal(f.commits,0);assert.equal(f.task.context.generation_plan.creation.outline.pages.length,7);
});
test('a technically invalid batch is corrected before checkpointing, so resume never gets stuck behind it',async t=>{
 environment(t);const f=await fixture();let attempts=0;
 const result=await f.run(brief,async messages=>{
   const context=JSON.parse([...messages].reverse().find(m=>m.role==='user'&&m.content.startsWith('{')).content);
   if(context.planning_required)return{tools:[{name:'plan_creation',...outline(context.creation_request.content_plan)}]};
   const answer=batch(context);attempts++;
   if(attempts===1)answer.tools[0].artboards[0].nodes[1].font_id='font:missing-catalog-font';
   return answer;
 });
 assert.equal(result.status,'waiting');assert.equal(f.commits,0);
 assert.ok(f.snapshots.every(s=>!s.generation_plan?.creation?.staged||s.generation_plan.creation.staged.artboards.every(b=>b.nodes.every(n=>n.font_id!=='font:missing-catalog-font'))));
 assert.equal(f.task.context.generation_plan.creation.staged.artboards.length,6);
});
test('real model adapter exposes only the compact planning tool before composition, with a simulated transport',async t=>{
 const {designAgentModel}=require('../dist/services/design-agent-model.js');
 const names=['WORKERS_AI_GENERATION_ACCOUNT_ID','WORKERS_AI_GENERATION_API_TOKEN','WORKERS_AI_GENERATION_MODEL','DESIGN_AI_GENERATION_URL','DESIGN_AI_GENERATION_API_KEY','DESIGN_AI_GENERATION_MODEL','DESIGN_STUDIO_ACCEPTANCE','WORKERS_AI_FALLBACK_ENABLED'];
 const old=Object.fromEntries(names.map(k=>[k,process.env[k]])),fetch=global.fetch;for(const k of names)delete process.env[k];
 process.env.WORKERS_AI_GENERATION_ACCOUNT_ID='synthetic-account';process.env.WORKERS_AI_GENERATION_API_TOKEN='synthetic-token';process.env.WORKERS_AI_GENERATION_MODEL='@cf/openai/gpt-oss-120b';
 let observed;global.fetch=async(_url,init)=>{observed=JSON.parse(init.body);return{ok:true,json:async()=>({choices:[{finish_reason:'tool_calls',message:{content:'',tool_calls:[{id:'plan',function:{name:'plan_creation',arguments:JSON.stringify(outline())}}]}}]})};};
 t.after(()=>{global.fetch=fetch;for(const[k,v]of Object.entries(old))if(v===undefined)delete process.env[k];else process.env[k]=v;});
 const response=await designAgentModel([{role:'user',content:JSON.stringify({text_edit_only:false,free_composition_required:true,planning_required:true,creation_request:planFixture()})}],'generation');
 assert.deepEqual(observed.tools.map(t=>t.function.name),['plan_creation']);assert.equal(observed.max_tokens,4000);assert.equal(observed.reasoning_effort,'low');assert.equal(response.tools[0].name,'plan_creation');
});
