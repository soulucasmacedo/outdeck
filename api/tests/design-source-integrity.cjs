const {test}=require('node:test');
const assert=require('node:assert/strict');
const {MAX_DESIGN_MESSAGE_CHARACTERS,MAX_DESIGN_BRIEF_CHARACTERS}=require('@outdeck/design-model');
const {selectConversationHistory,extendDesignBrief}=require('../dist/services/design-conversation.js');
const {composeSlide}=require('../dist/services/design-composition.js');
const {beginDesignAgentTurn}=require('../dist/services/design-agent-store.js');
const {registerDesignFont}=require('../dist/services/design-fonts.js');
const {measureDesignText}=require('../dist/services/design-text-metrics.js');

test('long supplied text keeps the middle, final paragraph and exact repeated characters',()=>{
 const source='Primeiro capítulo.\n'+'Conteúdo fornecido. '.repeat(1200)+'\nMARCADOR NO MEIO\n'+'Dados e explicações. '.repeat(1000)+'\nÚltimo capítulo.';
 assert.ok(source.length>32000&&source.length<MAX_DESIGN_MESSAGE_CHARACTERS);
 const brief=extendDesignBrief('Crie a apresentação com todo o texto.',source);
 assert.equal(brief,'Crie a apresentação com todo o texto.\n'+source);
 assert.equal(extendDesignBrief(brief,source),brief,'An identical retried source must not be duplicated');
 assert.equal(extendDesignBrief(source,source),source);
});

test('conversation budget keeps the latest complete source instead of clipping the turn',()=>{
 const source='ABERTURA\n'+'x'.repeat(48000)+'\nFECHAMENTO';
 const selected=selectConversationHistory([{message:source,reply:'Resposta completa.'},{message:'anterior',reply:'antiga'}],1000);
 assert.deepEqual(selected,[{message:source,reply:'Resposta completa.'}]);
});

test('brief overflow is an explicit recoverable error rather than an omitted middle',()=>{
 const original='a'.repeat(MAX_DESIGN_BRIEF_CHARACTERS-10);
 assert.throws(()=>extendDesignBrief(original,'Texto adicional que ultrapassa o limite.'),error=>error.code==='DESIGN_BRIEF_LIMIT'&&error.status===413);
 assert.equal(original.length,MAX_DESIGN_BRIEF_CHARACTERS-10);
});

test('oversized transport input is rejected before acquiring a database connection',async()=>{
 await assert.rejects(beginDesignAgentTurn('unused',{id:'unused'},{message_id:'unused',message:'x'.repeat(MAX_DESIGN_MESSAGE_CHARACTERS+1)}),error=>error.code==='DESIGN_MESSAGE_LIMIT'&&error.status===413);
});

test('legacy cover, closing and statement retain every supplied item body as editable text',()=>{
 const document={id:'source',title:'Texto fornecido',version:0,artboards:[],nodes:{},assets:{},fonts:{'font:manrope':{id:'font:manrope',family:'Manrope',asset_id:'asset:manrope'}},datasets:{}};
 const board={id:'page',name:'Página',frame:{x:0,y:0,w:1600,h:900}};
 const items=Array.from({length:4},(_,i)=>({title:`Tópico ${i+1} explicado`,body:`Este parágrafo ${i+1} contém o conteúdo completo fornecido pelo usuário e deve continuar disponível no documento editável.`}));
 for(const layout of ['cover','closing','statement']){
  const recipe={layout,title:'Título original',subtitle:'Subtítulo original com uma explicação completa.',items};
  const operations=composeSlide(document,board,recipe,'citrus',0,1);
  const nodes=operations.filter(operation=>operation.op==='node.add').map(operation=>operation.node);
  const texts=nodes.filter(node=>node.kind==='text').flatMap(node=>node.text.runs.map(run=>run.text));
  for(const item of items){assert.ok(texts.includes(item.title),`${layout} dropped an item title`);assert.ok(texts.includes(item.body),`${layout} dropped an item body`);}
  for(const node of nodes){assert.ok(node.frame.x>=0&&node.frame.y>=0&&node.frame.x+node.frame.w<=1600&&node.frame.y+node.frame.h<=900,`${layout} placed content outside the page`);}
 }
});

test('preserved legacy item titles and bodies fit their frames using real font metrics',async()=>{
 const registration=await registerDesignFont('gf-inter-400-normal');
 const asset=registration.operations.find(operation=>operation.op==='asset.put').asset;
 const font=registration.operations.find(operation=>operation.op==='font.put').font;
 const document={id:'measured-source',title:'Conteúdo completo',version:0,artboards:[],nodes:{},assets:{[asset.id]:asset},fonts:{[font.id]:font},datasets:{}};
 const board={id:'page',name:'Página',frame:{x:0,y:0,w:1600,h:900}};
 const items=Array.from({length:4},(_,i)=>({title:(`Tópico ${i+1} com uma explicação específica e relevante para o tema. `).padEnd(65,'a').slice(0,65),body:('Este conteúdo fornecido deve ser preservado por inteiro, incluindo as explicações e os dados importantes. ').repeat(2).slice(0,150)}));
 for(const layout of ['cover','closing','statement']){
  const operations=composeSlide(document,board,{layout,title:'Uma mensagem relevante',subtitle:'Os tópicos completos precisam continuar legíveis.',items},'citrus',0,1);
  const nodes=operations.filter(operation=>operation.op==='node.add').map(operation=>operation.node);
  const preview={...document,artboards:[board],nodes:Object.fromEntries(nodes.map(node=>[node.id,node]))};
  for(const node of nodes.filter(node=>node.kind==='text'&&/:(?:visual-item|item-title|item-body)-/.test(node.id))){
   const metric=await measureDesignText(preview,node);
   assert.equal(metric.overflow_x,false,`${layout}: ${node.id} exceeds width`);
   assert.equal(metric.overflow_y,false,`${layout}: ${node.id} exceeds height`);
  }
 }
});
