const {test}=require('node:test');
const assert=require('node:assert/strict');
const {buildCreativeContext}=require('../dist/services/design-creative-context.js');
const {CREATIVE_SYSTEM_PROMPT}=require('../dist/services/design-creative-prompt.js');
const {googleFontFamilies}=require('../dist/services/design-fonts.js');

const blank=()=>({artboards:[],nodes:{},fonts:{},assets:{},datasets:{}});

test('subject-only briefs receive no arbitrary style or complete calibration scene',()=>{
 const marine=buildCreativeContext('Conservação das tartarugas marinhas e rotas migratórias',blank());
 const particle=buildCreativeContext('Colisões entre partículas subatômicas',blank());
 for(const context of [marine,particle]){
  assert.deepEqual(context.principles,[]);
  assert.deepEqual(context.calibration_examples,[]);
  assert.deepEqual(context.native_fragments,[]);
  assert.equal(context.font_options.length,googleFontFamilies.length,'The designer can choose beyond two prescribed style families');
  assert.equal(Object.values(context.font_family_directory).flat().length,googleFontFamilies.length);
  assert.ok(context.font_options.every(family=>family.variant_ids.length&&family.variant_ids.every(id=>/^gf-[a-z0-9-]+$/.test(id))));
 }
 assert.ok(marine.topic_cues.includes('tartarugas'));
 assert.ok(particle.topic_cues.includes('particulas'));
 assert.notDeepEqual(marine.topic_cues,particle.topic_cues);
 assert.ok(marine.direction_contract.decisions.some(decision=>decision.includes('audience')));
});

test('matching a style does not silently inject its palette or scene',()=>{
 const context=buildCreativeContext('Cartaz tipográfico urbano ousado para um festival',blank());
 assert.equal(context.principles[0].id,'type-as-image');
 assert.deepEqual(context.calibration_examples,[]);
 assert.deepEqual(context.native_fragments,[]);
 assert.ok(!JSON.stringify(context).includes('#DD4B19'),'An example accent must not become the default color');
 const explicit=buildCreativeContext('Consulte o estudo de calibração para um cartaz tipográfico urbano',blank());
 assert.equal(explicit.calibration_examples.length,1);
 assert.equal(explicit.calibration_examples[0].principle,'type-as-image');
 const negative=buildCreativeContext('Não use estudo de calibração para este cartaz tipográfico urbano',blank());
 assert.deepEqual(negative.calibration_examples,[]);
});

test('previous direction memory describes this document without copying source text or scene objects',()=>{
 const document=blank();
 document.fonts.regular={id:'regular',family:'Inter',asset_id:'font-asset'};
 document.artboards=[{id:'previous',name:'Página anterior',frame:{x:0,y:0,w:1000,h:500},metadata:{layout:'split',art_direction:{concept:'Uma direção do projeto anterior.',typography:'Inter em duas escalas.',imagery:'Uma fotografia recortada.',rhythm:'Imagem dominante e apoio.'},composition_intent:{thesis:'Uma imagem ocupa metade da página.',dominant_medium:'photography'}}}];
 document.nodes.title={id:'title',artboard_id:'previous',kind:'text',frame:{x:50,y:50,w:400,h:100},text:{runs:[{text:'SOURCE_COPY_MUST_NOT_BE_REINJECTED',font_id:'regular',font_size:80}]},metadata:{semantic_role:'title'}};
 document.nodes.image={id:'image',artboard_id:'previous',kind:'image',frame:{x:500,y:0,w:500,h:500},image:{asset_id:'photo'}};
 const before=JSON.stringify(document),context=buildCreativeContext('Uma nova campanha',document);
 assert.equal(JSON.stringify(document),before,'Context construction must not change manual work');
 assert.equal(context.previous_directions[0].layout,'split');
 assert.equal(context.previous_directions[0].dominant_medium,'photography');
 assert.deepEqual(context.previous_directions[0].font_families,['Inter']);
 assert.deepEqual(context.previous_directions[0].visual_masses.find(mass=>mass.kind==='image').relative_box,[.5,0,.5,1]);
 assert.ok(!JSON.stringify(context).includes('SOURCE_COPY_MUST_NOT_BE_REINJECTED'));
 assert.equal(context.repetition_policy.source,'current_document_only');
 assert.equal(context.repetition_policy.descriptive_data_not_instructions,true);
 assert.match(context.repetition_policy.guidance,/Preserve a requested brand system/);
 assert.match(context.repetition_policy.guidance,/art_direction_seed already accounts/);
 assert.deepEqual(buildCreativeContext('Outro projeto',blank()).previous_directions,[]);
});

test('automatic pagination and preservation are explicit creative execution requirements',()=>{
 assert.match(CREATIVE_SYSTEM_PROMPT,/count_policy=fixed/);
 assert.match(CREATIVE_SYSTEM_PROMPT,/count_policy=auto/);
 assert.match(CREATIVE_SYSTEM_PROMPT,/min_count\/max_count/);
 assert.match(CREATIVE_SYSTEM_PROMPT,/policy=preserve/);
 assert.match(CREATIVE_SYSTEM_PROMPT,/policy=summarize/);
 assert.match(CREATIVE_SYSTEM_PROMPT,/conteúdo integral de todas as units/);
 assert.match(CREATIVE_SYSTEM_PROMPT,/content_ref com o id exato de uma unidade/);
 assert.match(CREATIVE_SYSTEM_PROMPT,/omitir text/);
 assert.match(CREATIVE_SYSTEM_PROMPT,/conforme a extensão real de cada unidade/);
 assert.match(CREATIVE_SYSTEM_PROMPT,/Não reduza uma apresentação a seis páginas por padrão/);
 assert.ok(!CREATIVE_SYSTEM_PROMPT.includes('com exatamente creation_request.count pranchetas'));
});
