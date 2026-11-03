const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{randomUUID}=require('node:crypto');
const {referenceSchema,referenceBrief}=require('../dist/services/reference-contract.js');
const {visualAnatomySchema}=require('../dist/services/design-visual-anatomy.js');
const {selectChatVisualReferences}=require('../dist/services/design-briefing-model.js');
const {buildCreativeContext}=require('../dist/services/design-creative-context.js');
const {compileScene}=require('../dist/services/design-scene.js');
const {reviewComposition}=require('../dist/services/design-composition-intent.js');
const {compositionLayers}=require('../dist/services/design-composition-intent.js');
const {fitSceneTypography}=require('../dist/services/design-scene-typography.js');
const {designCore}=require('../dist/services/design-core.js');
const {runDesignAgentTurn}=require('../dist/services/design-agent.js');
const {planHash}=require('../dist/services/design-proposals.js');
const {designFunctions}=require('../dist/services/design-agent-functions.js');
const example=()=>JSON.parse(fs.readFileSync(path.resolve(__dirname,'../../docs/references/reference.example.json'),'utf8'));
const region=(id,priority=3)=>({id,role:id,kind:'typography',frame:{x:.1,y:.2,w:.8,h:.3},description:'Texto amplo com escala editorial.',layer_order:10,intentional_overlap:false,priority});
const anatomy=()=>({aspect_ratio:{width:4,height:5},focal_point:'A palavra principal ocupa a massa dominante.',reading_order:['title','support'],regions:[region('title',1),region('support',3)],relationships:[{from:'title',to:'support',relation:'contrast',purpose:'Escala do título contrasta com texto de apoio.'}],negative_space:'A área inferior cria uma pausa visual.',adaptation_rules:['Recompor quebras ao mudar a proporção.']});
const direction={concept:'A ideia ganha presença pela tipografia e pelo espaço.',typography:'Manrope em duas escalas com papéis claros.',imagery:'Somente tipografia editável e um traço vetorial.',rhythm:'Foco no título, apoio curto e pausa na parte inferior.',palette:{paper:'#F4EFE4',ink:'#182D25',accent:'#ED572E',muted:'#676F66',card:'#D4DECF',alternate:'#F3C75B'}};
const intent=()=>({thesis:'Duas escalas de texto criam foco e leitura editorial.',dominant_medium:'typography',focal_nodes:['title'],reading_order:['title','support'],negative_space:'Pausa abaixo da mensagem, agrupada no eixo esquerdo.',typography_policy:'fit',flow_policy:'reading_order',overlaps:[],bleed_nodes:[],reference_adaptations:[]});
const scene=()=>({title:'Uma ideia ganha forma',direction,artboards:[{name:'Cartaz editorial',width:1080,height:1350,background:'#F4EFE4',intent:intent(),nodes:[{id:'title',kind:'text',box:[72,210,936,300],text:'Dê forma.',font_id:'font:manrope',size:120,color:'#182D25',role:'title',text_style:{wrap:false,line_height:1.1}},{id:'support',kind:'text',box:[76,650,800,120],text:'Uma conversa. Um novo começo.',font_id:'font:manrope',size:32,color:'#182D25',role:'body'}]}]});
function env(t,values){const before={};for(const [key,value]of Object.entries(values)){before[key]=process.env[key];process.env[key]=value;}t.after(()=>{for(const [key,value]of Object.entries(before))if(value===undefined)delete process.env[key];else process.env[key]=value;});}

test('visual anatomy validates real relationships and stays compatible with existing references',()=>{
 assert.equal(visualAnatomySchema.safeParse(anatomy()).success,true);
 const broken=anatomy();broken.relationships[0].to='invented';assert.equal(visualAnatomySchema.safeParse(broken).success,false);
 const duplicate=anatomy();duplicate.regions[1].id='title';assert.equal(visualAnatomySchema.safeParse(duplicate).success,false);
 assert.equal(referenceSchema.safeParse(example()).success,true);
});

test('reference excerpts select a relevant later study and an essential last region, not the first eight',()=>{
 const value=example(),original=structuredClone(value.layout_studies[0]);
 value.layout_studies=Array.from({length:5},(_,index)=>({...structuredClone(original),name:'Estudo '+index,purpose:'Composição horizontal para conteúdo.',aspect_ratio:{width:16,height:9},regions:Array.from({length:38},(_,i)=>({...region('detail-'+i,5),kind:'shape'}))}));
 const poster=value.layout_studies.at(-1);poster.name='Cartaz tipográfico vertical';poster.purpose='Pôster vertical editorial de tipografia expressiva.';poster.aspect_ratio={width:4,height:5};poster.regions.push(region('headline',1),{...region('subject',1),kind:'image',intentional_overlap:true});poster.reading_order=['headline','subject'];poster.relationships=[{from:'headline',to:'subject',relation:'overlap',purpose:'O sujeito recortado atravessa a tipografia sem esconder a mensagem.'}];
 const before=JSON.stringify(value),brief=referenceBrief('ref-real',4,value,{text:'Cartaz tipográfico vertical editorial',width:1080,height:1350});
 assert.equal(brief.studies[0].name,poster.name);assert.ok(brief.studies[0].regions.some(region=>region.id==='headline'));assert.ok(brief.studies[0].regions.some(region=>region.id==='subject'));assert.deepEqual(brief.studies[0].relationships,poster.relationships);assert.ok(brief.studies[0].selection.omitted_regions>0);assert.equal(JSON.stringify(value),before);assert.ok(JSON.stringify(brief).length<=14000);
});

test('maximal accepted reference input remains bounded with truthful omissions and no dangling relationships',()=>{
 const value=example();for(const key of ['typography','composition','imagery','effects'])value.art_direction[key]=Array.from({length:24},()=>('palavra '.repeat(150)).slice(0,1200));value.reusable_principles=value.art_direction.typography;value.uncertainties=value.art_direction.typography;
 const original=value.layout_studies[0];value.layout_studies=Array.from({length:12},()=>({...structuredClone(original),purpose:'p'.repeat(2000),focal_point:'f'.repeat(600),negative_space:'n'.repeat(600),regions:Array.from({length:40},(_,i)=>({...region('region-'+i),description:'d'.repeat(2000),typography:'t'.repeat(600),image_treatment:'i'.repeat(600)})),relationships:Array.from({length:40},()=>({from:'region-0',to:'region-1',relation:'contrast',purpose:'r'.repeat(600)}))}));
 assert.equal(referenceSchema.safeParse(value).success,true);
 const brief=referenceBrief(randomUUID(),3,value);assert.ok(JSON.stringify(brief).length<=14000);
 for(const study of brief.studies){const ids=new Set(study.regions.map(region=>region.id));assert.equal(study.selection.omitted_regions,40-study.regions.length);assert.ok(study.relationships.every(link=>ids.has(link.from)&&ids.has(link.to)));}
});

test('cached image selection retains relevant anatomy and supports descriptions made before this change',()=>{
 const legacy={id:'old',name:'Editorial',summary:'Cartaz tipográfico editorial',palette:['#123456'],typography:'Condensada',layout:'Editorial',imagery:'Sem imagem',adaptation:'Priorizar mensagem',uncertainties:[]};
 const refs=[{...legacy,anatomy:anatomy()},...Array.from({length:5},(_,i)=>({...legacy,id:'irrelevant-'+i,summary:'Casamento floral',typography:'Clássico',layout:'Floral'}))];
 const selected=selectChatVisualReferences(refs,{text:'cartaz tipográfico editorial'});assert.equal(selected.length,3);assert.equal(selected[0].id,'old');assert.deepEqual(selected[0].anatomy.relationships,refs[0].anatomy.relationships);assert.deepEqual(selectChatVisualReferences([legacy])[0],legacy);
});

test('creative context exposes real font variants and vocabulary without imposing a coordinate template',async()=>{
 const doc=(await designCore({action:'create',id:randomUUID()})).document;
 const loud=buildCreativeContext('cartaz tipográfico urbano ousado festival',doc,[{width:1080,height:1350}]);
 const quiet=buildCreativeContext('clássico elegante luxo serifas minimalista',doc);
 assert.equal(loud.principles[0].id,'type-as-image');assert.equal(quiet.principles[0].id,'quiet-editorial');assert.notDeepEqual(loud.principles,quiet.principles);
 assert.ok(loud.font_options.some(family=>family.family==='Anton'));assert.ok(loud.font_options.flatMap(f=>f.variants).every(v=>v.font_id==='font:'+v.variant_id));assert.equal(loud.principles.some(p=>'nodes' in p||'layout' in p),false);
 const tool=designFunctions.find(tool=>tool.function.name==='compose_scene');assert.ok(tool.function.parameters.properties.artboards.items.required.includes('intent'));
});

async function compile(plan){const doc=(await designCore({action:'create',id:randomUUID()})).document,parts=compileScene(doc,plan,randomUUID(),randomUUID());return (await designCore({action:'apply',document:doc,base_version:doc.version,transaction_id:randomUUID(),actor:'user',operations:parts.flatMap(p=>p.operations)})).document;}
test('native scene persists the real design intent and rejects invented object relationships',async()=>{
 const plan=scene(),document=await compile(plan),board=document.artboards[0];assert.deepEqual(board.metadata.composition_intent,plan.artboards[0].intent);assert.equal(reviewComposition(document).issues.length,0);
 const before=planHash(plan);plan.artboards[0].intent.thesis='Uma nova direção com outra intenção.';assert.notEqual(planHash(plan),before);
 plan.artboards[0].intent.focal_nodes=['missing'];await assert.rejects(compile(plan),e=>e.code==='DESIGN_COMPOSITION_TARGET');
});
test('composition diagnostics distinguish an accidental text collision from a declared typographic overlap',async()=>{
 const plan=scene();plan.artboards[0].nodes[1].box=[80,300,800,120];
 assert.ok(reviewComposition(await compile(plan)).issues.some(issue=>issue.code==='COMPOSITION_TEXT_COLLISION'));
 plan.artboards[0].intent.overlaps=[{front:'support',back:'title',purpose:'Sobreposição tipográfica deliberada.'}];assert.equal(reviewComposition(await compile(plan)).issues.some(issue=>issue.code==='COMPOSITION_TEXT_COLLISION'),false);
 const broken=scene();broken.artboards[0].intent.dominant_medium='photography';assert.ok(reviewComposition(await compile(broken)).issues.some(issue=>issue.code==='COMPOSITION_IMAGE_PROMISE'));
});
test('semantic layers resolve omitted z indexes while explicit layers and legacy scenes remain intact',()=>{
 const nodes=[{id:'title',kind:'text'},{id:'art',kind:'path'}],planned={...intent(),overlaps:[{front:'title',back:'art',purpose:'Texto na frente do grafismo.'}]};
 const layers=compositionLayers(nodes,planned);assert.ok(layers.get('title')>layers.get('art'));assert.equal(compositionLayers(nodes).get('title'),0);
 const explicit=compositionLayers([{...nodes[0],z_index:1},{...nodes[1],z_index:2}],planned);assert.equal(explicit.get('title'),1);assert.equal(explicit.get('art'),2);
 const cycle={...planned,overlaps:[...planned.overlaps,{front:'art',back:'title',purpose:'Uma contradição.'}]};assert.throws(()=>compositionLayers(nodes,cycle),e=>e.code==='DESIGN_COMPOSITION_CYCLE');
});
test('bounded typography fitting preserves words and scale hierarchy, with reading-order flow and strict opt-out',async()=>{
 const plan=scene(),board=plan.artboards[0];board.nodes[0].box=[72,210,936,110];board.nodes[1].box=[76,260,800,120];const doc=await compile(plan),fit=await fitSceneTypography(plan,doc,[doc.artboards[0].id]),result=fit.scene.artboards[0];
 assert.ok(fit.changes.some(change=>change.kind==='fit'));assert.ok(fit.changes.some(change=>change.kind==='flow'));assert.equal(result.nodes[0].text,board.nodes[0].text);assert.ok(result.nodes[0].size>=120*.65);assert.ok(result.nodes[0].size<120);assert.ok(Math.abs(result.nodes[0].size/result.nodes[1].size-120/32)<.01);assert.ok(result.nodes[1].box[1]>=result.nodes[0].box[1]+result.nodes[0].box[3]);
 board.intent.typography_policy='strict';board.intent.flow_policy='fixed';assert.equal((await fitSceneTypography(plan,doc,[doc.artboards[0].id])).changes.length,0);
});
test('calibration examples are complete native scenes with real declared fonts, not reference bitmaps',async()=>{
 const examples=require('../dist/services/design-calibration-examples.json'),{scenePlanSchema}=require('../dist/services/design-scene.js'),{prepareSceneResources}=require('../dist/services/design-scene-resources.js');
 for(const example of examples){const plan=scenePlanSchema.parse(example.scene);assert.ok(plan.artboards[0].nodes.length>=10);assert.ok(!plan.artboards[0].nodes.some(node=>node.kind==='image'));const base=(await designCore({action:'create',id:randomUUID()})).document,prepared=await prepareSceneResources(base,plan);assert.ok(prepared.operations.length);assert.doesNotThrow(()=>compileScene(prepared.document,prepared.scene,randomUUID(),randomUUID()));}
});

async function agentFixture(){
 let state={document:(await designCore({action:'create',id:randomUUID()})).document,canUndo:false,canRedo:false};const task={id:randomUUID(),status:'running',context:{}},principal={kind:'user',role:'member',id:randomUUID()},events=[];
 const run=(message,model,extra={})=>runDesignAgentTurn({input:{message_id:randomUUID(),message,...extra},principal,state,task,emit:(event,value)=>events.push({event,value})},{core:designCore,model,checkpoint:async()=>{},references:async()=>[{id:'actual-reference',revision:2,title:'Editorial manual',studies:[anatomy()]}],mutate:async(input)=>{const result=await designCore({action:'apply',document:state.document,base_version:input.base_version,transaction_id:input.operation_id,actor:'agent',operations:input.operations,editable_node_ids:input.editable_node_ids});state={document:result.document,receipt:result.receipt,canUndo:true,canRedo:false};return state;}});
 return {run,task,events,get state(){return state;}};
}
test('real agent carries reference anatomy into an exact approved scene and executes without another model call',async t=>{
 env(t,{DESIGN_FREE_COMPOSITION:'1',DESIGN_ART_DIRECTION_APPROVAL:'1'});const f=await agentFixture();let calls=0;const plan=scene();plan.artboards[0].intent.reference_adaptations=[{reference_id:'actual-reference',principle:'Contraste de escala e pausa visual.',application:'Título dominante e apoio agrupado abaixo.',node_ids:['title','support']}];
 const result=await f.run('Crie um cartaz tipográfico editorial de 1080 x 1350 px sobre o OutDeck',async messages=>{calls++;const context=JSON.parse(messages.findLast(m=>m.role==='user').content),system=messages[0].content;assert.equal(context.creative_context.mode,'art_directed_free_scene');assert.equal(context.reference_ideas[0].studies[0].relationships[0].relation,'contrast');assert.ok(!system.includes('Cada slide exige subtítulo'));assert.ok(!system.includes('principal ferramenta de criação'));return {tools:[{name:'compose_scene',...plan}],done:true};});
 assert.equal(result.status,'waiting');assert.equal(Object.keys(f.state.document.nodes).length,0);assert.ok(f.task.context.proposal.summary.includes(plan.artboards[0].intent.thesis));
 const proposal=f.task.context.proposal;
 const approval=await f.run('Aprovar e criar',async()=>{throw Error('Approval must reuse exact cached plan');},{proposal_action:{action:'approve',proposal_id:proposal.id,revision:proposal.revision}});
 assert.equal(approval.status,'completed');assert.equal(calls,1);assert.equal(f.state.document.artboards[0].metadata.composition_intent.reference_adaptations[0].reference_id,'actual-reference');
});
test('scene preflight refuses clipped text and a fabricated photography promise before approval, then accepts the repaired scene',async t=>{
 env(t,{DESIGN_FREE_COMPOSITION:'1',DESIGN_ART_DIRECTION_APPROVAL:'1',DESIGN_AGENT_MAX_MODEL_CALLS_PER_TURN:'3'});const f=await agentFixture();let calls=0;
 const result=await f.run('Crie um cartaz tipográfico 1080 x 1350 px para o OutDeck',async messages=>{calls++;const plan=scene();if(calls===1)plan.artboards[0].intent.dominant_medium='photography';if(calls===2){assert.ok(messages.some(m=>m.role==='tool'&&m.content.includes('DESIGN_COMPOSITION_MISMATCH')));plan.artboards[0].nodes[0].box=[72,210,100,20];}if(calls===3)assert.ok(messages.some(m=>m.role==='tool'&&m.content.includes('DESIGN_SCENE_TYPOGRAPHY')));return {tools:[{name:'compose_scene',...plan}],done:true};});
 assert.equal(calls,3);assert.equal(result.status,'waiting');assert.equal(f.task.context.proposal?.status,'proposed');assert.equal(Object.keys(f.state.document.nodes).length,0);
});
test('one native proposal can declare a display font and commits it only with the approved scene',async t=>{
 env(t,{DESIGN_FREE_COMPOSITION:'1',DESIGN_ART_DIRECTION_APPROVAL:'1'});const f=await agentFixture(),plan=scene();let calls=0;
 plan.resources={fonts:['gf-anton-400-normal'],svgs:[],images:[]};plan.artboards[0].nodes[0].font_id='font:gf-anton-400-normal';
 const proposed=await f.run('Crie um cartaz tipográfico de 1080 x 1350 px sobre o OutDeck',async()=>{calls++;return {tools:[{name:'compose_scene',...plan}],done:true};});
 assert.equal(proposed.status,'waiting');assert.equal(f.state.document.fonts['font:gf-anton-400-normal'],undefined);assert.equal(f.task.context.generation_plan.resource_operations.length,2);
 const proposal=f.task.context.proposal;assert.ok(proposal);
 const approved=await f.run('Aprovar e criar',async()=>{throw Error('A declared font must not require another model call');},{proposal_action:{action:'approve',proposal_id:proposal.id,revision:proposal.revision}});
 assert.equal(approved.status,'completed');assert.equal(calls,1);assert.equal(f.state.document.fonts['font:gf-anton-400-normal'].family,'Anton');assert.ok(f.task.context.composition_review);
});
