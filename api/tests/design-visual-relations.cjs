// Synthetic matte geometry, real native font glyphs. Not a segmentation eval.
const {test}=require('node:test'),assert=require('node:assert/strict'),{randomUUID}=require('node:crypto'),fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os');
const {reviewVisualRelations}=require('../dist/services/design-visual-relations.js'),{designCore}=require('../dist/services/design-core.js'),{CUTOUT_MODEL_SHA}=require('../dist/services/design-cutout.js');
const {runDesignAgentTurn}=require('../dist/services/design-agent.js'),{saveDesignAsset}=require('../dist/services/design-assets.js'),{createCanvas}=require('@napi-rs/canvas');
const {createProposalPreviews}=require('../dist/services/design-proposal-preview.js');
const processing={model_sha256:CUTOUT_MODEL_SHA,foreground_bounds:{x:.5,y:.5,w:.5,h:.5},feather:0};
const intent={thesis:'A pessoa atravessa a letra.',dominant_medium:'mixed',focal_nodes:['title','photo'],reading_order:['title'],negative_space:'Uma faixa de pausa.',overlaps:[{front:'photo',back:'title',purpose:'Sujeito diante dos glifos.'}]};

test('a claimed overlap uses real glyph extents and the fitted matte rather than empty node frames',async()=>{
 const d=(await designCore({action:'create',id:randomUUID()})).document;d.artboards=[{id:'board',name:'Test',frame:{x:0,y:0,w:500,h:300},metadata:{composition_intent:intent}}];
 d.assets.photo={id:'photo',kind:'image',uri:'/api/v1/media/assets/762988d7-c809-40fc-9a9d-659b2bfb7981',media_type:'image/png',width:100,height:200,metadata:{processing}};
 d.nodes={
  'board:title':{id:'board:title',kind:'text',artboard_id:'board',frame:{x:0,y:50,w:500,h:200},text:{runs:[{text:'A',font_id:'font:manrope',font_size:100}],wrap:false}},
  'board:photo':{id:'board:photo',kind:'image',artboard_id:'board',frame:{x:200,y:0,w:200,h:200},image:{asset_id:'photo',fit:'contain'}}
 };
 const missing=await reviewVisualRelations(d,['board']);assert.equal(missing.issues.length,1);assert.equal(missing.issues[0].code,'COMPOSITION_VISIBLE_OVERLAP_MISSING');
 d.nodes['board:photo'].frame.x=-60;assert.equal((await reviewVisualRelations(d,['board'])).issues.length,0,'a genuine overlapping placement remains available');
 d.nodes['board:photo'].frame.x=200;d.nodes['board:photo'].style={effects:[{type:'blur',radius:300}]};assert.equal((await reviewVisualRelations(d,['board'])).issues.length,0,'unsupported visual expansion must not be reported as a definite absence');
});

test('the agent refuses a contradictory cutout overlap before proposing or mutating artwork',async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'outdeck-visible-relations-')),keys=['OUTDECK_STORAGE_ROOT','DESIGN_FREE_COMPOSITION','DESIGN_ART_DIRECTION_APPROVAL','DESIGN_AGENT_MAX_MODEL_CALLS_PER_TURN'],old=Object.fromEntries(keys.map(k=>[k,process.env[k]]));Object.assign(process.env,{OUTDECK_STORAGE_ROOT:root,DESIGN_FREE_COMPOSITION:'1',DESIGN_ART_DIRECTION_APPROVAL:'1',DESIGN_AGENT_MAX_MODEL_CALLS_PER_TURN:'1'});
 t.after(async()=>{for(const[k,v]of Object.entries(old))if(v===undefined)delete process.env[k];else process.env[k]=v;assert.equal(path.dirname(root),path.resolve(os.tmpdir()));await fs.rm(root,{recursive:true,force:true});});
 const canvas=createCanvas(100,200),ctx=canvas.getContext('2d');ctx.fillStyle='#b45c35';ctx.fillRect(50,100,50,100);const asset=await saveDesignAsset(canvas.toBuffer('image/png'),'png','image/png',{source:'synthetic-matte-test',processing},{width:100,height:200});
 let document=(await designCore({action:'create',id:randomUUID()})).document;document=(await designCore({action:'apply',document,base_version:document.version,transaction_id:randomUUID(),actor:'user',operations:[{op:'asset.put',asset}]})).document;
 const palette={paper:'#eee8d5',ink:'#273127',accent:'#a34c35',muted:'#60695a',card:'#ffffff',alternate:'#e7b751'},task={id:randomUUID(),status:'running',context:{}};let calls=0,mutations=0;
 const outcome=await runDesignAgentTurn({input:{message_id:randomUUID(),message:'Crie uma arte de 500x300 px com uma pessoa atravessando a letra.'},state:{document,canUndo:false,canRedo:false},task,principal:{id:randomUUID(),kind:'user',role:'member'},emit:()=>{}},{core:designCore,checkpoint:async()=>{},previewProposal:(doc,boards,signal)=>createProposalPreviews(doc,randomUUID(),randomUUID(),boards,signal),mutate:async()=>{mutations++;throw Error('Invalid art must not be applied');},model:async()=>{calls++;return{tools:[{name:'compose_scene',title:'Uma relação visual',direction:{concept:'A pessoa recortada cruza a palavra.',typography:'Manrope com contraste de escala.',imagery:'Pessoa recortada diante da letra.',rhythm:'Um foco e uma faixa de pausa.',palette},resources:{images:[{id:'subject',source:'existing',source_id:asset.id}]},artboards:[{name:'Test',width:500,height:300,background:palette.paper,intent,nodes:[{id:'title',kind:'text',box:[0,50,500,200],text:'A',size:100,font_id:'font:manrope',color:palette.ink},{id:'photo',kind:'image',box:[200,0,200,200],asset_ref:'subject',fit:'contain'}]}]}],done:true};}});
 assert.equal(outcome.status,'waiting');assert.equal(task.context.last_failure.code,'DESIGN_COMPOSITION_MISMATCH');assert.match(task.context.last_failure.message,/glifos reais/);assert.equal(task.context.proposal,undefined);assert.equal(mutations,0);assert.equal(calls,1);
 assert.equal(task.context.creative_draft.previews.length,1);assert.equal(task.context.creative_draft.issues[0].code,'COMPOSITION_VISIBLE_OVERLAP_MISSING');assert.equal(task.context.generation_plan.scene,undefined);
 const discarded=await runDesignAgentTurn({input:{message_id:randomUUID(),message:'descartar'},state:{document,canUndo:false,canRedo:false},task,principal:{id:randomUUID(),kind:'user',role:'member'},emit:()=>{}},{checkpoint:async()=>{},mutate:async()=>{throw Error('Must not mutate');},model:async()=>{throw Error('Discard cannot generate');}});assert.equal(discarded.status,'completed');assert.equal(task.context.creative_draft,undefined);assert.equal(task.context.generation_plan,undefined);assert.equal(mutations,0);
});
