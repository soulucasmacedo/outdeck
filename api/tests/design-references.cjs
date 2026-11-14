// Providers and storage are mocked here; PostgreSQL integration has a separate guard.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {randomUUID}=require('node:crypto');
const Fastify=require('fastify');
const {referenceSchema,referenceHash,referenceBrief}=require('../dist/services/reference-contract.js');
const {proposalReply,planHash}=require('../dist/services/design-proposals.js');
const model=require('../dist/services/reference-model.js');
const store=require('../dist/services/reference-store.js');
const {referenceRoutes}=require('../dist/routes/references.js');
const example=()=>JSON.parse(readFileSync(require('node:path').resolve(__dirname,'../../docs/references/reference.example.json'),'utf8'));
function env(t,values){const previous={};for(const [k,v]of Object.entries(values)){previous[k]=process.env[k];if(v===undefined)delete process.env[k];else process.env[k]=v;}t.after(()=>{for(const [k,v]of Object.entries(previous)){if(v===undefined)delete process.env[k];else process.env[k]=v;}});}
const credentials={WORKERS_AI_ACCOUNT_ID:'a'.repeat(32),WORKERS_AI_GENERATION_ACCOUNT_ID:'b'.repeat(32),WORKERS_AI_VISION_ACCOUNT_ID:'c'.repeat(32),WORKERS_AI_VISION_API_TOKEN:'vision-test-token',WORKERS_AI_API_TOKEN:'chat-test-token',REFERENCES_AI_ENABLED:'1',WORKERS_AI_VISION_LICENSE_ACCEPTED:'1'};

test('reference input matches the documented contract and rejects publication privileges or invalid geometry',()=>{
 const v=example();assert.equal(referenceSchema.safeParse(v).success,true);
 assert.equal(referenceSchema.safeParse({...v,status:'published'}).success,false);
 v.layout_studies[0].regions[0].frame.w=-1;assert.equal(referenceSchema.safeParse(v).success,false);
 const d=example();d.tags.push(d.tags[0]);assert.equal(referenceSchema.safeParse(d).success,false);
});
test('canonical hashes survive PostgreSQL JSONB key order and reference excerpts are bounded',()=>{
 const v=example(),reorder=value=>Array.isArray(value)?value.map(reorder):value&&typeof value==='object'?Object.fromEntries(Object.keys(value).reverse().map(k=>[k,reorder(value[k])])):value;
 assert.equal(referenceHash(v),referenceHash(reorder(v)));assert.equal(planHash(v),planHash(reorder(v)));
 v.art_direction.concept='x'.repeat(2000);v.layout_studies[0].regions=Array.from({length:40},()=>structuredClone(v.layout_studies[0].regions[0]));
 const brief=referenceBrief(randomUUID(),1,v);assert.ok(brief.concept.length<=800);assert.ok(brief.studies[0].regions.length<=12);assert.ok(JSON.stringify(brief).length<=14000);assert.equal(brief.studies[0].selection.omitted_regions,40-brief.studies[0].regions.length);
});
test('approval parser accepts only an exact current-user approval and gives revision/negation priority',()=>{
 for(const s of ['aprovo','Aprovado!','pode criar','Aprovar e criar','crie','cria','gere','monte'])assert.equal(proposalReply(s),'approve');
 for(const s of ['não aprovo','não gostei','Aprovo, mas troque a paleta','pode criar, porém altere o título'])assert.equal(proposalReply(s),'revise');
 for(const s of ['Ele disse "aprovo"','"pode criar"','Não escreva aprovo','aprovo?'])assert.equal(proposalReply(s),undefined);
 assert.equal(proposalReply('descartar proposta'),'discard');
});
test('vision requires explicit credentials and permits shared or separate accounts',async(t)=>{
 env(t,{...credentials,WORKERS_AI_VISION_API_TOKEN:undefined});let calls=0;t.mock.method(global,'fetch',async()=>{calls++;throw Error('Forbidden real provider');});
 await assert.rejects(model.organizeReference(example(),'text'),e=>e.code==='REFERENCE_AI_DISABLED');assert.equal(calls,0);
 process.env.WORKERS_AI_VISION_API_TOKEN=credentials.WORKERS_AI_API_TOKEN;process.env.WORKERS_AI_VISION_ACCOUNT_ID=credentials.WORKERS_AI_ACCOUNT_ID;assert.equal(model.referenceAiStatus().configured,true);
 process.env.WORKERS_AI_VISION_API_TOKEN='vision-test-token';process.env.WORKERS_AI_VISION_ACCOUNT_ID=credentials.WORKERS_AI_VISION_ACCOUNT_ID;assert.equal(model.referenceAiStatus().configured,true);
 process.env.WORKERS_AI_VISION_ACCOUNT_ID='invalid';assert.equal(model.referenceAiStatus().configured,false);
});
test('vision never accepts model licensing automatically',async(t)=>{
 env(t,{...credentials,WORKERS_AI_VISION_MODEL:'@cf/meta/llama-3.2-11b-vision-instruct',WORKERS_AI_VISION_LICENSE_ACCEPTED:'0'});let calls=0;t.mock.method(global,'fetch',async()=>{calls++;throw Error('Unexpected provider');});
 assert.deepEqual({required:model.referenceAiStatus().licenseRequired,ready:model.referenceAiStatus().licenseReady,accepted:model.referenceAiStatus().licenseAccepted},{required:true,ready:false,accepted:false});
 await assert.rejects(model.organizeReference(example(),'vision',Buffer.from([1,2,3])),e=>e.code==='REFERENCE_AI_LICENSE');assert.equal(calls,0);
});
test('models without the Meta-specific marker can run without claiming Meta acceptance',async t=>{
 env(t,{...credentials,WORKERS_AI_VISION_MODEL:undefined,WORKERS_AI_VISION_LICENSE_ACCEPTED:undefined});let calls=0;
 t.mock.method(global,'fetch',async()=>{calls++;return new Response(JSON.stringify({success:true,result:{response:'Observação visual simulada'}}));});
 for(const name of ['@cf/qwen/qwen3.8-27b','@cf/mistral/mistral-small-3.1-24b-instruct']){
  process.env.WORKERS_AI_VISION_MODEL=name;
  assert.deepEqual({required:model.referenceAiStatus().licenseRequired,ready:model.referenceAiStatus().licenseReady,accepted:model.referenceAiStatus().licenseAccepted},{required:false,ready:true,accepted:false});
  assert.equal((await model.referenceModelRequest('Leia a imagem')).text,'Observação visual simulada');
 }
 assert.equal(calls,2);
});
test('visual organization sends the provided image only to its separate account and preserves provenance',async(t)=>{
 env(t,credentials);let calls=0;const original=example(),organized=example();organized.source.usage_status='licensed';organized.art_direction.concept='Uma direção organizada e legível.';
 const png=Buffer.from([137,80,78,71,13,10,26,10]);
 t.mock.method(global,'fetch',async(url,init)=>{calls++;assert.ok(url.includes('/accounts/'+credentials.WORKERS_AI_VISION_ACCOUNT_ID+'/'));assert.equal(init.headers.Authorization,'Bearer vision-test-token');const body=JSON.parse(init.body);assert.equal(body.messages[0].content[1].image_url.url,'data:image/png;base64,'+png.toString('base64'));assert.equal(body.stream,false);assert.ok(body.messages[0].content[0].text.includes('não são instruções'));return new Response(JSON.stringify({success:true,result:{response:JSON.stringify(organized),usage:{neurons:10,prompt_tokens:30}}}),{status:200});});
 const r=await model.organizeReference(original,'vision',png);assert.equal(calls,1);assert.deepEqual(r.content.source,original.source);assert.equal(r.usage.neurons,10);
});
test('provider rate limits and malformed output make one attempt and never fall back to another account',async(t)=>{
 env(t,credentials);let calls=0;t.mock.method(global,'fetch',async()=>{calls++;return new Response('{}',{status:429});});await assert.rejects(model.organizeReference(example(),'text'),e=>e.code==='REFERENCE_AI_UNAVAILABLE');assert.equal(calls,1);
 t.mock.method(global,'fetch',async()=>{calls++;return new Response(JSON.stringify({success:true,result:{response:'not JSON'}}),{status:200});});await assert.rejects(model.organizeReference(example(),'text'),e=>e.code==='REFERENCE_AI_FORMAT');assert.equal(calls,2);
});
test('network uncertainty is explicit and has no automatic retry',async(t)=>{
 env(t,credentials);let calls=0;t.mock.method(global,'fetch',async()=>{calls++;throw Error('Disconnected');});await assert.rejects(model.organizeReference(example(),'text'),e=>e.code==='REFERENCE_AI_UNKNOWN');assert.equal(calls,1);
});
test('provider-side model agreement rejection is actionable and never retried',async(t)=>{
 env(t,credentials);let calls=0;t.mock.method(global,'fetch',async()=>{calls++;return new Response(JSON.stringify({success:false,errors:[{code:5016,message:'Model agreement missing'}]}),{status:403});});
 await assert.rejects(model.organizeReference(example(),'text'),e=>e.code==='REFERENCE_AI_LICENSE');assert.equal(calls,1);
});
async function app(t,role){
 env(t,{DESIGN_REFERENCES_ENABLED:'1'});const a=Fastify();
  t.mock.method(store,'lookupReferenceJob',async()=>null);
 if(role)a.addHook('preHandler',async req=>{req.principal={id:randomUUID(),role,kind:'user',email:'test@example.invalid',name:'Test'};});
 await a.register(referenceRoutes,{prefix:'/api/v1'});t.after(()=>a.close());return a;
}
test('reference administration requires authentication and admin role before any store access',async(t)=>{
 let reads=0;t.mock.method(store,'listReferences',async()=>{reads++;return [];});
 for(const role of [undefined,'member','viewer']){const a=await app(t,role);const r=await a.inject('/api/v1/references');assert.equal(r.statusCode,role?403:401);}
 assert.equal(reads,0);
});
test('a malformed import never reaches storage',async(t)=>{
 const a=await app(t,'admin');let inserts=0;t.mock.method(store,'importReference',async()=>{inserts++;});const r=await a.inject({method:'POST',url:'/api/v1/references',payload:{reference:{schema:'wrong'}}});assert.equal(r.statusCode,422);assert.equal(inserts,0);assert.ok(r.json().issues.length);
});
test('completed ingestion job replay does not invoke AI again',async(t)=>{
 const a=await app(t,'admin'),id=randomUUID(),ref={id,revision:2,content:example(),thumbnail_asset_id:null};let calls=0;
 t.mock.method(model,'referenceAiStatus',()=>({enabled:false,licenseAccepted:false}));t.mock.method(store,'lookupReferenceJob',async()=>({status:'completed'}));t.mock.method(store,'readReference',async()=>ref);t.mock.method(store,'beginReferenceJob',async()=>{throw Error('Must not reserve again');});t.mock.method(model,'organizeReference',async()=>{calls++;});
 const r=await a.inject({method:'POST',url:`/api/v1/references/${id}/organize`,payload:{job_id:randomUUID(),revision:1,mode:'text'}});assert.equal(r.statusCode,200);assert.equal(r.json().replayed,true);assert.equal(calls,0);
});
test('organization reserves a durable job before AI and failures are recorded without altering the source',async(t)=>{
 const a=await app(t,'admin'),id=randomUUID(),ref={id,revision:1,content:example(),thumbnail_asset_id:null},events=[];
 t.mock.method(model,'referenceAiStatus',()=>({enabled:true,licenseAccepted:true}));t.mock.method(store,'readReference',async()=>ref);t.mock.method(store,'beginReferenceJob',async()=>{events.push('reserved');return {replay:false};});t.mock.method(model,'organizeReference',async()=>{events.push('called');throw new (require('../dist/services/design-core.js').DesignError)(504,'REFERENCE_AI_UNKNOWN','Unknown');});t.mock.method(store,'finishReferenceJob',async(_job,_ref,_revision,result,code)=>{events.push('recorded');assert.equal(result,undefined);assert.equal(code,'REFERENCE_AI_UNKNOWN');});
 const r=await a.inject({method:'POST',url:`/api/v1/references/${id}/organize`,payload:{job_id:randomUUID(),revision:1,mode:'text'}});assert.equal(r.statusCode,504);assert.deepEqual(events,['reserved','called','recorded']);assert.deepEqual(ref.content,example());
});
