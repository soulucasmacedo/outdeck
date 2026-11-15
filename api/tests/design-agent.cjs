// All provider calls are mocked. Tool execution uses the real compiled Rust core.
// This suite deliberately exercises the retained legacy recipe adapter.
process.env.DESIGN_FREE_COMPOSITION='0';
const assert=require('node:assert/strict');
const {test}=require('node:test');
const {randomUUID}=require('node:crypto');
const {runDesignAgentTurn,resolveAgentTarget}=require('../dist/services/design-agent.js');
const {designCore,DesignError}=require('../dist/services/design-core.js');
const {designAgentModel}=require('../dist/services/design-agent-model.js');
const {beginDesignAgentTurn,finishDesignAgentTurn}=require('../dist/services/design-agent-store.js');
const db=require('../dist/db/index.js');
const {createHash}=require('node:crypto');
const {mockEditReview}=require('./helpers/edit-review.cjs');
const principal={kind:'user',id:randomUUID(),email:'test@example.invalid',name:'Test',role:'member'};
const composition=count=>({reply:'',tools:[{name:'compose_deck',title:'OutDeck: ideias ganham forma',theme:'citrus',direction:{concept:'Da conversa ao design com objetos editáveis.',typography:'Títulos amplos e apoio legível.',imagery:'Grafismos vetoriais com sobreposição de cartões.',rhythm:'Alternar destaque, conteúdo e fechamento.',palette:{paper:'#F4F4EC',ink:'#19302B',accent:'#D5F470',muted:'#728077',card:'#E6E9DE',alternate:'#C7D6F3'}},slides:Array.from({length:count},(_,i)=>({layout:['cover','split','cards','statement','steps','closing'][i%6],title:i===0?'OutDeck, da ideia ao design':`Uma nova possibilidade ${i+1}`,subtitle:'Crie apresentações e peças editáveis no mesmo espaço.',items:[{title:'Conte sua ideia',body:'Uma conversa orienta a criação.'},{title:'Ajuste o design',body:'Texto, formas e efeitos editáveis.'},{title:'Compartilhe',body:'Escolha o formato de exportação.'}]}))}],done:true});

test('an operator may cap a turn at one model call without provider retries',async(t)=>{
  const previous=process.env.DESIGN_AGENT_MAX_MODEL_CALLS_PER_TURN;
  t.after(()=>{if(previous===undefined)delete process.env.DESIGN_AGENT_MAX_MODEL_CALLS_PER_TURN;else process.env.DESIGN_AGENT_MAX_MODEL_CALLS_PER_TURN=previous;});
  process.env.DESIGN_AGENT_MAX_MODEL_CALLS_PER_TURN='1';
  const f=await fixture();let calls=0;
  const result=await f.run('Improve the visual composition',{model:async()=>{calls++;return{tools:[{name:'inspect_scene'}],done:false};}});
  assert.equal(calls,1);assert.equal(result.status,'waiting');
  process.env.DESIGN_AGENT_MAX_MODEL_CALLS_PER_TURN='invalid';
  const invalid=await f.run('Improve the visual composition',{model:async()=>{calls++;return{tools:[],done:true};}});
  assert.equal(invalid.error_code,'DESIGN_AI_CONFIG');assert.equal(calls,1);
});

test('a malformed provider tool response is repaired before changing the document',async()=>{
  const f=await fixture(1,true);let calls=0;
  const result=await f.run('Altere a opacidade do card',{artboard_id:'board-1',model:async messages=>{
    calls++;
    if(calls===1)throw new DesignError(422,'DESIGN_TOOL_ARGUMENTS','Argumentos incompletos');
    assert.match(messages.at(-1).content,/DESIGN_TOOL_ARGUMENTS/);
    return {reply:'',tools:[{name:'apply_operations',summary:'Ajustar opacidade',operations:[{op:'node.update',id:'manual-card',patch:{style:{opacity:.5}}}]}],done:true};
  }});
  assert.equal(calls,2);assert.equal(result.status,'completed');assert.equal(f.calls.length,1);
  assert.equal(f.state.document.nodes['manual-card'].style.opacity,.5);
});

test('an unavailable optional image search lets the model continue with editable resources',async()=>{
 const f=await fixture(0);let calls=0;
 const result=await f.run('Crie uma arte para minha cafeteria',{model:async messages=>{
  calls++;if(calls===1)return {tools:[{name:'search_images',query:'coffee shop',orientation:'square'}],done:false};
  const tool=messages.findLast(message=>message.role==='tool');assert.match(tool.content,/DESIGN_MEDIA_UNAVAILABLE/);return composition(1);
 }});
 assert.equal(calls,2);assert.equal(result.status,'completed');assert.equal(f.state.document.artboards.length,1);
});

test('deck recipes reject invented business details and retain values supplied in natural language',async t=>{
 const old={DESIGN_FREE_COMPOSITION:process.env.DESIGN_FREE_COMPOSITION,DESIGN_ART_DIRECTION_APPROVAL:process.env.DESIGN_ART_DIRECTION_APPROVAL};
 Object.assign(process.env,{DESIGN_FREE_COMPOSITION:'0',DESIGN_ART_DIRECTION_APPROVAL:'1'});
 t.after(()=>{for(const[k,v]of Object.entries(old))if(v===undefined)delete process.env[k];else process.env[k]=v;});
 const f=await fixture(0);let calls=0;
 const result=await f.run('Crie um slide para divulgar a inauguração da cafeteria neste sábado.',{model:async messages=>{
  calls++;const answer=composition(1);
  if(calls===1)answer.tools[0].slides[0].subtitle='Neste sábado, às 10h, receba 20% de desconto.';
  else assert.ok(messages.some(message=>message.role==='tool'&&message.content.includes('DESIGN_FACT_UNSOURCED')));
  return answer;
 }});
 assert.equal(calls,2);assert.equal(result.status,'waiting');assert.equal(result.error_code,undefined);assert.equal(f.task.context.proposal?.status,'proposed');assert.equal(f.calls.length,0);
 const confirmed=await fixture(0);
 const allowed=await confirmed.run('Crie um slide para a cafeteria com vinte por cento de desconto, sábado às dez horas.',{model:async()=>{
  const answer=composition(1);answer.tools[0].slides[0].subtitle='Neste sábado, às 10h, receba 20% de desconto.';return answer;
 }});
 assert.equal(allowed.status,'waiting');assert.equal(allowed.error_code,undefined);assert.equal(confirmed.task.context.proposal?.status,'proposed');
});

test('an ordinary description can start a creation plan without a command phrase',async t=>{
  const old=process.env.DESIGN_ART_DIRECTION_APPROVAL;process.env.DESIGN_ART_DIRECTION_APPROVAL='1';
  t.after(()=>{if(old===undefined)delete process.env.DESIGN_ART_DIRECTION_APPROVAL;else process.env.DESIGN_ART_DIRECTION_APPROVAL=old;});
  const f=await fixture(0);const kinds=[];
  const result=await f.run('Minha empresa precisa se apresentar a investidores, com uma narrativa visual em duas páginas.',{model:async(messages,kind)=>{
    kinds.push(kind);
    if(kinds.length===1){
      assert.equal(JSON.parse(messages.at(-1).content).creation_request,undefined);
      return {reply:'',tools:[{name:'start_creation',count:3,format:'presentation'}],done:false};
    }
    const context=JSON.parse(messages.at(-1).content);
    assert.equal(context.creation_request.count,2,'The user quantity takes precedence over the model suggestion');
    assert.equal(context.edit_scope,'document');
    return composition(2);
  }});
  assert.deepEqual(kinds,['chat','generation']);assert.equal(result.status,'waiting');
  assert.equal(f.task.context.proposal.slides.length,2);assert.equal(f.calls.length,0);
});

test('an explicitly negated creation request stays conversational',async()=>{
 const f=await fixture(0);const result=await f.run('Não quero criar nada, só me explique como funciona',{model:async(messages,kind)=>{
  const context=JSON.parse(messages.at(-1).content);assert.equal(kind,'chat');assert.equal(context.discussion_only,true);assert.equal(context.creation_request,undefined);return {reply:'Você pode conversar para criar e editar peças.',tools:[],done:true};
 }});
 assert.equal(result.status,'completed');assert.equal(f.calls.length,0);assert.equal(f.task.context.generation_plan,undefined);
});

test('starting creation cannot be combined with a mutation in the same model response',async t=>{
  const old=process.env.DESIGN_ART_DIRECTION_APPROVAL;process.env.DESIGN_ART_DIRECTION_APPROVAL='1';
  t.after(()=>{if(old===undefined)delete process.env.DESIGN_ART_DIRECTION_APPROVAL;else process.env.DESIGN_ART_DIRECTION_APPROVAL=old;});
  const f=await fixture(1,true);let calls=0;
  const result=await f.run('Preciso de algo visual para apresentar meu serviço.',{artboard_id:'board-1',model:async()=>{
    calls++;
    if(calls===1)return {reply:'',tools:[{name:'start_creation',count:1},{name:'apply_operations',summary:'Não aplicar',operations:[{op:'node.remove',id:'manual-card'}]}],done:true};
    if(calls===2)return {reply:'',tools:[{name:'start_creation',count:1}],done:false};
    return composition(1);
  }});
  assert.equal(result.status,'waiting');assert.equal(f.calls.length,0);
  assert.ok(f.state.document.nodes['manual-card']);assert.equal(f.task.context.proposal.slides.length,1);
});

test('starting creation can share a batch with a read-only image search',async t=>{
 const old=process.env.DESIGN_ART_DIRECTION_APPROVAL;process.env.DESIGN_ART_DIRECTION_APPROVAL='1';
 t.after(()=>{if(old===undefined)delete process.env.DESIGN_ART_DIRECTION_APPROVAL;else process.env.DESIGN_ART_DIRECTION_APPROVAL=old;});
 const f=await fixture(0);let calls=0,searches=0;
 const outcome=await f.run('Minha cafeteria inaugura sábado, quero divulgar no Instagram.',{
  media:async(method,path)=>{assert.equal(method,'GET');assert.match(path,/pexels\/search/);searches++;return {photos:[]};},
  model:async(messages,kind)=>{
   calls++;
   if(calls===1){assert.equal(kind,'chat');return {tools:[{name:'start_creation',count:1,format:'square'},{name:'search_images',query:'coffee shop',orientation:'square'}],done:false};}
   assert.equal(kind,'generation');assert.ok(messages.some(m=>m.role==='tool'&&m.content.includes('search_images')));return composition(1);
  }
 });
 assert.equal(searches,1);assert.equal(calls,2);assert.equal(outcome.status,'waiting');assert.equal(outcome.error_code,undefined);assert.equal(f.task.context.proposal?.slides.length,1);assert.equal(f.calls.length,0);
});

test('a waiting turn with an error is not persisted as a successful message',async t=>{
  const writes=[];
  t.mock.method(db,'getClient',async()=>({query:async(sql,params)=>{if(sql.startsWith('UPDATE design_agent_messages'))writes.push(params);return {rows:[],rowCount:0};},release(){}}));
  const task={id:randomUUID(),status:'waiting',context:{}};
  await finishDesignAgentTurn(randomUUID(),task,{status:'waiting',reply:'Não foi possível concluir.',error_code:'DESIGN_PAGE_COUNT',receipts:[]});
  await finishDesignAgentTurn(randomUUID(),task,{status:'waiting',reply:'Aguardo sua decisão.',receipts:[]});
  assert.equal(writes[0][2],'failed');assert.equal(writes[0][3],'DESIGN_PAGE_COUNT');
  assert.equal(writes[1][2],'completed');assert.equal(writes[1][3],null);
});

test('written page quantities reach the model and revise a pending direction without counting later articles',async t=>{
 const keys=['DESIGN_FREE_COMPOSITION','DESIGN_ART_DIRECTION_APPROVAL'],old=Object.fromEntries(keys.map(k=>[k,process.env[k]]));Object.assign(process.env,{DESIGN_FREE_COMPOSITION:'0',DESIGN_ART_DIRECTION_APPROVAL:'1'});
 t.after(()=>{for(const[k,v]of Object.entries(old))if(v===undefined)delete process.env[k];else process.env[k]=v;});
 const f=await fixture(0);let count=2,calls=0;const model=async messages=>{calls++;const context=JSON.parse(messages.findLast(m=>m.role==='user').content);assert.equal(context.creation_request.count,count);return composition(count);};
 assert.equal((await f.run('Crie duas páginas de apresentação: uma capa e uma página de conteúdo',{model})).status,'waiting');assert.equal(f.task.context.generation_plan.count,2);assert.equal(f.state.document.artboards.length,0);
 count=3;assert.equal((await f.run('Prefiro três páginas',{model})).status,'waiting');assert.equal(f.task.context.generation_plan.count,3);assert.equal(calls,2);
 assert.equal((await f.run('aprovo',{model:async()=>{throw Error('Approval cannot generate');}})).status,'completed');assert.equal(f.state.document.artboards.length,3);
});

async function fixture(boards=1,withCard=false,withImage=false,withText=false){
  let document=(await designCore({action:'create',id:randomUUID(),title:'Design de teste'})).document;
  const operations=Array.from({length:boards},(_,i)=>({op:'artboard.add',artboard:{id:`board-${i+1}`,name:`Página ${i+1}`,frame:{x:i*1500,y:0,w:1440,h:900},background:{type:'solid',color:[1,1,1,1]}}}));
  if(withCard)operations.push({op:'node.add',node:{id:'manual-card',kind:'rect',artboard_id:'board-1',frame:{x:100,y:100,w:500,h:300},style:{fills:[{type:'solid',color:[.4,.3,.8,1]}]}}});
  if(withImage)operations.push({op:'asset.put',asset:{id:'photo',kind:'image',uri:`/api/v1/media/assets/${randomUUID()}`,media_type:'image/jpeg'}},{op:'node.add',node:{id:'manual-image',kind:'image',artboard_id:'board-1',frame:{x:100,y:100,w:400,h:300},rotation:25,image:{asset_id:'photo',fit:'contain'},style:{corner_radii:{tl:40,tr:40,br:40,bl:40}}}});
  if(withText)operations.push({op:'node.add',node:{id:'manual-title',kind:'text',artboard_id:'board-1',locked:withText==='locked',frame:{x:80,y:80,w:1000,h:240},text:{runs:[{text:'Título sem sentido',font_id:'font:manrope',font_size:78,fill:{type:'solid',color:[.1,.2,.1,1]}}]},metadata:{semantic_role:'title'}}});
  if(withText==='multiple')operations.push({op:'node.add',node:{id:'manual-subtitle',kind:'text',artboard_id:'board-1',frame:{x:80,y:400,w:1000,h:120},text:{runs:[{text:'Subtítulo inicial',font_id:'font:manrope',font_size:32}]},metadata:{semantic_role:'subtitle'}}});
  if(withImage==='both')operations.push({op:'node.add',node:{id:'other-image',kind:'image',artboard_id:'board-2',frame:{x:100,y:100,w:400,h:300},image:{asset_id:'photo',fit:'contain'}}});
  if(operations.length)document=(await designCore({action:'apply',document,base_version:document.version,transaction_id:randomUUID(),actor:'user',operations})).document;
  const task={id:randomUUID(),status:'running',context:{}};
  let state={document,canUndo:withCard,canRedo:false};
  const events=[],calls=[];
  async function run(message,{selection_ids,artboard_id,scope,proposal_action,attachment_ids,visualReference,model,core,media,references,signal,onEvent}={}){
    const outcome=await runDesignAgentTurn({input:{message_id:randomUUID(),message,selection_ids,artboard_id,scope,proposal_action,attachment_ids},principal,state,task,signal,emit:(event,value)=>{events.push({event,value});onEvent?.(event,value);}},{
      core:core??designCore,verifyEdit:mockEditReview,
      media,
      references,
      visualReference,
      model:model??(async()=>{throw Error('Unexpected model call');}),checkpoint:async()=>{},
      mutate:async(input,signal)=>{
        calls.push(input);
        assert.equal(input.actor,'agent');
        const result=await designCore({action:'apply',document:state.document,base_version:input.base_version,transaction_id:input.operation_id,actor:input.actor,operations:input.operations,editable_node_ids:input.editable_node_ids},signal);
        state={document:result.document,receipt:result.receipt,canUndo:true,canRedo:false};return state;
      },
    });
    return outcome;
  }
  return{run,task,events,calls,get state(){return state;}};
}

test('composed text is painted above its background cards in the real Rust scene',async()=>{
  const f=await fixture();
  await f.run('Create a deck with 8 slides',{model:async()=>composition(8)});
  const result=await designCore({action:'resolve',document:f.state.document});
  for(const board of result.scene.artboards){
    const nodes=board.nodes.map(e=>e.node),firstText=nodes.findIndex(n=>n.kind==='text');
    assert.ok(firstText>=0);assert.ok(nodes.slice(firstText).every(n=>n.kind==='text'),'Decorations must not cover text.');
  }
});

test('creation from the UI blank board yields exactly eight real editable pages with incremental receipts',async()=>{
  const f=await fixture();let modelCalls=0;
  const outcome=await f.run('Crie um deck de 8 slides sobre o OutDeck só para testar',{model:async(_messages,kind)=>{modelCalls++;assert.equal(kind,'generation');return composition(8);}});
  assert.equal(outcome.status,'completed');assert.equal(modelCalls,1);
  assert.equal(f.state.document.artboards.length,8);
  assert.ok(Object.keys(f.state.document.nodes).length>40);
  assert.equal(f.state.document.artboards[0].id,'board-1','Reuse the blank board');
  assert.equal(f.events.filter((e)=>e.event==='document').length,8);
  assert.equal(outcome.receipts.length,8);
  assert.ok(outcome.receipts.every((r)=>r.changed));
  assert.match(outcome.reply,/Criei 8 slides/);
});

test('the original natural-language creation request executes eight slides without an imperative verb',async()=>{
  const f=await fixture();
  const result=await f.run('Quero um deck de 8 slides apresentando nosso novo serviço para clientes',{model:async(_messages,kind)=>{assert.equal(kind,'generation');return composition(8);}});
  assert.equal(result.status,'completed');assert.equal(f.state.document.artboards.length,8);assert.equal(result.receipts.filter((receipt)=>receipt.changed).length,8);
  const existing=await fixture(1,true);
  await existing.run('Quero alterar o deck que já existe',{artboard_id:'board-1',model:async(_messages,kind)=>{assert.equal(kind,'chat');return{reply:'',tools:[{name:'apply_operations',summary:'Editar deck existente',operations:[{op:'node.update',id:'manual-card',patch:{style:{opacity:.5}}}]}],done:true};}});
  assert.equal(existing.state.document.artboards.length,1);
});

test('rounding an explicitly selected manually edited card executes real geometry without any LLM call',async()=>{
  const f=await fixture(1,true);
  assert.equal(f.state.document.nodes['manual-card'].user_edited,true);
  const outcome=await f.run('Arredonde as bordas com raio 48',{selection_ids:['manual-card']});
  assert.equal(outcome.status,'completed');assert.equal(f.calls.length,1);
  assert.deepEqual(f.calls[0].editable_node_ids,['manual-card']);
  assert.deepEqual(f.state.document.nodes['manual-card'].style.corner_radii,{tl:48,tr:48,br:48,bl:48});
  assert.equal(outcome.receipts[0].changed,true);
  const second=await f.run('Arredonde as bordas com raio 48',{selection_ids:['manual-card']});
  assert.equal(second.receipts[0].changed,false);assert.match(second.reply,/não precisou mudar/);
});

test('the reported title request overrides an unrelated shape selection without changing that shape',async()=>{
  const f=await fixture(1,true,false,true),before=structuredClone(f.state.document),title=before.nodes['manual-title'];
  const result=await f.run('mude o titulo não faz sentido',{selection_ids:['manual-card'],artboard_id:'board-1',model:async(messages)=>{
    const context=JSON.parse(messages.findLast(m=>m.role==='user').content);
    assert.equal(context.explicit_text_role,'title');assert.deepEqual(context.selection_ids,['manual-title']);
    assert.equal(context.text_edit_only,true);assert.equal(context.document.nodes.length,1);
    assert.equal(context.document.text_targets.title,'manual-title');
    return{tools:[{name:'edit_text',role:'title',text:'OutDeck: sua ideia, pronta para ganhar forma'}],done:true};
  }});
  assert.equal(result.status,'completed');assert.match(result.reply,/O título agora é/);
  assert.equal(f.state.document.nodes['manual-title'].text.runs[0].text,'OutDeck: sua ideia, pronta para ganhar forma');
  assert.equal(f.state.document.nodes['manual-title'].text.runs[0].font_size,title.text.runs[0].font_size);
  assert.deepEqual(f.state.document.nodes['manual-title'].text.runs[0].fill,title.text.runs[0].fill);
  assert.deepEqual(f.state.document.nodes['manual-card'],before.nodes['manual-card']);
  assert.deepEqual(f.calls[0].editable_node_ids,['manual-title']);
});

test('a semantic title request still respects locks and explains the actual blocker',async()=>{
  const f=await fixture(1,true,false,'locked');
  const result=await f.run('Mude o título, não faz sentido',{selection_ids:['manual-card'],model:async()=>({tools:[{name:'edit_text',role:'title',text:'Um título melhor'}],done:true})});
  assert.equal(result.status,'waiting');assert.match(result.reply,/bloqueado/);
  assert.equal(f.state.document.nodes['manual-title'].text.runs[0].text,'Título sem sentido');
  assert.equal(f.task.context.last_failure.code,'LOCKED');
});

test('an exact quoted title change is executed without an AI call even when a card is selected',async()=>{
 const f=await fixture(1,true,false,true),card=structuredClone(f.state.document.nodes['manual-card']);
 const result=await f.run('Mude o título para "OutDeck: apresentações e posts no mesmo espaço"',{selection_ids:['manual-card']});
 assert.equal(result.status,'completed');assert.equal(f.state.document.nodes['manual-title'].text.runs[0].text,'OutDeck: apresentações e posts no mesmo espaço');assert.deepEqual(f.state.document.nodes['manual-card'],card);
});

test('one conversational request can change the title and round cards without narrowing away the second intent',async()=>{
 const f=await fixture(1,true,false,true);
 const result=await f.run('Mude o título e arredonde os cards da primeira página',{selection_ids:['manual-card'],model:async()=>({tools:[{name:'edit_text',role:'title',text:'Da conversa ao design'},{name:'apply_operations',summary:'Arredondar cards',operations:[{op:'node.update',id:'manual-card',patch:{style:{corner_radii:{tl:48,tr:48,bl:48,br:48}}}}]}],done:true})});
 assert.equal(result.status,'completed');assert.equal(f.state.document.nodes['manual-title'].text.runs[0].text,'Da conversa ao design');assert.equal(f.state.document.nodes['manual-card'].style.corner_radii.tl,48);
});

test('title and subtitle roles can both be edited in the same turn',async()=>{
 const f=await fixture(1,true,false,'multiple');
 const result=await f.run('Reescreva o título e o subtítulo da primeira página',{selection_ids:['manual-card'],model:async()=>({tools:[{name:'edit_text',role:'title',text:'Uma ideia, muitas possibilidades'},{name:'edit_text',role:'subtitle',text:'Conte o contexto e ajuste os detalhes no mesmo editor.'}],done:true})});
 assert.equal(result.status,'completed');assert.equal(f.state.document.nodes['manual-title'].text.runs[0].text,'Uma ideia, muitas possibilidades');assert.equal(f.state.document.nodes['manual-subtitle'].text.runs[0].text,'Conte o contexto e ajuste os detalhes no mesmo editor.');
});

test('a contextual presentation lets the content choose its count and never paints the brief as the heading',async()=>{
  const f=await fixture(),brief='preciso criar uma apresentação moderna com a proposta de apresentar o outdeck';
  const result=await f.run(brief,{model:async(messages)=>{
    const context=JSON.parse(messages.findLast(m=>m.role==='user').content);
    assert.equal(context.creation_request.count,4);assert.equal(context.creation_request.count_policy,'auto');assert.equal(context.creation_starter,false);
    assert.equal(Object.keys(context.document.nodes).length,0);
    return composition(6);
  }});
  assert.equal(result.status,'completed');assert.equal(f.state.document.artboards.length,6);
  assert.ok(!Object.values(f.state.document.nodes).some(n=>n.kind==='text'&&n.text.runs.some(r=>r.text===brief)));
  assert.ok(new Set(f.state.document.artboards.map(b=>b.metadata.layout)).size>=3);
});

const visualObservation=id=>({id,name:'moodboard.png',summary:'Editorial com acento azul e bastante respiro.',palette:['#1144AA'],typography:'Títulos amplos.',layout:'Composição assimétrica.',imagery:'Recortes.',adaptation:'Variar escala e contraste.',uncertainties:[]});
test('a free scene uses arbitrary dimensions, vectors, groups and effects and approves the exact cached plan',async(t)=>{
 const old={DESIGN_FREE_COMPOSITION:process.env.DESIGN_FREE_COMPOSITION,DESIGN_ART_DIRECTION_APPROVAL:process.env.DESIGN_ART_DIRECTION_APPROVAL};Object.assign(process.env,{DESIGN_FREE_COMPOSITION:'1',DESIGN_ART_DIRECTION_APPROVAL:'1'});t.after(()=>{for(const[k,v]of Object.entries(old)){if(v===undefined)delete process.env[k];else process.env[k]=v;}});
 const f=await fixture(),direction=composition(1).tools[0].direction;f.state.document.title='Novo design';let models=0;
 const result=await f.run('Crie um cartaz experimental sobre o OutDeck',{model:async()=>{models++;return {done:true,tools:[{name:'compose_scene',title:'Ideias em movimento',direction,artboards:[{name:'Cartaz',width:1470,height:2090,background:'#112233',nodes:[{id:'orbit',kind:'ellipse',box:[-200,90,800,800],fill:'#FFBB22',style:{blend_mode:'screen'}},{id:'title',kind:'text',box:[120,450,1000,500],text:'Ideias em movimento',size:150,color:'#FFFFFF',role:'title'},{id:'group',kind:'group',box:[90,1100,1100,600],clip:true},{id:'wave',parent:'group',kind:'path',box:[0,0,1000,500],fill:'#EEDDCC',commands:[{op:'move',x:0,y:300},{op:'cubic',x1:200,y1:0,x2:600,y2:500,x:1000,y:100},{op:'line',x:1000,y:500},{op:'close'}],style:{effects:[{type:'blur',radius:4}]}}]}]}]};}});
 assert.equal(result.status,'waiting');assert.equal(f.state.document.version,1);assert.equal(Object.keys(f.state.document.nodes).length,0);assert.equal(f.task.context.proposal.slides[0].layout,'free');
 const created=await f.run('aprovo');assert.equal(created.status,'completed');assert.equal(models,1);assert.equal(f.state.document.title,'Ideias em movimento');assert.equal(f.state.document.artboards[0].frame.w,1470);assert.equal(f.state.document.artboards[0].frame.h,2090);assert.equal(Object.keys(f.state.document.nodes).length,4);assert.ok(Object.values(f.state.document.nodes).some(n=>n.kind==='path'));assert.ok(Object.values(f.state.document.nodes).some(n=>n.parent_id));
});
test('a cancelled free scene resumes missing objects without duplicate boards or another model call',async(t)=>{
 const previous={DESIGN_FREE_COMPOSITION:process.env.DESIGN_FREE_COMPOSITION,DESIGN_ART_DIRECTION_APPROVAL:process.env.DESIGN_ART_DIRECTION_APPROVAL};Object.assign(process.env,{DESIGN_FREE_COMPOSITION:'1',DESIGN_ART_DIRECTION_APPROVAL:'0'});t.after(()=>{for(const[k,v]of Object.entries(previous)){if(v===undefined)delete process.env[k];else process.env[k]=v;}});
 const f=await fixture(),controller=new AbortController();let models=0;
 const plan={name:'compose_scene',title:'Artes próprias',direction:composition(1).tools[0].direction,artboards:[0,1].map(index=>({name:'Arte '+index,width:640+index*160,height:480,background:'#FFFFFF',nodes:Array.from({length:25},(_,i)=>({id:'shape-'+i,kind:i%2?'ellipse':'rect',box:[20+(i%5)*100,20+Math.floor(i/5)*70,60,40],fill:'#FFAA22'}))}))};
 const first=await f.run('Crie 2 artes próprias',{signal:controller.signal,model:async()=>{models++;return {tools:[plan],done:true};},onEvent:(event,value)=>{if(event==='document'&&Object.keys(value.document.nodes).length>=10)controller.abort();}});
 assert.equal(first.status,'interrupted');assert.equal(Object.keys(f.state.document.nodes).length,10);assert.equal(f.state.document.artboards[0].metadata.generation_complete,false);
 const resumed=await f.run('continue');assert.equal(resumed.status,'completed');assert.equal(models,1);assert.equal(f.state.document.artboards.length,2);assert.equal(Object.keys(f.state.document.nodes).length,50);assert.ok(f.state.document.artboards.every(b=>b.metadata.generation_complete));
});
test('an attached visual reference reaches the model and persists for follow-up edits without another vision call',async()=>{
 const f=await fixture(),id=randomUUID();let visionCalls=0;
 await f.run('Crie uma apresentação de 2 slides sobre o OutDeck',{attachment_ids:[id],visualReference:async imageId=>{visionCalls++;assert.equal(imageId,id);return visualObservation(id);},model:async messages=>{const c=JSON.parse(messages.findLast(m=>m.role==='user').content);assert.deepEqual(c.visual_references,[visualObservation(id)]);return composition(2);}});
 await f.run('Mude o título',{artboard_id:f.state.document.artboards[0].id,visualReference:async()=>{throw Error('Must reuse visual context');},model:async messages=>{const c=JSON.parse(messages.findLast(m=>m.role==='user').content);assert.equal(c.visual_references[0].id,id);return {tools:[{name:'edit_text',role:'title',text:'Ideias com identidade'}],done:true};}});
 assert.equal(visionCalls,1);assert.equal(f.task.context.visual_references.length,1);
});
test('an image attached to crie revises a pending direction instead of executing the old proposal',async(t)=>{
 const old=process.env.DESIGN_ART_DIRECTION_APPROVAL;process.env.DESIGN_ART_DIRECTION_APPROVAL='1';t.after(()=>{if(old===undefined)delete process.env.DESIGN_ART_DIRECTION_APPROVAL;else process.env.DESIGN_ART_DIRECTION_APPROVAL=old;});
 const f=await fixture();await f.run('Crie uma apresentação de 2 slides',{model:async()=>composition(2)});const prior=f.task.context.proposal.id,id=randomUUID();
 const revised=await f.run('crie',{attachment_ids:[id],visualReference:async()=>visualObservation(id),model:async messages=>{assert.equal(JSON.parse(messages.findLast(m=>m.role==='user').content).visual_references[0].id,id);return composition(2);}});
 assert.equal(revised.status,'waiting');assert.equal(f.calls.length,0);assert.notEqual(f.task.context.proposal.id,prior);
 assert.equal((await f.run('crie')).status,'completed');assert.equal(f.state.document.artboards.length,2);
});
test('a failed vision request cannot silently fall through to generation or mutate the design',async()=>{
 const f=await fixture();let modelCalls=0;
 const result=await f.run('Crie uma apresentação baseada nesta imagem',{attachment_ids:[randomUUID()],visualReference:async()=>{throw new DesignError(429,'REFERENCE_DAILY_LIMIT','Limite visual atingido.');},model:async()=>{modelCalls++;return composition(6);}});
 assert.equal(result.error_code,'REFERENCE_DAILY_LIMIT');assert.equal(modelCalls,0);assert.equal(f.calls.length,0);assert.match(f.task.context.brief,/baseada nesta imagem/);
 assert.equal(f.task.context.generation_plan.count,4);
 const continuation=await f.run('continue',{model:async()=>{modelCalls++;return composition(6);}});assert.equal(continuation.status,'waiting');assert.equal(modelCalls,0);assert.match(continuation.reply,/ainda não foi interpretada/);
 const negated=await f.run('Não quero continuar sem a imagem',{model:async()=>{modelCalls++;return composition(6);}});assert.equal(negated.status,'waiting');assert.equal(modelCalls,0);assert.ok(f.task.context.pending_visual_reference);
 const ignored=await f.run('Pode seguir sem a referência, por favor',{model:async()=>{modelCalls++;return composition(6);}});assert.equal(ignored.status,'completed');assert.equal(modelCalls,1);assert.equal(f.state.document.artboards.length,6);assert.equal(f.task.context.pending_visual_reference,undefined);
});

test('a failed reference can be retried using its saved attachment without another upload',async()=>{
 const f=await fixture(0),id=randomUUID();let reads=0;
 await f.run('Crie uma apresentação baseada nesta imagem',{attachment_ids:[id],visualReference:async()=>{reads++;throw new DesignError(502,'REFERENCE_AI_FORMAT','Leitura incompleta');},model:async()=>{throw Error('Must not create without the reference');}});
 const outcome=await f.run('continue',{attachment_ids:[id],visualReference:async imageId=>{reads++;assert.equal(imageId,id);return visualObservation(id);},model:async()=>composition(6)});
 assert.equal(reads,2);assert.equal(outcome.status,'completed');assert.equal(f.task.context.pending_visual_reference,undefined);
});
test('retrying or skipping one failed reference preserves the remaining images',async()=>{
 for(const retry of [true,false]){
  const f=await fixture(0),ids=Array.from({length:3},()=>randomUUID()),reads=[];
  const first=await f.run('Crie uma arte baseada nestas imagens',{attachment_ids:ids,visualReference:async id=>{reads.push(id);if(id===ids[1])throw new DesignError(502,'REFERENCE_AI_FORMAT','Leitura incompleta');return visualObservation(id);},model:async()=>{throw Error('Must wait for images');}});
  assert.equal(first.error_code,'REFERENCE_AI_FORMAT');assert.deepEqual(f.task.context.pending_visual_references,ids.slice(1));
  const resumed=await f.run(retry?'continue':'Pode seguir sem a referência, por favor',{...(retry?{attachment_ids:[ids[1]]}:{}),visualReference:async id=>{reads.push(id);return visualObservation(id);},model:async messages=>{
   const context=JSON.parse(messages.findLast(m=>m.role==='user').content);
   assert.deepEqual(context.visual_references.map(item=>item.id).sort(),(retry?ids:[ids[0],ids[2]]).slice().sort());return composition(1);
  }});
  assert.equal(resumed.status,'completed',JSON.stringify(resumed));assert.equal(f.task.context.pending_visual_reference,undefined);assert.equal(f.task.context.pending_visual_references,undefined);
  assert.deepEqual(reads,retry?[ids[0],ids[1],ids[1],ids[2]]:ids);
 }
});
test('a saved art direction waits for approval and then builds without another model call',async(t)=>{
 const old=process.env.DESIGN_ART_DIRECTION_APPROVAL;process.env.DESIGN_ART_DIRECTION_APPROVAL='1';t.after(()=>{if(old===undefined)delete process.env.DESIGN_ART_DIRECTION_APPROVAL;else process.env.DESIGN_ART_DIRECTION_APPROVAL=old;});
 const f=await fixture();let calls=0;const before=structuredClone(f.state.document);
 const result=await f.run('Crie uma apresentação de 6 slides sobre o OutDeck',{model:async()=>{calls++;return composition(6);},references:async()=>[{id:randomUUID(),revision:1,title:'Editorial autoral'}]});
 assert.equal(result.status,'waiting');assert.deepEqual(f.state.document,before);assert.equal(f.calls.length,0);assert.equal(f.task.context.proposal.status,'proposed');assert.equal(f.task.context.proposal.references.length,1);
 const p=structuredClone(f.task.context.proposal);
 const done=await f.run('Aprovar e criar',{proposal_action:{action:'approve',proposal_id:p.id,revision:p.revision}});
 assert.equal(done.status,'completed');assert.equal(calls,1);assert.equal(f.state.document.artboards.length,6);assert.equal(f.task.context.proposal.status,'completed');
 const version=f.state.document.version;
 const replay=await f.run('Aprovar e criar',{proposal_action:{action:'approve',proposal_id:p.id,revision:p.revision}});
 assert.equal(replay.status,'completed');assert.equal(f.state.document.version,version);
});

test('questions about a proposed direction remain conversational and never invalidate its approval',async(t)=>{
 const old=process.env.DESIGN_ART_DIRECTION_APPROVAL;process.env.DESIGN_ART_DIRECTION_APPROVAL='1';t.after(()=>{if(old===undefined)delete process.env.DESIGN_ART_DIRECTION_APPROVAL;else process.env.DESIGN_ART_DIRECTION_APPROVAL=old;});
 const f=await fixture();await f.run('Crie uma apresentação de 2 slides sobre o OutDeck',{model:async()=>composition(2)});const proposal=structuredClone(f.task.context.proposal),version=f.state.document.version;let calls=0;
 const answer=await f.run('Qual é a ideia desses títulos?',{model:async(messages,kind)=>{calls++;assert.equal(kind,'chat');const context=JSON.parse(messages.findLast(m=>m.role==='user').content);assert.equal(context.discussion_only,true);assert.equal(context.text_edit_only,false);assert.equal(context.pending_direction.id,proposal.id);return {reply:'A ideia é mostrar a passagem da conversa para objetos editáveis.',tools:[],done:true};}});
 assert.equal(calls,1);assert.equal(answer.status,'waiting');assert.match(answer.reply,/passagem da conversa/);assert.deepEqual(f.task.context.proposal,proposal);assert.equal(f.state.document.version,version);
 const approved=await f.run('aprovo');assert.equal(approved.status,'completed');assert.equal(f.state.document.artboards.length,2);
});
test('free composition rejects a briefing copied verbatim into the title before approval',async(t)=>{
 const old={DESIGN_FREE_COMPOSITION:process.env.DESIGN_FREE_COMPOSITION,DESIGN_AGENT_MAX_MODEL_CALLS_PER_TURN:process.env.DESIGN_AGENT_MAX_MODEL_CALLS_PER_TURN};Object.assign(process.env,{DESIGN_FREE_COMPOSITION:'1',DESIGN_AGENT_MAX_MODEL_CALLS_PER_TURN:'1'});t.after(()=>{for(const[k,v]of Object.entries(old))if(v===undefined)delete process.env[k];else process.env[k]=v;});
 const f=await fixture(),message='Crie um cartaz moderno para apresentar o OutDeck',before=structuredClone(f.state.document);
 const result=await f.run(message,{model:async()=>({done:true,tools:[{name:'compose_scene',title:message,direction:composition(1).tools[0].direction,artboards:[{name:'Cartaz',width:900,height:1200,background:'#FFFFFF',nodes:[{id:'title',kind:'text',box:[40,40,800,300],text:message,size:50,role:'title'}]}]}]})});assert.deepEqual(f.state.document,before);assert.equal(result.status,'waiting');assert.equal(f.task.context.last_failure.code,'DESIGN_BRIEF_AS_TITLE');assert.equal(f.task.context.proposal,undefined);
});
test('a free proposal cannot promise unsupported emoji glyphs as rendered icons',async(t)=>{
 const old={DESIGN_FREE_COMPOSITION:process.env.DESIGN_FREE_COMPOSITION,DESIGN_AGENT_MAX_MODEL_CALLS_PER_TURN:process.env.DESIGN_AGENT_MAX_MODEL_CALLS_PER_TURN};Object.assign(process.env,{DESIGN_FREE_COMPOSITION:'1',DESIGN_AGENT_MAX_MODEL_CALLS_PER_TURN:'1'});t.after(()=>{for(const[k,v]of Object.entries(old))if(v===undefined)delete process.env[k];else process.env[k]=v;});
 const f=await fixture(),before=structuredClone(f.state.document);const result=await f.run('Crie um cartaz para o OutDeck',{model:async()=>({done:true,tools:[{name:'compose_scene',title:'Conversa vira design',direction:composition(1).tools[0].direction,artboards:[{name:'Cartaz',width:900,height:1200,background:'#FFFFFF',nodes:[{id:'title',kind:'text',box:[40,40,800,300],text:'💬 Crie conversando',size:60,role:'title'}]}]}]})});assert.deepEqual(f.state.document,before);assert.equal(result.status,'waiting');assert.equal(f.task.context.last_failure.code,'DESIGN_SCENE_GLYPHS');assert.equal(f.task.context.proposal,undefined);
});
test('a natural continuation of an unprepared generation uses the generation account and retained brief',async(t)=>{
 const old=process.env.DESIGN_ART_DIRECTION_APPROVAL;process.env.DESIGN_ART_DIRECTION_APPROVAL='1';t.after(()=>{if(old===undefined)delete process.env.DESIGN_ART_DIRECTION_APPROVAL;else process.env.DESIGN_ART_DIRECTION_APPROVAL=old;});
 const f=await fixture();await f.run('Crie uma apresentação de 2 slides sobre o OutDeck',{model:async()=>{throw new DesignError(502,'DESIGN_AI_RESPONSE','Invalid provider reply');}});assert.equal(f.task.context.generation_pending,true);assert.equal(f.task.context.generation_plan.count,2);
 const result=await f.run('Continue a criação a partir do briefing preservado. Prepare a direção com objetos nativos.',{model:async(messages,kind)=>{assert.equal(kind,'generation');const c=JSON.parse(messages.findLast(m=>m.role==='user').content);assert.equal(c.creation_request.count,2);assert.match(c.brief,/2 slides/);return composition(2);}});assert.equal(result.status,'waiting');assert.equal(f.task.context.proposal.status,'proposed');assert.equal(Object.keys(f.state.document.nodes).length,0);
 const ordinary=await fixture();await ordinary.run('Continue falando sobre as possibilidades de tipografia.',{model:async(_messages,kind)=>{assert.equal(kind,'chat');return{tools:[],reply:'Podemos explorar famílias tipográficas diferentes.',done:true};}});assert.equal(ordinary.calls.length,0);
});
test('proposal revisions invalidate old buttons and mixed approval never creates slides',async(t)=>{
 const old=process.env.DESIGN_ART_DIRECTION_APPROVAL;process.env.DESIGN_ART_DIRECTION_APPROVAL='1';t.after(()=>{if(old===undefined)delete process.env.DESIGN_ART_DIRECTION_APPROVAL;else process.env.DESIGN_ART_DIRECTION_APPROVAL=old;});
 const f=await fixture();await f.run('Crie um deck de 2 slides',{model:async()=>composition(2)});const p=structuredClone(f.task.context.proposal);
 const revised=await f.run('Aprovo, mas troque a paleta',{model:async()=>{const value=composition(2);value.tools[0].theme='coral';value.tools[0].direction.palette={paper:'#FFF6ED',ink:'#382F35',accent:'#FFAB91',muted:'#8A7177',card:'#F1E5E0',alternate:'#CDC7EF'};return value;}});
 assert.equal(revised.status,'waiting');assert.equal(Object.keys(f.state.document.nodes).length,0);assert.equal(f.task.context.proposal.revision,2);assert.notEqual(f.task.context.proposal.id,p.id);
 const stale=await f.run('Aprovar e criar',{proposal_action:{action:'approve',proposal_id:p.id,revision:p.revision}});
 assert.equal(stale.error_code,'DESIGN_PROPOSAL_STALE');assert.equal(Object.keys(f.state.document.nodes).length,0);
 const done=await f.run('pode criar');assert.equal(done.status,'completed');assert.equal(f.state.document.artboards.length,2);assert.equal(f.state.document.artboards[0].metadata.palette.paper,'#FFF6ED');
});

test('a manual document change makes a pending approval stale rather than overwriting it',async(t)=>{
 const old=process.env.DESIGN_ART_DIRECTION_APPROVAL;process.env.DESIGN_ART_DIRECTION_APPROVAL='1';t.after(()=>{if(old===undefined)delete process.env.DESIGN_ART_DIRECTION_APPROVAL;else process.env.DESIGN_ART_DIRECTION_APPROVAL=old;});
 const f=await fixture();await f.run('Crie um deck de 2 slides',{model:async()=>composition(2)});const p=f.task.context.proposal;
 f.state.document=(await designCore({action:'apply',document:f.state.document,base_version:f.state.document.version,transaction_id:randomUUID(),actor:'user',operations:[{op:'node.add',node:{id:'new-manual-card',kind:'rect',artboard_id:'board-1',frame:{x:50,y:50,w:400,h:200}}}]})).document;
 const version=f.state.document.version,result=await f.run('Aprovar e criar',{proposal_action:{action:'approve',proposal_id:p.id,revision:p.revision}});
 assert.equal(result.error_code,'DESIGN_PROPOSAL_STALE');assert.equal(f.state.document.version,version);assert.ok(f.state.document.nodes['new-manual-card']);assert.equal(f.calls.length,0);
});

test('changing the page count revises the pending plan and a short crie executes that revision',async(t)=>{
 const old=process.env.DESIGN_ART_DIRECTION_APPROVAL;process.env.DESIGN_ART_DIRECTION_APPROVAL='1';t.after(()=>{if(old===undefined)delete process.env.DESIGN_ART_DIRECTION_APPROVAL;else process.env.DESIGN_ART_DIRECTION_APPROVAL=old;});
 const f=await fixture();await f.run('Crie um deck de 2 slides',{model:async()=>composition(2)});
 const revised=await f.run('Prefiro 3 slides',{model:async(messages)=>{const c=JSON.parse(messages.findLast(m=>m.role==='user').content);assert.equal(c.creation_request.count,3);return composition(3);}});
 assert.equal(revised.status,'waiting');assert.equal(f.calls.length,0);assert.equal(f.task.context.proposal.slides.length,3);
 const result=await f.run('crie');assert.equal(result.status,'completed');assert.equal(f.state.document.artboards.length,3);
});

test('discarding or asking to revise a proposal consumes no additional AI and preserves the document',async(t)=>{
 const old=process.env.DESIGN_ART_DIRECTION_APPROVAL;process.env.DESIGN_ART_DIRECTION_APPROVAL='1';t.after(()=>{if(old===undefined)delete process.env.DESIGN_ART_DIRECTION_APPROVAL;else process.env.DESIGN_ART_DIRECTION_APPROVAL=old;});
 const f=await fixture();await f.run('Crie uma apresentação',{model:async()=>composition(6)});const p=f.task.context.proposal;
 const hold=await f.run('ainda não');assert.equal(hold.status,'waiting');assert.equal(f.calls.length,0);assert.equal(f.task.context.proposal.status,'proposed');
 const revise=await f.run('Quero revisar a direção',{proposal_action:{action:'revise',proposal_id:p.id,revision:p.revision}});assert.equal(revise.status,'waiting');assert.equal(f.calls.length,0);
 const discard=await f.run('Descartar proposta',{proposal_action:{action:'discard',proposal_id:p.id,revision:p.revision}});assert.equal(discard.status,'completed');assert.equal(f.task.context.proposal.status,'discarded');assert.equal(f.calls.length,0);
});

test('global title editing receives every page and edits all headings in one model response',async()=>{
 const f=await fixture();await f.run('Crie um deck de 2 slides',{model:async()=>composition(2)});const boards=f.state.document.artboards;let calls=0;
 const result=await f.run('Reescreva os títulos de todos os slides',{artboard_id:boards[1].id,model:async(messages)=>{
  calls++;const c=JSON.parse(messages.findLast(m=>m.role==='user').content);assert.equal(c.edit_scope,'document');assert.equal(c.document.nodes.length,2);assert.equal(c.document.text_targets_by_page.length,2);
  return {tools:boards.map((b,i)=>({name:'edit_text',role:'title',artboard_id:b.id,text:`Uma nova mensagem para a página ${i+1}`})),done:true};
 }});
 assert.equal(calls,1);assert.equal(result.status,'completed');for(let i=0;i<boards.length;i++)assert.equal(f.state.document.nodes[boards[i].id+':title'].text.runs[0].text,`Uma nova mensagem para a página ${i+1}`);
});

test('a single model batch can edit titles on twelve authorized pages',async()=>{
 const f=await fixture();await f.run('Crie um deck de 12 slides',{model:async()=>composition(12)});const boards=f.state.document.artboards;let calls=0;
 const result=await f.run('Reescreva os títulos de todos os slides',{artboard_id:boards[0].id,model:async()=>{
  calls++;return {tools:boards.map((board,index)=>({name:'edit_text',role:'title',artboard_id:board.id,text:`Mensagem da página ${index+1}`})),done:true};
 }});
 assert.equal(calls,1);assert.equal(result.status,'completed');assert.equal(boards.length,12);
 for(let i=0;i<boards.length;i++)assert.equal(f.state.document.nodes[boards[i].id+':title'].text.runs[0].text,`Mensagem da página ${i+1}`);
});

test('an incomplete global title edit asks for the remaining targets instead of claiming completion',async()=>{
 const f=await fixture();await f.run('Crie um deck de 2 slides',{model:async()=>composition(2)});const boards=f.state.document.artboards;let calls=0;
 const result=await f.run('Reescreva os títulos de todos os slides',{artboard_id:boards[0].id,model:async(messages)=>{const i=calls++;if(i)assert.equal(JSON.parse(messages.findLast(m=>m.role==='user').content).remaining_global_text_targets.length,1);return {tools:[{name:'edit_text',role:'title',artboard_id:boards[i].id,text:`Nova mensagem ${i+1}`}],done:true};}});
 assert.equal(result.status,'completed');assert.equal(calls,2);
});

test('a palette request defaults to the whole presentation while an explicit page stays local',async()=>{
 const f=await fixture();await f.run('Crie um deck de 2 slides',{model:async()=>composition(2)});const boards=f.state.document.artboards;
 const result=await f.run('Troque a paleta para tons claros',{artboard_id:boards[0].id,model:async(messages)=>{const c=JSON.parse(messages.findLast(m=>m.role==='user').content);assert.equal(c.edit_scope,'document');assert.ok(c.document.nodes.some(n=>n.artboard_id===boards[1].id));return {tools:[{name:'apply_operations',summary:'Ajustar fundos',operations:boards.map(b=>({op:'artboard.replace',artboard:{...b,background:{type:'solid',color:[.9,.8,.7,1]}}}))}],done:true};}});
 assert.equal(result.status,'completed');
 await f.run('Troque a paleta nesta página',{artboard_id:boards[0].id,model:async(messages)=>{const c=JSON.parse(messages.findLast(m=>m.role==='user').content);assert.equal(c.edit_scope,'page');assert.ok(c.document.nodes.every(n=>n.artboard_id===boards[0].id));return {reply:'Vamos escolher os tons para essa página.',tools:[],done:true};}});
});

test('asking how to create a presentation remains a conversation rather than creating pages',async()=>{
 const f=await fixture(),before=structuredClone(f.state.document);
 const result=await f.run('Como criar uma apresentação melhor?',{model:async(_messages,kind)=>{assert.equal(kind,'chat');return{reply:'Podemos começar pela mensagem principal e organizar uma ideia por página.',tools:[],done:true};}});
 assert.equal(result.status,'completed');assert.deepEqual(f.state.document,before);assert.match(result.reply,/mensagem principal/);
});

test('a conversational go-ahead retains the page count discussed before the creation command',async()=>{
 const f=await fixture();
 await f.run('Vamos pensar em uma apresentação de 8 slides sobre o OutDeck',{model:async()=>({reply:'Podemos organizar a narrativa em oito páginas, começando pelo benefício principal.',tools:[],done:true})});
 const result=await f.run('pode criar',{model:async(messages,kind)=>{assert.equal(kind,'generation');const c=JSON.parse(messages.findLast(m=>m.role==='user').content);assert.equal(c.creation_request.count,8);return composition(8);}});
 assert.equal(result.status,'completed');assert.equal(f.state.document.artboards.length,8);
});

test('chart data can be supplied as labelled conversational values without JSON or an LLM call',async()=>{
 const f=await fixture();
 const result=await f.run('Adicione um gráfico de barras na primeira página, dados: Janeiro: 10; Fevereiro: 20');
 assert.equal(result.status,'completed');const dataset=Object.values(f.state.document.datasets)[0];
 assert.deepEqual(dataset.data.categories,['Janeiro','Fevereiro']);assert.deepEqual(dataset.data.series[0].values,[10,20]);assert.equal(dataset.provenance.kind,'provided');
});

test('incomplete slide content is repaired through native tool results without saving generic fallback text',async()=>{
 const f=await fixture();let calls=0;
 const result=await f.run('Crie uma apresentação sobre o OutDeck',{model:async(messages)=>{
  if(calls++===0){const draft=composition(6);delete draft.tools[0].slides[0].subtitle;return draft;}
  assert.equal(f.calls.length,0,'Incomplete content must not become saved placeholders');
  const feedback=JSON.parse(messages.findLast(m=>m.role==='tool').content);
  assert.equal(feedback.result.code,'DESIGN_TOOL_ARGUMENTS');assert.match(feedback.result.message,/subtitle/);
  return composition(6);
 }});
 assert.equal(result.status,'completed');assert.equal(calls,2);assert.equal(f.state.document.artboards.length,6);
});

test('the requested output determines page proportions even when the brief mentions other formats',async()=>{
  for(const [message,width,height] of [
    ['Crie um deck de 2 slides sobre transformar ideias em post para Instagram',1600,900],
    ['Crie um post para Instagram divulgando nosso deck',1080,1080],
    ['Crie um story divulgando nossa apresentação',1080,1920],
  ]){
    const f=await fixture();
    await f.run(message,{model:async()=>composition(message.includes('2 slides')?2:1)});
    assert.equal(f.state.document.artboards[0].frame.w,width,message);
    assert.equal(f.state.document.artboards[0].frame.h,height,message);
  }
});

test('a compound rounding and opacity request executes both properties without dropping the second intent',async()=>{
  const f=await fixture(1,true);
  const outcome=await f.run('Arredonde as bordas com raio 56 e diminua a opacidade para 30%',{artboard_id:'board-1'});
  assert.equal(outcome.status,'completed');assert.equal(f.calls.length,1);
  assert.equal(f.state.document.nodes['manual-card'].style.corner_radii.tl,56);
  assert.ok(Math.abs(f.state.document.nodes['manual-card'].style.opacity-.3)<1e-6);
  assert.match(outcome.reply,/56px/);assert.match(outcome.reply,/30%/);
});

test('an unrecognized second clause bypasses the regex shortcut and executes the complete model batch',async()=>{
  const f=await fixture(1,true);let calls=0;
  const outcome=await f.run('Arredonde o card e deixe azulado',{artboard_id:'board-1',model:async()=>{
    calls++;return{reply:'Feito',tools:[{name:'apply_operations',summary:'Arredondar e colorir',operations:[{op:'node.update',id:'manual-card',patch:{style:{corner_radii:{tl:32,tr:32,br:32,bl:32},fills:[{type:'solid',color:[.1,.2,.9,1]}]}}}]}],done:true};
  }});
  assert.equal(outcome.status,'completed');assert.equal(calls,1);
  assert.equal(f.state.document.nodes['manual-card'].style.corner_radii.tl,32);
  assert.ok(Math.abs(f.state.document.nodes['manual-card'].style.fills[0].color[2]-.9)<1e-6);
});

test('manual content cannot be silently authorized by a model',async()=>{
  const f=await fixture(1,true);
  const outcome=await f.run('Altere a cor',{model:async()=>({reply:'Cor alterada.',tools:[{name:'apply_operations',summary:'Mudar cor',operations:[{op:'node.update',id:'manual-card',patch:{style:{fills:[{type:'solid',color:[1,0,0,1]}]}}}]}],done:true})});
  assert.equal(outcome.status,'waiting');
  assert.ok(Math.abs(f.state.document.nodes['manual-card'].style.fills[0].color[0]-.4)<1e-6);
  assert.equal(f.events.filter((e)=>e.event==='document').length,0);
  assert.doesNotMatch(outcome.reply,/Cor alterada/);
});

test('the active board and its explicit followups authorize edits to manual content within that board',async()=>{
  const f=await fixture(2,true);
  const first=await f.run('Arredonde as bordas com raio 40',{artboard_id:'board-1'});
  assert.equal(first.status,'completed');assert.equal(f.state.document.nodes['manual-card'].style.corner_radii.tl,40);
  const second=await f.run('Arredonde as bordas com raio 60');
  assert.equal(second.status,'completed');assert.equal(f.state.document.nodes['manual-card'].style.corner_radii.tl,60);
  assert.deepEqual(f.calls[1].editable_node_ids,['manual-card']);
});

test('chart target and permission survive stale UI selection and the multi-message conversation; synthetic data is visibly labelled',async()=>{
  const f=await fixture(4,true),ui={artboard_id:'board-1',selection_ids:['manual-card']};
  assert.equal((await f.run('Faltou colocar gráficos',ui)).status,'waiting');
  assert.equal((await f.run('no 4º slide',ui)).status,'waiting');
  assert.equal(f.task.context.pending_chart.artboard_id,'board-4');
  const outcome=await f.run('invente valores apenas para exemplificar',ui);
  assert.equal(outcome.status,'completed');assert.match(outcome.reply,/Dados fictícios/);
  const dataset=Object.values(f.state.document.datasets)[0];
  assert.equal(dataset.provenance.kind,'synthetic');
  const chartNodes=Object.values(f.state.document.nodes).filter((node)=>node.id!=='manual-card');
  assert.ok(chartNodes.every((n)=>n.artboard_id==='board-4'));
  const provenance=chartNodes.find((n)=>n.metadata?.semantic_role==='data_provenance');
  assert.ok(provenance?.text.runs[0].text.includes('Dados fictícios'));
  assert.equal(f.task.context.synthetic_consent,undefined,'Consent is consumed, not global');
  assert.equal((await f.run('coloque um gráfico no 1º slide')).status,'waiting');
});

test('a full-slide image resets rotation and rounded corners before claiming full bleed',async()=>{
  const f=await fixture(1,false,true);
  const result=await f.run('Preciso que a foto do 1 slide esteja no slide todo por trás esmaecida',{artboard_id:'board-1',selection_ids:['manual-image']});
  assert.equal(result.status,'completed');const image=f.state.document.nodes['manual-image'];
  assert.deepEqual(image.frame,{x:0,y:0,w:1440,h:900});assert.equal(image.rotation,0);assert.equal(image.image.fit,'cover');assert.equal(image.z_index,-10000);
  assert.deepEqual(image.style.corner_radii,{tl:0,tr:0,br:0,bl:0});assert.ok(Math.abs(image.style.opacity-.3)<1e-6);
});

test('the whole first slide is not interpreted as permission to change images on every slide',async()=>{
 const f=await fixture(2,false,'both'),other=structuredClone(f.state.document.nodes['other-image']);
 const result=await f.run('Preciso que a foto do primeiro slide esteja no slide todo por trás esmaecida',{artboard_id:'board-1'});
 assert.equal(result.status,'completed');assert.deepEqual(f.state.document.nodes['other-image'],other);assert.equal(f.state.document.nodes['manual-image'].frame.w,1440);
});

test('a model promise without any tool never becomes a saved alteration',async()=>{
  const f=await fixture(1,true);let requests=0;
  const outcome=await f.run('Mude os elementos para algo moderno',{model:async()=>{requests++;return{reply:'Tudo foi alterado e salvo!',tools:[],done:true};}});
  assert.equal(requests,2,'One bounded repair rather than an endless loop');
  assert.equal(outcome.status,'waiting');assert.equal(f.calls.length,0);
  assert.match(outcome.reply,/Não consegui aplicar/);
  assert.doesNotMatch(f.events.filter((e)=>e.event==='message').map((e)=>e.value.text).join(' '),/Tudo foi alterado/);
});

test('natural style requests and conversational replies cannot display an unverified completion claim',async()=>{
  const f=await fixture(1,true);
  const result=await f.run('Quero algo mais moderno e feliz',{model:async()=>({reply:'Atualizei tudo e salvei o deck!',tools:[],done:true})});
  assert.match(result.reply,/Não consegui aplicar/);assert.equal(f.calls.length,0);assert.doesNotMatch(result.reply,/Atualizei/);
  const conversation=await f.run('O que você recomenda?',{model:async()=>({reply:'Use mais espaço em branco para destacar o título.',tools:[],done:true})});
  assert.doesNotMatch(conversation.reply,/O documento não foi alterado/);assert.match(conversation.reply,/espaço em branco/);
  const lie=await f.run('Ficou melhor?',{model:async()=>({reply:'Atualizei os slides e salvei tudo.',tools:[],done:true})});
  assert.match(lie.reply,/O documento não foi alterado/);assert.doesNotMatch(lie.reply,/Atualizei/);
});

test('an explicit target protects the other pages even when the model returns a valid out-of-scope operation',async()=>{
  const f=await fixture(2,true);
  const outcome=await f.run('Altere a cor no 2º slide',{model:async()=>({reply:'Feito!',tools:[{name:'apply_operations',summary:'Mudar cor',operations:[{op:'node.update',id:'manual-card',patch:{style:{opacity:.5}}}]}],done:true})});
  assert.equal(outcome.status,'waiting');assert.equal(f.calls.length,0);
  assert.equal(f.state.document.nodes['manual-card'].style.opacity,1);
  assert.ok(f.events.some((e)=>e.event==='activity'&&e.value.code==='DESIGN_TOOL_SCOPE'));
});

test('provider failure preserves the brief without saving generic placeholder slides',async()=>{
  const f=await fixture();
  const outcome=await f.run('Crie 3 slides para testar',{model:async()=>{throw Error('quota');}});
  assert.equal(outcome.status,'failed');assert.equal(outcome.receipts.filter((r)=>r.changed).length,0);
  assert.equal(f.state.document.artboards.length,1);assert.equal(Object.keys(f.state.document.nodes).length,0);
  assert.ok(f.task.context.brief.includes('Crie 3 slides'));
  assert.deepEqual(f.events.findLast((e)=>e.event==='error').value.committed_versions,outcome.receipts.map((r)=>r.version));
});

test('ordinal target outside existing pages produces an explicit error instead of editing a different slide',async()=>{
  const f=await fixture(2);
  assert.throws(()=>resolveAgentTarget(f.state.document,{message:'no 4º slide',message_id:randomUUID()},{}),/não tem a prancheta 4/);
});

test('generation credentials stay separate and quota failures make one request',async()=>{
  const keys=['WORKERS_AI_ACCOUNT_ID','WORKERS_AI_API_TOKEN','WORKERS_AI_GENERATION_ACCOUNT_ID','WORKERS_AI_GENERATION_API_TOKEN','TOKEN_WORKERAI'];
  const saved=Object.fromEntries(keys.map((key)=>[key,process.env[key]])),fetch=global.fetch;
  try{
    process.env.WORKERS_AI_ACCOUNT_ID='chat-account';process.env.WORKERS_AI_API_TOKEN='chat-token';
    delete process.env.WORKERS_AI_GENERATION_ACCOUNT_ID;delete process.env.WORKERS_AI_GENERATION_API_TOKEN;
    let requests=0;
    global.fetch=async()=>{requests++;throw Error('Must not fetch with missing generation credentials');};
    await assert.rejects(()=>designAgentModel([{role:'user',content:'test'}],'generation'),(error)=>error.code==='DESIGN_AI_NOT_CONFIGURED');
    assert.equal(requests,0);
    process.env.WORKERS_AI_GENERATION_ACCOUNT_ID='generation-account';process.env.WORKERS_AI_GENERATION_API_TOKEN='generation-token';
    global.fetch=async(url,options)=>{
      requests++;assert.match(String(url),/generation-account/);assert.equal(options.headers.Authorization,'Bearer generation-token');
      return new Response(JSON.stringify({error:{message:'quota'}}),{status:429,headers:{'content-type':'application/json'}});
    };
    await assert.rejects(()=>designAgentModel([{role:'user',content:'test'}],'generation'),(error)=>error.code==='DESIGN_AI_QUOTA');
    assert.equal(requests,1);
  }finally{
    global.fetch=fetch;for(const key of keys)if(saved[key]===undefined)delete process.env[key];else process.env[key]=saved[key];
  }
});

test('task store rejects viewers and concurrent writers before adding a turn',async()=>{
  const saved=db.getClient,sql=[];
  let concurrent=false;
  db.getClient=async()=>({release(){},async query(text){sql.push(text);
    if(text.includes('SELECT d.*'))return{rowCount:1,rows:[{project_owner:principal.id}]};
    if(text.includes('SELECT m.*,t.context'))return{rowCount:0,rows:[]};
    if(text.startsWith('SELECT id FROM design_agent_messages'))return{rowCount:concurrent?1:0,rows:concurrent?[{id:randomUUID()}]:[]};
    return{rowCount:0,rows:[]};}});
  try{
    await assert.rejects(()=>beginDesignAgentTurn(randomUUID(),{...principal,role:'viewer'},{message_id:randomUUID(),message:'Altere'}),(error)=>error.code==='DESIGN_FORBIDDEN');
    assert.ok(sql.includes('ROLLBACK'));assert.ok(!sql.some((s)=>s.startsWith('INSERT')));
    sql.length=0;concurrent=true;
    await assert.rejects(()=>beginDesignAgentTurn(randomUUID(),principal,{message_id:randomUUID(),message:'Altere'}),(error)=>error.code==='DESIGN_AGENT_RUNNING');
    assert.ok(!sql.some((s)=>s.startsWith('INSERT')));
  }finally{db.getClient=saved;}
});

test('replaying a message returns its stored result without replaying tools; changing its body is rejected',async()=>{
  const saved=db.getClient,designId=randomUUID(),taskId=randomUUID(),input={message_id:randomUUID(),message:'Crie 8 slides'};
  const requestHash=createHash('sha256').update(JSON.stringify({designId,actorId:principal.id,...input})).digest('hex');
  const sql=[];
  db.getClient=async()=>({release(){},async query(text){sql.push(text);
    if(text.includes('SELECT d.*'))return{rowCount:1,rows:[{project_owner:principal.id}]};
    if(text.includes('SELECT m.*,t.context'))return{rowCount:1,rows:[{design_id:designId,actor_id:principal.id,request_hash:requestHash,task_id:taskId,context:{brief:'Crie 8 slides'},task_status:'completed',status:'completed',reply:'Etapas confirmadas.',receipts:[{version:8}],updated_at:new Date()}]};
    return{rowCount:0,rows:[]};}});
  try{
    const replay=await beginDesignAgentTurn(designId,principal,input);
    assert.equal(replay.replay.reply,'Etapas confirmadas.');assert.equal(replay.task.id,taskId);
    assert.ok(!sql.some((s)=>s.startsWith('INSERT')));
    await assert.rejects(()=>beginDesignAgentTurn(designId,principal,{...input,message:'Crie 9 slides'}),(error)=>error.code==='DESIGN_MESSAGE_CONFLICT');
  }finally{db.getClient=saved;}
});

test('continuing a partial creation uses the generation account and never duplicates pages',async()=>{
  const f=await fixture();
  assert.equal((await f.run('Crie 2 slides',{model:async()=>{throw Error('temporary');}})).status,'failed');
  assert.equal(f.task.context.generation_pending,true);
  const boardIds=f.state.document.artboards.map((b)=>b.id);
  const outcome=await f.run('continue',{model:async(_messages,kind)=>{
    assert.equal(kind,'generation');
    return composition(2);
  }});
  assert.equal(outcome.status,'completed');assert.equal(f.state.document.artboards.length,2);assert.equal(f.state.document.artboards[0].id,boardIds[0]);
  assert.equal(f.task.context.generation_pending,false);
});

test('cancelling after page two retains the eight-page plan; continue derives progress from document stamps',async()=>{
  const f=await fixture(),controller=new AbortController();let committed=0;
  const interrupted=await f.run('Crie um deck de 8 slides para testar',{model:async()=>composition(8),signal:controller.signal,onEvent:(event)=>{if(event==='document'&&++committed===2)controller.abort();}});
  assert.equal(interrupted.status,'interrupted');assert.equal(f.state.document.artboards.length,2);
  assert.equal(f.task.context.generation_pending,true);assert.equal(f.task.context.generation_plan.count,8);
  const firstIds=f.state.document.artboards.map((board)=>board.id),requestId=f.task.context.generation_plan.request_id;
  delete f.task.context.generation_artboard_ids; // Simulate a crash between the receipt and context checkpoint.
  const resumed=await f.run('continue',{model:async()=>{throw Error('A persisted composition must resume without another provider request');}});
  assert.equal(resumed.status,'completed');assert.equal(f.state.document.artboards.length,8);
  assert.deepEqual(f.state.document.artboards.slice(0,2).map((board)=>board.id),firstIds);
  const stamped=f.state.document.artboards.filter((board)=>board.metadata.generation_request_id===requestId);
  assert.equal(stamped.length,8);assert.equal(new Set(stamped.map((board)=>board.metadata.generation_index)).size,8);
  assert.ok(stamped.every((board)=>board.metadata.generation_task_id===f.task.id));
  assert.equal(resumed.receipts.filter((receipt)=>receipt.changed).length,6);
});

test('Pexels placement accepts the real media contract without mime_type and retains attribution',async()=>{
  const f=await fixture(1,true);let step=0;
  const assetId=randomUUID();
  const outcome=await f.run('Adicione uma foto na primeira página',{
    model:async(messages)=>{if(step++===0)return{reply:'',tools:[{name:'search_images',query:'happy creative team',orientation:'landscape'}],done:false};const result=messages.findLast(m=>m.role==='tool');assert.ok(result?.tool_call_id);assert.ok(messages.some(m=>m.role==='assistant'&&m.tool_calls?.some(c=>c.id===result.tool_call_id)));return{reply:'Foto inserida.',tools:[{name:'place_pexels_image',photo_id:42,artboard_id:'board-1',frame:{x:0,y:0,w:1440,h:900},opacity:1,behind:true}],done:true};},
    media:async(method,url)=>method==='GET'?{photos:[{id:42,photographer:'Fotógrafo'}]}:{asset_id:assetId,storage_key:`assets/${assetId}.webp`,source:'pexels',alt_text:'Equipe criativa',photographer:'Fotógrafo',photographer_url:'https://www.pexels.com/@example',source_url:'https://www.pexels.com/photo/example-42/'},
  });
  assert.equal(outcome.status,'completed');
  const asset=f.state.document.assets[assetId];assert.equal(asset.media_type,'image/webp');assert.equal(asset.metadata.photographer,'Fotógrafo');
  assert.equal(asset.metadata.photographer_url,'https://www.pexels.com/@example');assert.equal(asset.metadata.source_url,'https://www.pexels.com/photo/example-42/');
  assert.ok(Object.values(f.state.document.nodes).some((node)=>node.kind==='image'&&node.image.asset_id===assetId));
});
