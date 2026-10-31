// Explicit live-provider acceptance test. Synthetic data and an isolated test database only.
const assert = require('node:assert/strict');
const db = require('../dist/db/index.js');

assert.ok(process.argv.includes('--live-ai'), 'Pass --live-ai to authorize inference for this synthetic acceptance test');
assert.match(new URL(process.env.DATABASE_URL).pathname, /^\/outdeck_reliability_test_[a-z0-9_]+$/, 'Only isolated test databases are allowed');
const base = 'http://127.0.0.1:8084/api/v1';
let presentationId;
async function turn(message,mode = 'discuss',stop = false) {
  const controller = new AbortController();
  const started = Date.now();
  const response = await fetch(`${base}/presentations/${presentationId}/chat`,{ method:'POST',signal:controller.signal,
    headers:{ authorization:`Bearer ${process.env.OUTDECK_API_TOKEN}`,'content-type':'application/json' },body:JSON.stringify({ message,mode }) });
  assert.equal(response.status,200);
  const decoder = new TextDecoder();
  let buffer = '', count = 0, firstDelta, messageResult, finished = false, publicText = '';
  try {
    for await (const chunk of response.body) {
      buffer += decoder.decode(chunk,{ stream:true }).replace(/\r\n/g,'\n');
      let boundary;
      while ((boundary = buffer.indexOf('\n\n')) >= 0) {
        const frame = buffer.slice(0,boundary); buffer = buffer.slice(boundary+2);
        const event = frame.match(/^event: (.+)$/m)?.[1];
        const data = frame.match(/^data: (.+)$/m)?.[1];
        if(!data) continue;
        const payload = JSON.parse(data);
        if(event === 'assistant_delta') {
          firstDelta ??= Date.now()-started; count++; publicText += payload.delta;
          if(stop) controller.abort();
        }
        if(event === 'message') messageResult = payload;
        if(event === 'error') throw Error(payload.message);
        if(event === 'done') finished = true;
      }
    }
  } catch(error) { if(!stop || !controller.signal.aborted) throw error; }
  if(stop) { assert.ok(controller.signal.aborted); return { stopped:true,deltas:count }; }
  assert.ok(finished); assert.ok(messageResult); assert.ok(count > 1,'Expected real incremental public reply');
  assert.doesNotMatch(publicText, /reasoning_content|<think>|"commands"|"args"/);
  console.log(JSON.stringify({ mode,deltas:count,first_delta_ms:firstDelta,total_ms:Date.now()-started,reply:messageResult.content }));
  return messageResult;
}

(async()=>{
  const user = (await db.query("SELECT id FROM users WHERE role='admin' ORDER BY created_at LIMIT 1")).rows[0];
  assert.ok(user);
  const project = (await db.query("INSERT INTO projects(user_id,name) VALUES ($1,'Conversation · synthetic QA') RETURNING id",[user.id])).rows[0];
  presentationId = (await db.query("INSERT INTO presentations(project_id,title) VALUES ($1,'Piloto de vendas · synthetic QA') RETURNING id",[project.id])).rows[0].id;
  const text = (id,value,x=600000,y=500000,w=10000000,h=1200000) => ({id,type:'text',text:value,font_role:'heading',font_size:28,color:'102A43',bold:false,italic:false,align:'left',valign:'top',margin:0,frame:{x,y,w,h},style:{z_index:2,rotation:0,opacity:1}});
  const deck = {schema:'outdeck.deck/2',title:'Piloto de vendas',size:{w:12192000,h:6858000},theme:{font_display:'Barlow Condensed',font_header:'Poppins',font_body:'Manrope',design_family:'brand_mono',background_color:'F5F7FA',primary_color:'102A43',secondary_color:'00C2A8'},slides:[
    {id:'s1',title:'Resultados do trimestre',layout_type:'freeform',speaker_notes:'',elements:[text('title','Resultados do trimestre'),text('intro','Objetivo: aprovar um piloto comercial de 90 dias. Público: diretoria.',600000,2000000,10000000,1600000)]},
    {id:'s2',title:'Receita',layout_type:'freeform',speaker_notes:'',elements:[text('title','Receita mensal'),{id:'revenue',type:'chart',chart_type:'bar',title:'Receita mensal',categories:['Jul','Ago','Set'],series:[{name:'Receita',values:[100000,120000,150000]}],design:'auto',show_values:true,value_prefix:'R$ ',compact:true,frame:{x:1000000,y:2000000,w:10000000,h:3600000},style:{z_index:1,rotation:0,opacity:1}}]},
    {id:'s3',title:'Decisão',layout_type:'freeform',speaker_notes:'',elements:[text('title','Decisão solicitada'),text('decision','Aprovar piloto de 90 dias. Ainda não há orçamento ou meta aprovados.',600000,2000000,10000000,1600000)]},
  ]};
  await db.query('INSERT INTO documents(presentation_id,doc) VALUES ($1,$2)',[presentationId,JSON.stringify(deck)]);
  await turn('Analise a narrativa e o visual deste deck para a diretoria. Qual melhoria você recomenda primeiro e por quê? Dê duas alternativas concretas sem inventar números. Vamos conversar antes de editar.');
  assert.equal((await db.query('SELECT version FROM documents WHERE presentation_id=$1',[presentationId])).rows[0].version,0);
  await turn('Vamos aplicar um ajuste pequeno: troque somente o texto do elemento title do slide 1 para "Tração comercial e decisão sobre o piloto". Não mude nenhum outro elemento, dado, fonte ou tema.','auto');
  const after = (await db.query('SELECT version,doc FROM documents WHERE presentation_id=$1',[presentationId])).rows[0];
  assert.equal(after.version,1); assert.equal(after.doc.slides[0].elements[0].text,'Tração comercial e decisão sobre o piloto');
  // user_edited metadata may be normalized by the canonical model; validate untouched slides and fields.
  assert.deepEqual(after.doc.slides.slice(1),deck.slides.slice(1)); assert.deepEqual(after.doc.theme,deck.theme);
  await turn('Por que essa mudança de título ajuda a diretoria? Relacione sua resposta ao objetivo que discutimos e proponha o próximo passo. Apenas converse, sem editar.');
  await turn('Quero discutir com bastante detalhe três narrativas possíveis para apresentar essa evolução de receita.', 'discuss',true);
  let receipt;
  for(let n=0;n<30;n++) {
    receipt = (await db.query("SELECT metadata FROM chat_messages WHERE session_id IN (SELECT id FROM chat_sessions WHERE presentation_id=$1) AND role='assistant' ORDER BY created_at DESC LIMIT 1",[presentationId])).rows[0];
    if(receipt?.metadata?.errorCode==='AI_CANCELLED') break;
    await new Promise(resolve=>setTimeout(resolve,100));
  }
  assert.equal(receipt?.metadata?.errorCode,'AI_CANCELLED');
  assert.equal((await db.query('SELECT version FROM documents WHERE presentation_id=$1',[presentationId])).rows[0].version,1);
  console.log(JSON.stringify({status:'passed',presentationId,conversation:true,incremental:true,editScoped:true,history:true,cancelled:true}));
})().catch(error=>{console.error(error.message);process.exitCode=1;}).finally(()=>db.closePool());
