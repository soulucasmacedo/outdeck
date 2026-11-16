// Server-side art direction: theme-weighted, memory-aware and verified in the agent loop.
const {test}=require('node:test'),assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
const {sampleArtDirection,directionRecord,documentDirectionMemory,assertDistinctDirection,contrastRatio,describeDirection}=require('../dist/services/design-art-direction.js');
const {googleFontFamilies}=require('../dist/services/design-fonts.js');
const {buildCreativeContext}=require('../dist/services/design-creative-context.js');
const {CREATIVE_SYSTEM_PROMPT}=require('../dist/services/design-creative-prompt.js');
const {runDesignAgentTurn}=require('../dist/services/design-agent.js');
const {designCore}=require('../dist/services/design-core.js');

const blank=()=>({artboards:[],nodes:{},fonts:{},assets:{},datasets:{}});
const axes=seed=>[seed.composition.id,seed.typography.id,seed.color.id,seed.device.id];

test('a resumed turn keeps its direction while a new request receives another one',()=>{
 const brief='Apresentação sobre conservação das tartarugas marinhas';
 assert.deepEqual(sampleArtDirection(brief,{seed:'request-a'}),sampleArtDirection(brief,{seed:'request-a'}));
 const directions=new Set(Array.from({length:40},(_,i)=>JSON.stringify(axes(sampleArtDirection(brief,{seed:'request-'+i})))));
 assert.ok(directions.size>=25,`only ${directions.size} distinct directions for 40 requests`);
});

test('three hundred requests on the same subject never repeat the previous direction',()=>{
 const recent=[],seen=new Set();
 for(let i=0;i<300;i++){
  const seed=sampleArtDirection('Pitch de uma startup de software de logística',{seed:randomUUID(),recent});
  const fonts=seed.typography.families.map(item=>item.family);
  if(recent[0]){
   const shared=axes(seed).filter((value,index)=>value===[recent[0].composition,recent[0].typography,recent[0].color,recent[0].device][index]).length;
   assert.ok(shared<3,`creation ${i} shares ${shared} of 4 axes with the previous one`);
   assert.notEqual(seed.composition.id,recent[0].composition);
  }
  seen.add(JSON.stringify([...axes(seed),seed.rhythm.id,seed.color.hue]));
  recent.unshift(directionRecord(seed,{fonts,backgrounds:[seed.color.palette.paper]}));recent.length=Math.min(recent.length,12);
 }
 assert.ok(seen.size>=295,`${seen.size} distinct complete directions`);
});

test('the subject weights the choice and explicit style or fonts take precedence',()=>{
 const counts=brief=>{const c={};for(let i=0;i<200;i++){const id=sampleArtDirection(brief,{seed:'s'+i}).composition.id;c[id]=(c[id]??0)+1;}return c;};
 assert.ok((counts('Relatório financeiro com resultados de vendas e métricas')['data-landscape']??0)>100);
 assert.ok((counts('Como funciona o processo de reciclagem')['diagrammatic']??0)>100);
 assert.equal((counts('Aula de ciências para crianças')['blueprint-technical']??0),0,'unsuitable grammars are avoided');
 for(let i=0;i<20;i++)assert.equal(sampleArtDirection('Crie um post minimalista para um spa',{seed:'m'+i,recent:[{composition:'quiet-ma'}]}).composition.id,'quiet-ma');
 const typed=sampleArtDirection('Apresentação usando a fonte Playfair Display',{seed:'f'});
 assert.equal(typed.typography.user_defined,true);assert.equal(typed.typography.families[0].family,'Playfair Display');
 assert.equal(sampleArtDirection('Post com as cores da marca #12AB34',{seed:'c'}).color.user_defined,true);
});

test('every direction names real catalog fonts and legible palettes',()=>{
 const catalog=new Map(googleFontFamilies.map(family=>[family.family,new Set(family.variants.map(variant=>variant.id))]));
 for(let i=0;i<2000;i++){
  const seed=sampleArtDirection('tema '+i,{seed:'p'+i});
  for(const family of seed.typography.families){assert.ok(catalog.has(family.family),family.family);assert.ok(family.variant_ids.length&&family.variant_ids.every(id=>catalog.get(family.family).has(id)));}
  for(const value of Object.values(seed.color.palette))assert.match(value,/^#[0-9A-F]{6}$/);
  assert.ok(contrastRatio(seed.color.palette.paper,seed.color.palette.ink)>=4.5,JSON.stringify(seed.color));
 }
});

test('continuation keeps the existing identity instead of sampling a new one',()=>{
 const document={...blank(),artboards:[{id:'a',metadata:{art_direction:{concept:'x'}}}]};
 assert.equal(sampleArtDirection('Continue com as próximas páginas no mesmo estilo',{seed:'k',document}).mode,'continue');
 assert.equal(sampleArtDirection('Continue com as próximas páginas',{seed:'k',document:blank()}).mode,'new','nothing to continue in an empty document');
 assert.equal(describeDirection({mode:'continue'}),'Direção visual: continuação da identidade existente');
});

test('only a blatant repeat of fonts and grounds is rejected, and exemptions hold',()=>{
 const seed=sampleArtDirection('Cardápio de cafeteria',{seed:'r'});
 const previous=[{id:'old',fonts:['Anton','Inter'],backgrounds:['#F4EFE6']}];
 assert.throws(()=>assertDistinctDirection(seed,{fonts:['Inter','Anton'],backgrounds:['#F2EEE5']},previous),error=>error.code==='DESIGN_DIRECTION_REPEATED'&&error.message.includes(seed.composition.name));
 assertDistinctDirection(seed,{fonts:['Anton','Lora'],backgrounds:['#F4EFE6']},previous);
 assertDistinctDirection(seed,{fonts:['Anton','Inter'],backgrounds:['#101820']},previous);
 assertDistinctDirection({...seed,mode:'continue'},{fonts:['Anton','Inter'],backgrounds:['#F4EFE6']},previous);
 assertDistinctDirection({...seed,typography:{...seed.typography,user_defined:true}},{fonts:['Anton','Inter'],backgrounds:['#F4EFE6']},previous);
});

test('document memory returns one record per creation, newest first',()=>{
 const record=id=>({metadata:{direction_record:{id,composition:'swiss-grid'},generation_request_id:id}});
 assert.deepEqual(documentDirectionMemory({...blank(),artboards:[record('a'),record('a'),record('b'),{metadata:{}}]}).map(item=>item.id),['b','a']);
});

test('creative suggestions allow a meaning-led direction while explicit user choices prevail',()=>{
 const seed=sampleArtDirection('Lançamento de um perfume',{seed:'ctx'});
 const context=buildCreativeContext('Lançamento de um perfume',blank(),[],[],seed);
 assert.equal(context.art_direction_seed.composition.id,seed.composition.id);
 assert.match(context.art_direction_seed.contract,/direção própria em plan_creation/);
 assert.match(context.art_direction_seed.contract,/explicitamente pedidos são restrições/);
 assert.doesNotMatch(CREATIVE_SYSTEM_PROMPT,/ponto de partida obrigatório/);
 assert.equal(buildCreativeContext('Lançamento de um perfume',blank()).art_direction_seed,undefined);
 assert.match(CREATIVE_SYSTEM_PROMPT,/art_direction_seed/);
 assert.ok(JSON.stringify(context.font_options).length<6000,'compact font catalog');
});

// Agent loop with the real native core and an in-process model fixture.
function environment(t){const keys=['DESIGN_FREE_COMPOSITION','DESIGN_ART_DIRECTION_APPROVAL','DESIGN_AGENT_MAX_MODEL_CALLS_PER_TURN'],old=Object.fromEntries(keys.map(k=>[k,process.env[k]]));delete process.env.DESIGN_FREE_COMPOSITION;process.env.DESIGN_ART_DIRECTION_APPROVAL='1';process.env.DESIGN_AGENT_MAX_MODEL_CALLS_PER_TURN='1';t.after(()=>{for(const[k,v]of Object.entries(old))if(v===undefined)delete process.env[k];else process.env[k]=v;});}
async function fixture(recentDirections){
 let state={document:(await designCore({action:'create',id:randomUUID()})).document,canUndo:false,canRedo:false};
 const task={id:randomUUID(),status:'running',context:{}},principal={kind:'user',id:randomUUID(),role:'member'},events=[];
 return {task,events,get state(){return state;},run:(message,model)=>runDesignAgentTurn({input:{message_id:randomUUID(),message},state,task,principal,emit:(event,value)=>events.push([event,value])},{recentDirections,model:model??(async()=>{throw Error('Approval must not call the model');}),checkpoint:async()=>{},mutate:async input=>{const result=await designCore({action:'apply',document:state.document,base_version:input.base_version,transaction_id:input.operation_id,actor:'agent',editable_node_ids:input.editable_node_ids,operations:input.operations});state={document:result.document,canUndo:true,canRedo:false,receipt:result.receipt};return state;}})};
}
function sceneFrom(seed,{font,background}={}){
 const variant=font??seed.typography.families[0].variant_ids.find(id=>id.endsWith('-normal'))??seed.typography.families[0].variant_ids[0];
 const p=seed.color.palette;
 return {tools:[{name:'compose_scene',title:'Rotas do mar',direction:{concept:'O percurso migratório desenha a página inteira.',typography:'Voz tipográfica da direção escolhida.',imagery:'Linhas de rota e campos de cor.',rhythm:'Uma ideia por página.',palette:{paper:p.paper,ink:p.ink,accent:p.accent,muted:p.muted,card:p.card,alternate:p.alternate}},resources:{fonts:[variant]},
  artboards:[{name:'Abertura',width:1600,height:900,background:background??p.paper,nodes:[{id:'title',kind:'text',box:[100,120,1200,220],text:'Rotas do mar',size:120,font_id:'font:'+variant,color:p.ink,role:'title'},{id:'mark',kind:'rect',box:[100,500,600,12],fill:p.accent}]}]}],done:true};
}

test('a creation receives a direction, records it on the artwork and the owner memory blocks a blatant repeat',async t=>{
 environment(t);
 const first=await fixture(async()=>[]);let seen;
 await first.run('Crie um post sobre as rotas migratórias das tartarugas marinhas',async messages=>{
  const context=JSON.parse(messages.findLast(m=>m.role==='user').content);
  seen=context.creative_context.art_direction_seed;
  assert.equal(seen.mode,'new');assert.ok(seen.typography.families.length>=1);
  assert.equal(context.creation_request.direction_seed,undefined,'the seed is sent once, inside creative_context');
  assert.equal(context.creation_request.recent_directions,undefined);
  return sceneFrom(seen);
 });
 assert.ok(first.task.context.proposal,JSON.stringify(first.task.context.last_failure));
 assert.ok(first.events.some(([event,value])=>event==='activity'&&value.phase==='art_direction'&&value.label.includes(seen.composition.name)));
 assert.equal((await first.run('aprovo')).status,'completed');
 const record=first.state.document.artboards[0].metadata.direction_record;
 assert.equal(record.id,seen.id);assert.equal(record.composition,seen.composition.id);assert.deepEqual(record.fonts,[seen.typography.families[0].family]);

 // Another document of the same owner: the memory changes the next direction
 // and the exact same fonts and ground are refused before any proposal.
 const second=await fixture(async()=>[record]);let next;
 await second.run('Crie um post sobre as rotas migratórias das tartarugas marinhas',async messages=>{
  next=JSON.parse(messages.findLast(m=>m.role==='user').content).creative_context.art_direction_seed;
  assert.notEqual(next.composition.id,seen.composition.id);
  assert.ok(next.avoid.recent_fonts.includes(seen.typography.families[0].family));
  const repeated=sceneFrom(seen);repeated.tools[0].artboards[0].background=record.backgrounds[0];return repeated;
 });
 assert.equal(second.task.context.last_failure?.code,'DESIGN_DIRECTION_REPEATED');assert.equal(second.task.context.proposal,undefined);
});

test('a failing memory lookup never blocks creation',async t=>{
 environment(t);
 const f=await fixture(async()=>{throw new Error('database unavailable');});
 await f.run('Crie um post sobre café artesanal',async messages=>sceneFrom(JSON.parse(messages.findLast(m=>m.role==='user').content).creative_context.art_direction_seed));
 assert.ok(f.task.context.proposal,JSON.stringify(f.task.context.last_failure));
});
