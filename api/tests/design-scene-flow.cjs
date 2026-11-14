// Regression from an actual synthetic Workers AI response; no inference here.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path'),{randomUUID}=require('node:crypto');
const fixture=require('./fixtures/design-cafe-scene.json');
const {designCore}=require('../dist/services/design-core.js'),{compileScene}=require('../dist/services/design-scene.js');
const {prepareSceneResources}=require('../dist/services/design-scene-resources.js'),{fitSceneTypography}=require('../dist/services/design-scene-typography.js');
const {reviewComposition}=require('../dist/services/design-composition-intent.js');
const {assertFactualClaims,designBusinessNameClaims}=require('../dist/services/design-claims.js');
const {runDesignAgentTurn}=require('../dist/services/design-agent.js');

async function context(t){
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'outdeck-reading-flow-')),before=process.env.OUTDECK_STORAGE_ROOT;process.env.OUTDECK_STORAGE_ROOT=root;
 t.after(async()=>{if(before===undefined)delete process.env.OUTDECK_STORAGE_ROOT;else process.env.OUTDECK_STORAGE_ROOT=before;const target=path.resolve(root);assert.equal(path.dirname(target),path.resolve(os.tmpdir()));assert.match(path.basename(target),/^outdeck-reading-flow-/);await fs.rm(target,{recursive:true,force:true});});
 const base=(await designCore({action:'create',id:randomUUID()})).document,prepared=await prepareSceneResources(base,structuredClone(fixture));
 const compile=async scene=>{const compiled=compileScene(prepared.document,scene,'recorded',randomUUID());return(await designCore({action:'apply',document:prepared.document,base_version:prepared.document.version,transaction_id:randomUUID(),actor:'user',operations:compiled.flatMap(part=>part.operations)})).document;};
 return{scene:prepared.scene,compile};
}

test('unsourced cafe names are rejected without forbidding generic copy or a user-provided name',()=>{
 const brief=['Minha cafeteria de bairro inaugura no sábado.'];
 for(const name of ['Café da Vizinhança','CAFÉ DA ESQUINA','Restaurante do Jardim'])assert.throws(()=>assertFactualClaims([name],brief),e=>e.code==='DESIGN_FACT_UNSOURCED');
 assert.doesNotThrow(()=>assertFactualClaims(['Café da Vizinhança'],['A cafeteria se chama Café da Vizinhança.']));
 for(const text of ['Café quente, conversa boa','CAFÉ QUENTE','Café da Manhã','Cafeteria de Bairro','Cafeteria do Bairro'])assert.deepEqual(designBusinessNameClaims(text),[]);
 assert.deepEqual(designBusinessNameClaims('Café da Vizinhança para você conhecer'),['Café da Vizinhança']);
});

test('recorded icon/text collisions are resolved in the declared reading sequence, keeping text and icon proportions',async t=>{
 const {scene,compile}=await context(t),snapshot=JSON.stringify(scene),initial=await compile(scene);
 assert.ok(reviewComposition(initial).issues.filter(issue=>issue.code==='COMPOSITION_TEXT_IMAGE_COLLISION').length>=2);
 const fit=await fitSceneTypography(scene,initial,initial.artboards.map(board=>board.id));assert.equal(JSON.stringify(scene),snapshot);
 assert.ok(fit.changes.some(change=>change.kind==='flow'));assert.ok(fit.changes.some(change=>change.kind==='graphic_fit'));
 const result=await compile(fit.scene);assert.equal(reviewComposition(result).issues.filter(issue=>issue.code==='COMPOSITION_TEXT_IMAGE_COLLISION').length,0);
 for(const [index,board]of fit.scene.artboards.entries()){
  assert.deepEqual(board.nodes.filter(node=>node.kind==='text').map(node=>node.text),scene.artboards[index].nodes.filter(node=>node.kind==='text').map(node=>node.text));
  const icon=board.nodes.find(node=>node.kind==='image'),before=scene.artboards[index].nodes.find(node=>node.kind==='image');
  assert.ok(icon.box[3]>=before.box[3]*.65);assert.ok(Math.abs(icon.box[2]/icon.box[3]-before.box[2]/before.box[3])<.001);assert.equal(icon.rotation,before.rotation);
  assert.ok(Math.abs(icon.box[0]+icon.box[2]/2-before.box[0]-before.box[2]/2)<.001);
 }
});

test('fixed flow and intentional icon overlaps stay authoritative',async t=>{
 const {scene,compile}=await context(t);for(const board of scene.artboards){board.intent.flow_policy='fixed';board.intent.typography_policy='strict';board.intent.overlaps=board.intent.reading_order.slice(1).flatMap((id,index)=>{const a=board.nodes.find(node=>node.id===board.intent.reading_order[index]),b=board.nodes.find(node=>node.id===id);return a.kind==='image'||b.kind==='image'?[{front:a.kind==='text'?a.id:b.id,back:a.kind==='image'?a.id:b.id,purpose:'Sobreposição editorial deliberada.'}]:[];});}
 const initial=await compile(scene),fit=await fitSceneTypography(scene,initial,initial.artboards.map(board=>board.id));assert.equal(fit.changes.length,0);assert.equal(reviewComposition(initial).issues.filter(issue=>issue.code==='COMPOSITION_TEXT_IMAGE_COLLISION').length,0);
});

test('natural creation starts its plan before replaying a scene and recovers an unsourced name without committing it',async t=>{
 await context(t);const keys=['DESIGN_FREE_COMPOSITION','DESIGN_ART_DIRECTION_APPROVAL','DESIGN_AGENT_MAX_MODEL_CALLS_PER_TURN'],old=Object.fromEntries(keys.map(key=>[key,process.env[key]]));
 Object.assign(process.env,{DESIGN_FREE_COMPOSITION:'1',DESIGN_ART_DIRECTION_APPROVAL:'1',DESIGN_AGENT_MAX_MODEL_CALLS_PER_TURN:'3'});t.after(()=>{for(const key of keys)if(old[key]===undefined)delete process.env[key];else process.env[key]=old[key];});
 const task={id:randomUUID(),status:'running',context:{}},principal={kind:'user',role:'member',id:randomUUID()};let state={document:(await designCore({action:'create',id:randomUUID()})).document,canUndo:false,canRedo:false},calls=0;
 const request=message=>({input:{message_id:randomUUID(),message},task,principal,state,emit:()=>{}});
 const deps={core:designCore,checkpoint:async()=>{},mutate:async input=>{const result=await designCore({action:'apply',document:state.document,base_version:input.base_version,transaction_id:input.operation_id,actor:'agent',operations:input.operations,editable_node_ids:input.editable_node_ids});state={document:result.document,receipt:result.receipt,canUndo:true,canRedo:false};return state;}};
 const result=await runDesignAgentTurn(request('A inauguração da minha cafeteria de bairro é no sábado e quero divulgar no Instagram. Duas artes quadradas com clima acolhedor, por favor.'),{...deps,model:async messages=>{
  const context=messages.filter(row=>row.role==='user').flatMap(row=>{try{const value=JSON.parse(row.content);return typeof value.text_edit_only==='boolean'?[value]:[];}catch{return[];}}).at(-1);calls++;
  if(calls===1){assert.equal(context.creation_request,undefined);return{reply:'',tools:[{name:'start_creation',count:2,format:'square'}],done:false};}
  assert.equal(context.creation_request.count,2,'Never replay a composition before its creation plan exists');
  const scene=structuredClone(fixture);
  if(calls===3){assert.ok(messages.some(row=>row.role==='tool'&&row.content.includes('DESIGN_FACT_UNSOURCED')));assert.ok(!messages.some(row=>row.role==='tool'&&row.content.includes('DESIGN_SCENE_REQUEST')));const title=scene.artboards[1].nodes.find(node=>node.text==='Café da Vizinhança');title.text='Cafeteria de Bairro';title.text_style.runs[0].text=title.text;}
  return{tools:[{name:'compose_scene',...scene}],done:true};
 }});
 assert.equal(result.status,'waiting',JSON.stringify({result,failure:task.context.last_failure}));assert.equal(task.context.proposal.status,'proposed');assert.equal(state.document.artboards.length,0);assert.equal(task.context.last_failure,undefined);assert.equal(calls,3);
 const approved=await runDesignAgentTurn(request('Aprovo'),{...deps,model:async()=>{throw Error('Approval must not request another model response');}});
 assert.equal(approved.status,'completed');assert.equal(state.document.artboards.length,2);assert.equal(reviewComposition(state.document).issues.filter(issue=>issue.code==='COMPOSITION_TEXT_IMAGE_COLLISION').length,0);
 assert.ok(!Object.values(state.document.nodes).some(node=>node.kind==='text'&&node.text.runs.some(run=>run.text.includes('Café da Vizinhança'))));
});

test('rich text cannot replace the factual copy checked before approval',async t=>{
 const {scene,compile}=await context(t),node=scene.artboards[0].nodes.find(node=>node.kind==='text');
 node.text='Inauguração';node.text_style.runs[0].text='Somente hoje R$ 9,90';
 await assert.rejects(compile(scene),error=>error.code==='DESIGN_SCENE_TEXT'&&/mesmo texto/.test(error.message));
 node.text_style.runs[0].text=node.text;assert.ok((await compile(scene)).artboards.length===2);
 const {correctSceneTypos}=require('../dist/services/design-claims.js');node.text='INAGURAÇÃO';node.text_style.runs[0].text=node.text;correctSceneTypos(scene,['Inauguração']);assert.equal(node.text,'INAUGURAÇÃO');assert.equal(node.text_style.runs[0].text,node.text);
});

test('the user sees the concrete unsourced name when the turn cannot finish its repair',async t=>{
 await context(t);const keys=['DESIGN_FREE_COMPOSITION','DESIGN_ART_DIRECTION_APPROVAL','DESIGN_AGENT_MAX_MODEL_CALLS_PER_TURN'],old=Object.fromEntries(keys.map(key=>[key,process.env[key]]));Object.assign(process.env,{DESIGN_FREE_COMPOSITION:'1',DESIGN_ART_DIRECTION_APPROVAL:'1',DESIGN_AGENT_MAX_MODEL_CALLS_PER_TURN:'2'});t.after(()=>{for(const key of keys)if(old[key]===undefined)delete process.env[key];else process.env[key]=old[key];});
 const task={id:randomUUID(),status:'running',context:{}},state={document:(await designCore({action:'create',id:randomUUID()})).document,canUndo:false,canRedo:false};let calls=0;
 const result=await runDesignAgentTurn({input:{message_id:randomUUID(),message:'Minha cafeteria de bairro inaugura no sábado. Duas artes quadradas para divulgar.'},state,task,principal:{kind:'user',role:'member',id:randomUUID()},emit:()=>{}},{core:designCore,checkpoint:async()=>{},mutate:async()=>{throw Error('Unconfirmed content must not be applied');},model:async()=>++calls===1?{tools:[{name:'start_creation',count:2,format:'square'}],done:false}:{tools:[{name:'compose_scene',...structuredClone(fixture)}],done:true}});
 assert.equal(result.status,'waiting');assert.equal(result.error_code,'DESIGN_FACT_UNSOURCED');assert.match(result.reply,/Café da Vizinhança/);assert.match(result.reply,/não informou/);assert.ok(!result.reply.includes('Não consegui aplicar esse ajuste.'));assert.equal(state.document.artboards.length,0);
});
