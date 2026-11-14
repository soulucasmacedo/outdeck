// Regressions from real requests that failed in production on 13/11/2026.
// Provider calls are mocked; documents use the real compiled Rust core.
const assert=require('node:assert/strict');
const {test}=require('node:test');
const {randomUUID}=require('node:crypto');
const {runDesignAgentTurn}=require('../dist/services/design-agent.js');
const {designCore}=require('../dist/services/design-core.js');
const {enumeratedDesignCount}=require('../dist/services/design-creation-count.js');

const principal={kind:'user',id:randomUUID(),email:'test@example.invalid',name:'Test',role:'member'};
const direction={concept:'Guia claro para a equipe de captação.',typography:'Títulos amplos e apoio legível.',imagery:'Ícones lineares e blocos de cor.',rhythm:'Uma etapa por página.',palette:{paper:'#F6F4EE',ink:'#1D2B2A',accent:'#2F7D6D',muted:'#6B7672',card:'#E4E9E2',alternate:'#D9E7F2'}};
const board=(name,texts,size=[1600,900])=>({name,width:size[0],height:size[1],background:'#FFFFFF',nodes:texts.map((text,i)=>({id:'t'+i,kind:'text',box:[80,80+i*150,1400,120],text,size:i?32:56,role:i?'body':'title'}))});
const scene=(title,boards)=>({done:true,tools:[{name:'compose_scene',title,direction,artboards:boards}]});
const lastContext=messages=>messages.filter(message=>message.role==='user').map(message=>{try{return JSON.parse(message.content);}catch{return undefined;}}).filter(value=>value&&typeof value==='object').at(-1);
const lastTool=messages=>messages.filter(message=>message.role==='tool').map(message=>message.content).join(' ');

function freeMode(t){
  const old={DESIGN_FREE_COMPOSITION:process.env.DESIGN_FREE_COMPOSITION,DESIGN_ART_DIRECTION_APPROVAL:process.env.DESIGN_ART_DIRECTION_APPROVAL};
  Object.assign(process.env,{DESIGN_FREE_COMPOSITION:'1',DESIGN_ART_DIRECTION_APPROVAL:'1'});
  t.after(()=>{for(const[k,v]of Object.entries(old)){if(v===undefined)delete process.env[k];else process.env[k]=v;}});
}

async function fixture(){
  let document=(await designCore({action:'create',id:randomUUID(),title:'Novo design'})).document;
  document=(await designCore({action:'apply',document,base_version:document.version,transaction_id:randomUUID(),actor:'user',operations:[{op:'artboard.add',artboard:{id:'board-1',name:'Página 1',frame:{x:0,y:0,w:1600,h:900},background:{type:'solid',color:[1,1,1,1]}}}]})).document;
  const task={id:randomUUID(),status:'running',context:{}};
  let state={document,canUndo:false,canRedo:false};
  async function run(message,{artboard_id,scope,model}={}){
    return runDesignAgentTurn({input:{message_id:randomUUID(),message,artboard_id,scope},principal,state,task,emit:()=>{}},{
      core:designCore,model:model??(async()=>{throw Error('Unexpected model call');}),checkpoint:async()=>{},
      mutate:async input=>{const result=await designCore({action:'apply',document:state.document,base_version:input.base_version,transaction_id:input.operation_id,actor:input.actor,operations:input.operations,editable_node_ids:input.editable_node_ids});state={document:result.document,receipt:result.receipt,canUndo:true,canRedo:false};return state;},
    });
  }
  return {run,task,get state(){return state;}};
}
const pageTexts=(document,id)=>Object.values(document.nodes).filter(node=>node.artboard_id===id&&node.kind==='text').map(node=>node.text.runs.map(run=>run.text).join(''));

// Three approved pages built by the agent, as in the production project.
async function deck(t){
  freeMode(t);
  const f=await fixture();
  await f.run('Crie uma apresentação de 3 slides sobre captação de vídeo',{model:async()=>scene('Guia de captação',[
    board('Objetivo',['Objetivo da captação','Entregar a demanda do dia.']),
    board('Preparação',['Preparação','Revise bateria, lapela e cartões.']),
    board('Checklist',['Checklist final','Confirme autorização e backup.']),
  ])});
  const built=await f.run('aprovo');assert.equal(built.status,'completed');
  assert.equal(f.state.document.artboards.length,3);
  return f;
}

test('a numbered outline in a presentation request is the minimum page count',()=>{
  assert.equal(enumeratedDesignCount('Organize os slides:\n1. Objetivo\n2. Preparação\n3. Checklist'),3);
  assert.equal(enumeratedDesignCount('Organize os slides:\n1. A\n2. B\n4. D'),2);
  assert.equal(enumeratedDesignCount('Slides:\n2. começa no dois\n3. três'),undefined);
  assert.equal(enumeratedDesignCount('Post com 1. preço e 2. horário'),undefined);
  assert.equal(enumeratedDesignCount('Lista sem formato:\n1. A\n2. B'),undefined);
});

test('ten numbered topics never become six slides (production 13/11)',async t=>{
  freeMode(t);
  const f=await fixture();let calls=0;
  const topics=['Objetivo','Preparação','Autorização de imagem','Qualidade técnica','Depoimentos','Fotos de antes e depois','Captações extras','Imagens de apoio','Pós-captação','Checklist final'];
  const message='Crie uma apresentação visual, simples e objetiva do briefing de captação.\n\nOrganize os slides na ordem da captação:\n\n'+topics.map((topic,i)=>`${i+1}. ${topic}: orientação curta.`).join('\n')+'\n\nUse slides adicionais quando necessário.';
  const result=await f.run(message,{model:async messages=>{
    calls++;const request=lastContext(messages).creation_request;
    assert.equal(request.count_min,10);assert.equal(request.count,10);
    if(calls===1)return scene('Guia de captação',topics.slice(0,6).map(topic=>board(topic,[topic,'Orientação curta.'])));
    assert.match(lastTool(messages),/DESIGN_PAGE_COUNT/);assert.match(lastTool(messages),/10 tópicos/);
    return scene('Guia de captação',[...topics,'Kits por tipo de captação'].map(topic=>board(topic,[topic,'Orientação curta.'])));
  }});
  assert.equal(calls,2);assert.equal(result.status,'waiting',JSON.stringify({result,failure:f.task.context.last_failure}));
  assert.equal(f.task.context.proposal.slides.length,11);assert.equal(f.task.context.generation_plan.count,11);
});

test('without a quantity the model sizes the piece; an explicit quantity stays exact',async t=>{
  freeMode(t);
  const open=await fixture();
  const sized=await open.run('Crie uma apresentação sobre boas práticas de captação',{model:async messages=>{
    const request=lastContext(messages).creation_request;assert.equal(request.count_min,1);assert.equal(request.count_max,12);
    return scene('Boas práticas',['Abertura','Luz','Som','Fechamento'].map(name=>board(name,[name,'Resumo da etapa.'])));
  }});
  assert.equal(sized.status,'waiting');assert.equal(open.task.context.generation_plan.count,4);
  const exact=await fixture();let calls=0;
  await exact.run('Crie 3 slides sobre boas práticas de captação',{model:async messages=>{
    calls++;const request=lastContext(messages).creation_request;assert.equal(request.count,3);assert.equal(request.count_min,undefined);
    if(calls===1)return scene('Boas práticas',['A','B','C','D'].map(name=>board(name,['Etapa '+name,'Resumo.'])));
    assert.match(lastTool(messages),/exatamente 3/);
    return scene('Boas práticas',['A','B','C'].map(name=>board(name,['Etapa '+name,'Resumo.'])));
  }});
  assert.equal(calls,2);assert.equal(exact.task.context.generation_plan.count,3);
});

test('a long briefing on a blank page becomes a creation, not a scope refusal (production 13/11)',async t=>{
  freeMode(t);
  const f=await fixture();
  const result=await f.run('Crie um briefing prático e objetivo para os filmmakers, voltado à equipe fixa e aos freelancers.\n\nOrganize o conteúdo em: antes, durante e depois da captação, com orientações sobre:\n\n- Preparação dos equipamentos.\n- Autorização de imagem.\n- Organização dos arquivos.\n\nFinalize com um checklist.',{model:async messages=>{
    const request=lastContext(messages).creation_request;assert.ok(request);assert.equal(request.count_max,12);
    return scene('Briefing de captação',['Antes','Durante','Depois','Checklist'].map(name=>board(name,[name,'Orientações da etapa.'])));
  }});
  assert.equal(result.status,'waiting');assert.notEqual(result.error_code,'DESIGN_TOOL_SCOPE');assert.equal(f.task.context.proposal.slides.length,4);
});

test('"não gostei do design, deixe mais moderno" redesigns every page with its content (production 13/11)',async t=>{
  const f=await deck(t);
  const before=f.state.document.artboards.map(b=>({id:b.id,x:b.frame.x,texts:pageTexts(f.state.document,b.id)}));
  const proposal=await f.run('nao gostei do design deixe mais moderno',{artboard_id:before[0].id,model:async messages=>{
    const request=lastContext(messages).creation_request;
    assert.deepEqual(request.replace_artboard_ids,before.map(b=>b.id));
    assert.deepEqual(request.redesign.pages.map(page=>page.texts.map(item=>item.text)),before.map(b=>b.texts));
    return scene('Guia de captação',before.map((page,i)=>board('Moderno '+(i+1),page.texts)));
  }});
  assert.equal(proposal.status,'waiting');assert.match(proposal.reply,/3 páginas atuais serão substituídas/);
  assert.deepEqual(f.state.document.artboards.map(b=>b.id),before.map(b=>b.id),'Nothing changes before approval.');
  const done=await f.run('aprovo');
  assert.equal(done.status,'completed');assert.match(done.reply,/Redesenhei 3 página/);
  const after=f.state.document.artboards;
  assert.equal(after.length,3);
  assert.ok(after.every(b=>!before.some(old=>old.id===b.id)),'Old pages are replaced.');
  assert.deepEqual(after.map(b=>b.name),['Moderno 1','Moderno 2','Moderno 3']);
  assert.deepEqual(after.map(b=>b.frame.x),before.map(b=>b.x));
  assert.deepEqual(after.map(b=>pageTexts(f.state.document,b.id)),before.map(b=>b.texts));
  assert.ok(Object.values(f.state.document.nodes).every(node=>after.some(b=>b.id===node.artboard_id)),'No orphan objects remain.');
});

test('one named page is redesigned in place and the deck order is preserved',async t=>{
  const f=await deck(t);
  const ids=f.state.document.artboards.map(b=>b.id);
  await f.run('refaça o design deste slide, mais moderno',{artboard_id:ids[1],model:async messages=>{
    const request=lastContext(messages).creation_request;assert.deepEqual(request.replace_artboard_ids,[ids[1]]);
    return scene('Preparação',[board('Preparação nova',['Preparação','Revise bateria, lapela e cartões.'])]);
  }});
  await f.run('aprovo');
  const after=f.state.document.artboards;
  assert.deepEqual(after.map(b=>b.name),['Objetivo','Preparação nova','Checklist']);
  assert.equal(after[0].id,ids[0]);assert.equal(after[2].id,ids[2]);assert.notEqual(after[1].id,ids[1]);
});

test('an element-specific style request keeps the direct editing route',async t=>{
  const f=await deck(t);
  await f.run('deixe o título mais moderno',{artboard_id:f.state.document.artboards[0].id,model:async messages=>{
    const context=lastContext(messages);assert.equal(context.creation_request,undefined);
    return {done:true,reply:'Posso ajustar a fonte do título.',tools:[]};
  }});
  assert.equal(f.task.context.generation_plan?.replace_artboard_ids,undefined);
});

test('a long deck arrives in batches and becomes one proposal without resending accepted pages',async t=>{
  freeMode(t);
  const f=await fixture();const sizes=[3,3,1];let calls=0;
  const result=await f.run('Crie 7 slides sobre o fluxo de captação',{model:async messages=>{
    const request=lastContext(messages).creation_request,already=calls?sizes.slice(0,calls).reduce((a,b)=>a+b,0):0;
    assert.equal(request.scene_batch,undefined,'Accepted pages stay on the server.');
    if(already)assert.match(lastTool(messages),new RegExp(`"received":${already}`));
    const batch=Array.from({length:sizes[calls]},(_,i)=>board('Etapa '+(already+i+1),['Etapa '+(already+i+1),'Orientação curta.']));calls++;
    return scene('Fluxo de captação',batch);
  }});
  assert.equal(calls,3,JSON.stringify({result,failure:f.task.context.last_failure}));assert.equal(result.status,'waiting');assert.equal(f.task.context.proposal.slides.length,7);
  assert.equal(f.task.context.generation_plan.scene_batch,undefined);
  await f.run('aprovo');
  assert.deepEqual(f.state.document.artboards.map(b=>b.name),Array.from({length:7},(_,i)=>'Etapa '+(i+1)));
});

test('a turn that runs out of model calls keeps the accepted batches for “continue”',async t=>{
  freeMode(t);
  const old=process.env.DESIGN_AGENT_MAX_MODEL_CALLS_PER_TURN;process.env.DESIGN_AGENT_MAX_MODEL_CALLS_PER_TURN='2';
  t.after(()=>{if(old===undefined)delete process.env.DESIGN_AGENT_MAX_MODEL_CALLS_PER_TURN;else process.env.DESIGN_AGENT_MAX_MODEL_CALLS_PER_TURN=old;});
  const f=await fixture();let calls=0;
  const page=n=>board('Etapa '+n,['Etapa '+n,'Orientação curta.']);
  const first=await f.run('Crie 7 slides sobre o fluxo de captação',{model:async()=>{calls++;return scene('Fluxo',calls===1?[page(1),page(2),page(3)]:[page(4),page(5),page(6)]);}});
  assert.equal(first.status,'waiting');assert.match(first.reply,/6 de 7 páginas/);assert.match(first.reply,/continue/);
  const second=await f.run('continue',{model:async messages=>{
    calls++;assert.deepEqual(lastContext(messages).creation_request.received_pages,[1,2,3,4,5,6].map(n=>'Etapa '+n));
    return scene('Fluxo',[page(7)]);
  }});
  assert.equal(calls,3);assert.equal(second.status,'waiting');assert.equal(f.task.context.proposal.slides.length,7);
});

test('invented data is rejected in its own batch, and only that batch is resent',async t=>{
  freeMode(t);
  const f=await fixture();let calls=0;
  const page=(n,extra='Orientação curta.')=>board('Etapa '+n,['Etapa '+n,extra]);
  const result=await f.run('Crie 4 slides sobre o fluxo de captação',{model:async messages=>{
    calls++;
    if(calls===1)return scene('Fluxo',[page(1),page(2)]);
    if(calls===2)return scene('Fluxo',[page(3,'Ligue para (11) 98765-4321.'),page(4)]);
    assert.match(lastTool(messages),/DESIGN_FACT_UNSOURCED/);assert.match(lastTool(messages),/"received":2/);
    return scene('Fluxo',[page(3),page(4)]);
  }});
  assert.equal(calls,3,JSON.stringify({calls,texts:f.task.context.proposal?.slides,failure:f.task.context.last_failure}));assert.equal(result.status,"waiting");assert.equal(f.task.context.proposal.slides.length,4);
});
