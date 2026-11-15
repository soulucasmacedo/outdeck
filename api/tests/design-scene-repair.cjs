// Real failures from the live generation model (14–15/11): nearly valid scenes
// that strict validation discarded. The repair pass fixes form, never content.
const {test}=require('node:test'),assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
const {repairSceneArguments,resolveFontReference}=require('../dist/services/design-scene-repair.js');
const {scenePlanSchema}=require('../dist/services/design-scene.js');
const {runDesignAgentTurn}=require('../dist/services/design-agent.js');
const {designCore}=require('../dist/services/design-core.js');

const direction={concept:'A rota migratória atravessa a página como um fio de água.',typography:'Serifada expressiva com apoio sóbrio.',imagery:'Linhas de rota e campos de cor.',rhythm:'Uma ideia por página.',palette:{paper:'#F4EFE6',ink:'#14213D',accent:'#E76F51',muted:'#6B705C',card:'#E9E2D0',alternate:'#2A9D8F'}};
const parse=value=>{const {name,...scene}=value;return scenePlanSchema.parse(scene);};
const base=()=>({name:'compose_scene',title:'Rotas do mar',direction:structuredClone(direction),artboards:[{name:'Abertura',width:1080,height:1080,background:'#F4EFE6',
 intent:{thesis:'A rota é o herói.',dominant_medium:'typography',focal_nodes:['title'],reading_order:['title','body'],negative_space:'Céu aberto acima do título.'},
 nodes:[{id:'title',kind:'text',box:[80,120,900,300],text:'Rotas do mar',size:120,role:'title'},{id:'body',kind:'text',box:[80,500,900,200],text:'Texto de apoio com a mensagem completa.',size:32,role:'body'}]}]});

test('the production failures are repaired into a valid scene',()=>{
 const digital=base();digital.artboards[0].intent.dominant_medium='digital';
 const carousel=base();delete carousel.artboards[0].intent.negative_space;carousel.artboards[0].nodes[1].vertical_align='center';
 for(const scene of [digital,carousel]){
  assert.throws(()=>parse(scene),'the raw model output is invalid');
  const {value,repairs}=repairSceneArguments(scene);
  assert.ok(repairs.length);parse(value);
 }
 assert.equal(repairSceneArguments(digital).value.artboards[0].intent.dominant_medium,'mixed');
 const fixed=repairSceneArguments(carousel).value;
 assert.equal(fixed.artboards[0].nodes[1].text_style.vertical_align,'middle');
 assert.ok(fixed.artboards[0].intent.negative_space.length>0);
});

test('CSS-like keys, colours, font families and geometry are mapped instead of discarded',()=>{
 const scene=base(),node=scene.artboards[0].nodes[0];
 Object.assign(node,{font:'Anton',font_weight:400,opacity:80,color:'rgb(20, 33, 61)',line_height:0.9,shadow:'0 2px 4px'});
 scene.artboards[0].nodes.push({id:'band one',type:'rectangle',x:0,y:900,width:1080,height:'180',background:'#e76',border_radius:-4});
 scene.resources={fonts:['Space Grotesk','gf-inter-400-normal','Não existe'],extra:true};
 scene.artboards[0].intent.focal_nodes=['title','ghost'];scene.artboards[0].intent.overlaps=[{front:'title',back:'band one'}];
 const {value,repairs}=repairSceneArguments(scene),parsed=parse(value);
 const [title,,band]=parsed.artboards[0].nodes;
 assert.equal(title.font_id,'font:gf-anton-400-normal');assert.equal(title.style.opacity,.8);assert.equal(title.color,'#14213d');assert.equal(title.text_style.line_height,.9);
 assert.equal(band.id,'band-one');assert.equal(band.kind,'rect');assert.deepEqual(band.box,[0,900,1080,180]);assert.equal(band.fill,'#ee7766');assert.equal(band.radius,0);
 assert.deepEqual(parsed.artboards[0].intent.focal_nodes,['title']);assert.deepEqual(parsed.artboards[0].intent.overlaps.map(o=>[o.front,o.back]),[['title','band-one']]);
 assert.ok(parsed.resources.fonts.includes('gf-inter-400-normal'));assert.ok(parsed.resources.fonts.some(id=>id.startsWith('gf-spacegrotesk-')));assert.equal(parsed.resources.fonts.length,2);
 assert.ok(repairs.includes('artboards.0.nodes.0.shadow:removed'));
});

test('missing direction and palette entries are completed from the chosen direction',()=>{
 const scene=base();delete scene.direction;
 const palette={paper:'#101820',ink:'#F2F2F2',accent:'#FEE715',muted:'#9AA0A6',card:'#1B2631',alternate:'#3A86FF'};
 const parsed=parse(repairSceneArguments(scene,{palette}).value);
 assert.deepEqual(parsed.direction.palette,Object.fromEntries(Object.entries(palette).map(([k,v])=>[k,v])));
 const partial=base();partial.direction.palette={paper:'#fff',ink:'#000'};
 const done=parse(repairSceneArguments(partial,{palette}).value).direction.palette;
 assert.equal(done.paper,'#ffffff');assert.equal(done.accent,'#FEE715');
});

test('content is never shortened and unrepairable structure still fails',()=>{
 const scene=base(),long='Parágrafo integral. '.repeat(300);scene.artboards[0].nodes[1].text=long;scene.artboards[0].nodes[1].content='ignored';
 assert.equal(repairSceneArguments(scene).value.artboards[0].nodes[1].text,long);
 const broken=base();delete broken.artboards[0].nodes[0].box;
 assert.throws(()=>parse(repairSceneArguments(broken).value));
});

test('font references resolve only to real catalog variants or document ids',()=>{
 assert.equal(resolveFontReference('gf-anton-400-normal'),'font:gf-anton-400-normal');
 assert.match(resolveFontReference('Space Grotesk Bold',700),/^font:gf-spacegrotesk-700-normal$/);
 assert.equal(resolveFontReference('font:manrope-custom'),'font:manrope-custom');
 assert.equal(resolveFontReference('Fonte Inventada'),undefined);
 assert.equal(resolveFontReference('font:manrope',undefined,new Set(['font:manrope'])),'font:manrope','a registered document font is never remapped');
 const scene=base();scene.artboards[0].nodes[0].font_id='font:manrope';
 assert.equal(repairSceneArguments(scene,{documentFonts:['font:manrope']}).value.artboards[0].nodes[0].font_id,'font:manrope');
});

function environment(t){const keys=['DESIGN_FREE_COMPOSITION','DESIGN_ART_DIRECTION_APPROVAL','DESIGN_AGENT_MAX_MODEL_CALLS_PER_TURN'],old=Object.fromEntries(keys.map(k=>[k,process.env[k]]));delete process.env.DESIGN_FREE_COMPOSITION;process.env.DESIGN_ART_DIRECTION_APPROVAL='1';process.env.DESIGN_AGENT_MAX_MODEL_CALLS_PER_TURN='1';t.after(()=>{for(const[k,v]of Object.entries(old))if(v===undefined)delete process.env[k];else process.env[k]=v;});}

test('the agent turns the live failure into a proposal within a single model call',async t=>{
 environment(t);
 let state={document:(await designCore({action:'create',id:randomUUID()})).document,canUndo:false,canRedo:false};
 const task={id:randomUUID(),status:'running',context:{}},events=[];let calls=0;
 await runDesignAgentTurn({input:{message_id:randomUUID(),message:'Crie um post sobre a migração das tartarugas marinhas'},state,task,principal:{kind:'user',id:randomUUID(),role:'member'},emit:(e,v)=>events.push([e,v])},{
  recentDirections:async()=>[],checkpoint:async()=>{},mutate:async()=>{throw Error('a proposal must not mutate');},
  model:async()=>{calls++;const scene=base();scene.artboards[0].intent.dominant_medium='digital';delete scene.artboards[0].intent.negative_space;scene.artboards[0].nodes[0].font='Abril Fatface';scene.artboards[0].nodes[1].vertical_align='center';return {tools:[scene],done:true};},
 });
 assert.equal(calls,1);
 assert.ok(task.context.proposal,JSON.stringify(task.context.last_failure));
 assert.ok(events.some(([e,v])=>e==='activity'&&v.phase==='scene_repair'));
});
