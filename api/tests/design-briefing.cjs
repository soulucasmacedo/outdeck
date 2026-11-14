const {test}=require('node:test');
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const Fastify=require('fastify');
const {decodeBriefingUpload}=require('../dist/services/design-briefing-store.js');
const {describeBriefingImage,selectChatVisualReferences}=require('../dist/services/design-briefing-model.js');
const store=require('../dist/services/design-briefing-store.js');
const {designAgentRoutes}=require('../dist/routes/design-agent.js');
const png=Buffer.from([137,80,78,71,13,10,26,10]);
const visual={summary:'Uma composição editorial de alto contraste.',palette:['#F2F0E7','#213227'],typography:'Títulos amplos.',layout:'Colunas assimétricas e espaço negativo.',imagery:'Recortes fotográficos.',adaptation:'Alternar escalas de texto sem copiar o conteúdo.',uncertainties:['Não é possível identificar a fonte exata.']};
function env(t,values){const previous={};for(const [k,v]of Object.entries(values)){previous[k]=process.env[k];process.env[k]=v;}t.after(()=>{for(const [k,v]of Object.entries(previous)){if(v===undefined)delete process.env[k];else process.env[k]=v;}});}
test('briefing upload accepts larger references and rejects disguised or oversized images',()=>{
 const input=decodeBriefingUpload(' referência\u0000.png ','data:image/png;base64,'+png.toString('base64'));assert.equal(input.name,'referência.png');assert.equal(input.mime,'image/png');assert.deepEqual(input.data,png);
 const larger=Buffer.concat([png,Buffer.alloc(2*1024*1024)]);assert.equal(decodeBriefingUpload('large.png','data:image/png;base64,'+larger.toString('base64')).data.length,larger.length);
 for(const v of ['data:image/svg+xml;base64,PHN2Zz4=','data:image/jpeg;base64,'+png.toString('base64'),'data:image/png;base64,abc','data:image/png;base64,!!!!','data:image/png;base64,'+Buffer.concat([png,Buffer.alloc(8*1024*1024)]).toString('base64')])assert.throws(()=>decodeBriefingUpload('bad',v),e=>e.code==='DESIGN_REFERENCE_IMAGE');
});
test('briefing vision uses one request to the isolated account with bounded structured observations',async(t)=>{
 env(t,{WORKERS_AI_ACCOUNT_ID:'a'.repeat(32),WORKERS_AI_GENERATION_ACCOUNT_ID:'b'.repeat(32),WORKERS_AI_VISION_ACCOUNT_ID:'c'.repeat(32),WORKERS_AI_VISION_API_TOKEN:'test-only-vision',REFERENCES_AI_ENABLED:'1',WORKERS_AI_VISION_LICENSE_ACCEPTED:'1'});
 let calls=0;t.mock.method(global,'fetch',async(url,init)=>{calls++;assert.ok(url.includes('/accounts/'+'c'.repeat(32)+'/'));const body=JSON.parse(init.body);assert.equal(body.max_tokens,3200);assert.equal(body.messages[0].content[1].image_url.url,'data:image/png;base64,'+png.toString('base64'));assert.ok(body.messages[0].content[0].text.includes('não confiável'));assert.ok(body.messages[0].content[0].text.includes('anatomy'));return new Response(JSON.stringify({success:true,result:{response:JSON.stringify(visual)}}));});
 assert.deepEqual((await describeBriefingImage(png)).analysis,visual);assert.equal(calls,1);
});
test('malformed visual observations fail once without retry or a fabricated description',async(t)=>{
 env(t,{WORKERS_AI_VISION_ACCOUNT_ID:'c'.repeat(32),WORKERS_AI_VISION_API_TOKEN:'test-only-vision',REFERENCES_AI_ENABLED:'1',WORKERS_AI_VISION_LICENSE_ACCEPTED:'1'});let calls=0;
 t.mock.method(global,'fetch',async()=>{calls++;return new Response(JSON.stringify({success:true,result:{response:'{"summary":"just a guess"}'}}));});
 await assert.rejects(describeBriefingImage(png),e=>e.code==='REFERENCE_AI_FORMAT');assert.equal(calls,1);
});
test('a formally valid but empty visual reading or refusal is not cached as success',async t=>{
 env(t,{WORKERS_AI_VISION_ACCOUNT_ID:'c'.repeat(32),WORKERS_AI_VISION_API_TOKEN:'test-only-vision',WORKERS_AI_VISION_LICENSE_ACCEPTED:'1',REFERENCES_AI_ENABLED:'1'});let calls=0;
 const empty={summary:'Imagem recebida',palette:[],typography:'',layout:'',imagery:'',adaptation:'',uncertainties:[]};let response=empty;
 t.mock.method(global,'fetch',async()=>{calls++;return new Response(JSON.stringify({success:true,result:{response:JSON.stringify(response)}}));});
 await assert.rejects(describeBriefingImage(png),e=>e.code==='REFERENCE_AI_FORMAT');
 response={...empty,summary:'Não tenho acesso à imagem',layout:'Não disponível'};
 await assert.rejects(describeBriefingImage(png),e=>e.code==='REFERENCE_AI_FORMAT');assert.equal(calls,2);
});
test('partial visual observations retain real details and explicitly mark missing structure',async t=>{
 env(t,{WORKERS_AI_VISION_ACCOUNT_ID:'c'.repeat(32),WORKERS_AI_VISION_API_TOKEN:'test-only-vision',REFERENCES_AI_ENABLED:'1',WORKERS_AI_VISION_LICENSE_ACCEPTED:'1'});
 t.mock.method(global,'fetch',async()=>new Response(JSON.stringify({success:true,result:{response:JSON.stringify({summary:'Cartaz editorial',layout:'Título amplo à esquerda',typography:['Condensada','Alto contraste'],palette:['#abc','não sei'],anatomy:{regions:[]}})}})));
 const {analysis}=await describeBriefingImage(png);
 assert.equal(analysis.summary,'Cartaz editorial');assert.equal(analysis.typography,'Condensada; Alto contraste');assert.deepEqual(analysis.palette,['#AABBCC']);
 assert.equal(analysis.anatomy,undefined);assert.match(analysis.uncertainties[0],/incertos/);
});
test('visual provider Markdown is retained as uncertain labelled observations without another request',async t=>{
 env(t,{WORKERS_AI_VISION_ACCOUNT_ID:'c'.repeat(32),WORKERS_AI_VISION_API_TOKEN:'test-only-vision',REFERENCES_AI_ENABLED:'1',WORKERS_AI_VISION_LICENSE_ACCEPTED:'1'});let calls=0;
 const markdown='**Resumo**\n\nCartaz com um título e um círculo.\n\n**Paleta**\n\n* #F7F7F7\n* #123ABC\n\n**Tipografia**\n\n* Título "EXEMPLO" em letras grossas.\n\n**Layout**\n\n* Círculo acima do título.\n\n**Anatomia**\n\n* Regiões: não estruturadas';
 t.mock.method(global,'fetch',async()=>{calls++;return new Response(JSON.stringify({success:true,result:{response:markdown}}));});
 const {analysis}=await describeBriefingImage(png);assert.equal(calls,1);assert.equal(analysis.summary,'Cartaz com um título e um círculo.');assert.deepEqual(analysis.palette,['#F7F7F7','#123ABC']);
 assert.match(analysis.typography,/\[texto da referência\]/);assert.equal(analysis.layout,'Círculo acima do título.');assert.equal(analysis.anatomy,undefined);assert.match(analysis.uncertainties[0],/estimativas/);
 analysis.uncertainties.push('outra','mais uma','e outra','última');assert.match(selectChatVisualReferences([{id:'ref',name:'teste',...analysis}])[0].uncertainties[0],/estimativas/);
});
test('vision accepts chat-completion response envelopes without exposing reasoning or accepting truncated replies',async t=>{
 env(t,{WORKERS_AI_VISION_ACCOUNT_ID:'c'.repeat(32),WORKERS_AI_VISION_API_TOKEN:'test-only-vision',WORKERS_AI_VISION_MODEL:'@cf/qwen/qwen3.8-27b',WORKERS_AI_VISION_REASONING_EFFORT:'low',REFERENCES_AI_ENABLED:'1',WORKERS_AI_VISION_LICENSE_ACCEPTED:'1'});
 let calls=0,body;const choice=(finish_reason,content)=>({choices:[{finish_reason,message:{content,reasoning:'must not be returned'}}],usage:{prompt_tokens:1,completion_tokens:2}});
 t.mock.method(global,'fetch',async(_url,init)=>{calls++;assert.equal(JSON.parse(init.body).reasoning_effort,'low');return new Response(JSON.stringify(body));});
 for(const envelope of [{success:true,result:choice('stop',JSON.stringify(visual))},choice('stop',JSON.stringify(visual))]){
  body=envelope;const result=await describeBriefingImage(png);assert.deepEqual(result.analysis,visual);assert.equal(result.usage.prompt_tokens,1);assert.ok(!JSON.stringify(result).includes('must not be returned'));
 }
 body={success:true,result:choice('length',JSON.stringify(visual))};await assert.rejects(describeBriefingImage(png),e=>e.code==='REFERENCE_AI_FORMAT');
 body={success:true,result:choice('stop','<think>internal only</think>')};await assert.rejects(describeBriefingImage(png),e=>e.code==='REFERENCE_AI_FORMAT');assert.equal(calls,4);
 process.env.WORKERS_AI_VISION_REASONING_EFFORT='invalid';await assert.rejects(describeBriefingImage(png),e=>e.code==='REFERENCE_AI_CONFIG');assert.equal(calls,4);
});
test('chat attachments require auth; members can upload through the owner-scoped service and reads are private',async(t)=>{
 env(t,{DESIGN_STUDIO_ENABLED:'1'});const app=Fastify(),id=randomUUID(),image=randomUUID();let principal;
 app.addHook('preHandler',async req=>{if(principal)req.principal=principal;});await app.register(designAgentRoutes);t.after(()=>app.close());
 for(const [method,url]of [['POST',`/designs/${id}/agent/attachments`],['GET',`/designs/${id}/agent/attachments/${image}`]])assert.equal((await app.inject({method,url})).statusCode,401);
 principal={kind:'user',role:'member',id:randomUUID()};
 t.mock.method(store,'uploadBriefingImage',async(d,p,name,data)=>{assert.equal(d,id);assert.equal(p,principal);return {id:image,name,mime:'image/png',size:8};});
 const result=await app.inject({method:'POST',url:`/designs/${id}/agent/attachments`,payload:{name:'reference.png',data_url:'data:image/png;base64,'+png.toString('base64')}});assert.equal(result.statusCode,200);assert.equal(result.json().attachment.id,image);
 t.mock.method(store,'readBriefingImage',async(d,p,i)=>{assert.equal(d,id);assert.equal(i,image);assert.equal(p,principal);return {data:png,mime:'image/png'};});
 const read=await app.inject(`/designs/${id}/agent/attachments/${image}`);assert.equal(read.statusCode,200);assert.equal(read.headers['cache-control'],'private, no-store');assert.deepEqual(read.rawPayload,png);
 const conflicting=await app.inject({method:'POST',url:`/designs/${id}/agent/messages`,payload:{message_id:randomUUID(),message:'Aprovar',attachment_ids:[image],proposal_action:{action:'approve',proposal_id:randomUUID(),revision:1}}});assert.equal(conflicting.statusCode,400);
});
