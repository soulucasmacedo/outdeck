// Isolated PostgreSQL only. Vision observations are injected; no model requests.
const {test,after}=require('node:test'),assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
const db=require('../dist/db/index.js'),images=require('../dist/services/design-briefing-store.js'),agent=require('../dist/services/design-agent-store.js');
const {createDesign}=require('../dist/services/design-documents.js');
const {beginReferenceJob,importReference}=require('../dist/services/reference-store.js');
const {readFileSync}=require('node:fs');
const configured=Boolean(process.env.DATABASE_URL);
if(configured)assert.match(new URL(process.env.DATABASE_URL).pathname.slice(1),/^outdeck_(design|reliability)_test_[a-z0-9_]+$/,'Refusing non-test database');
after(()=>db.closePool());
test('private briefing images persist, deduplicate, authorize, cache and share the daily inference budget',{skip:configured?false:'Set isolated test DATABASE_URL'},async(t)=>{
 const previous={};for(const [k,v]of Object.entries({WORKERS_AI_VISION_ACCOUNT_ID:'c'.repeat(32),WORKERS_AI_VISION_API_TOKEN:'offline-vision',REFERENCES_AI_ENABLED:'1',WORKERS_AI_VISION_LICENSE_ACCEPTED:'1',REFERENCES_AI_DAILY_CALL_LIMIT:'100'})){previous[k]=process.env[k];process.env[k]=v;}
 const owner={kind:'user',role:'member',id:randomUUID(),email:randomUUID()+'@test.invalid',name:'Owner'},stranger={...owner,id:randomUUID(),email:randomUUID()+'@test.invalid'};
 t.after(async()=>{await db.query('DELETE FROM design_documents WHERE owner_id=$1',[owner.id]);await db.query('DELETE FROM design_reference_jobs WHERE actor_id=$1',[owner.id]);await db.query('DELETE FROM design_references WHERE created_by=$1',[owner.id]);await db.query('DELETE FROM users WHERE id=ANY($1::uuid[])',[[owner.id,stranger.id]]);for(const[k,v]of Object.entries(previous)){if(v===undefined)delete process.env[k];else process.env[k]=v;}});
 for(const p of[owner,stranger])await db.query("INSERT INTO users(id,email,password_hash,name,role) VALUES($1,$2,'offline',$3,$4)",[p.id,p.email,p.name,p.role]);
 const design=(await createDesign(owner,'Visual briefing test')).document,other=(await createDesign(owner,'Other design')).document;
 const png=Buffer.from([137,80,78,71,13,10,26,10]),data='data:image/png;base64,'+png.toString('base64');
 const image=await images.uploadBriefingImage(design.id,owner,'reference.png',data);
 assert.equal((await images.uploadBriefingImage(design.id,owner,'same.png',data)).id,image.id);
 await assert.rejects(images.readBriefingImage(design.id,stranger,image.id),e=>e.code==='DESIGN_FORBIDDEN');
 await assert.rejects(images.readBriefingImage(other.id,owner,image.id),e=>e.code==='DESIGN_REFERENCE_MISSING');
 await assert.rejects(agent.beginDesignAgentTurn(other.id,owner,{message_id:randomUUID(),message:'Use image',attachment_ids:[image.id]}),e=>e.code==='DESIGN_REFERENCE_MISSING');
 const message={message_id:randomUUID(),message:'Crie usando esta referência',attachment_ids:[image.id]},turn=await agent.beginDesignAgentTurn(design.id,owner,message);
 let calls=0;const analysis={summary:'Editorial',palette:['#123456'],typography:'Títulos amplos',layout:'Assimétrico',imagery:'Recortes',adaptation:'Adaptar o ritmo',uncertainties:[]};
 const describe=async()=>{calls++;return {analysis,usage:{neurons:10}};};
 assert.equal((await images.analyzeBriefingImage(design.id,owner,image.id,message.message_id,undefined,describe)).summary,'Editorial');
 assert.equal((await images.analyzeBriefingImage(design.id,owner,image.id,message.message_id,undefined,describe)).summary,'Editorial');assert.equal(calls,1);
 await agent.finishDesignAgentTurn(message.message_id,turn.task,{status:'completed',reply:'Read',receipts:[]});
 const listed=await agent.listDesignAgentTasks(design.id,owner);assert.deepEqual(listed.messages[0].attachment_ids,[image.id]);assert.equal(listed.attachments[0].data,undefined);assert.equal(listed.attachments[0].id,image.id);
 const follow={message_id:randomUUID(),message:'Use novamente',attachment_ids:[image.id]},second=await agent.beginDesignAgentTurn(design.id,owner,follow);
 await images.analyzeBriefingImage(design.id,owner,image.id,follow.message_id,undefined,describe);assert.equal(calls,1);
 await agent.finishDesignAgentTurn(follow.message_id,second.task,{status:'completed',reply:'Cached',receipts:[]});
 const raw=JSON.parse(readFileSync(require('node:path').resolve(__dirname,'../../docs/references/reference.example.json'),'utf8'));raw.title='Shared budget '+owner.id;
 const ref=await importReference(owner.id,raw,null);process.env.REFERENCES_AI_DAILY_CALL_LIMIT='1';
 await assert.rejects(beginReferenceJob(ref.reference.id,1,owner.id,randomUUID(),'vision'),e=>e.code==='REFERENCE_DAILY_LIMIT');
 // A consumed budget blocks a new image but never blocks reuse of a successful analysis.
 const next=await images.uploadBriefingImage(design.id,owner,'other.png','data:image/png;base64,'+Buffer.concat([png,Buffer.from([1])]).toString('base64'));
 const last={message_id:randomUUID(),message:'Another image',attachment_ids:[next.id]},third=await agent.beginDesignAgentTurn(design.id,owner,last);
 await assert.rejects(images.analyzeBriefingImage(design.id,owner,next.id,last.message_id,undefined,describe),e=>e.code==='REFERENCE_DAILY_LIMIT');assert.equal(calls,1);
 process.env.REFERENCES_AI_DAILY_CALL_LIMIT='100';
 await assert.rejects(images.analyzeBriefingImage(design.id,owner,next.id,last.message_id,undefined,async()=>{calls++;throw new(require('../dist/services/design-core.js').DesignError)(504,'REFERENCE_AI_UNKNOWN','Uncertain');}),e=>e.code==='REFERENCE_AI_UNKNOWN');
 await assert.rejects(images.analyzeBriefingImage(design.id,owner,next.id,last.message_id,undefined,describe),e=>e.code==='REFERENCE_AI_UNKNOWN');assert.equal(calls,2);
 assert.equal((await db.query('SELECT status FROM design_briefing_jobs WHERE message_id=$1',[last.message_id])).rows[0].status,'unknown');
 await agent.finishDesignAgentTurn(last.message_id,third.task,{status:'failed',reply:'Unknown',receipts:[],error_code:'REFERENCE_AI_UNKNOWN'});
});

test('each image in one message has its own durable analysis job',{skip:configured?false:'Set isolated test DATABASE_URL'},async t=>{
 const keys=['WORKERS_AI_VISION_ACCOUNT_ID','WORKERS_AI_VISION_API_TOKEN','REFERENCES_AI_ENABLED','WORKERS_AI_VISION_LICENSE_ACCEPTED','REFERENCES_AI_DAILY_CALL_LIMIT'];
 const old=Object.fromEntries(keys.map(k=>[k,process.env[k]]));
 Object.assign(process.env,{WORKERS_AI_VISION_ACCOUNT_ID:'c'.repeat(32),WORKERS_AI_VISION_API_TOKEN:'offline',REFERENCES_AI_ENABLED:'1',WORKERS_AI_VISION_LICENSE_ACCEPTED:'1',REFERENCES_AI_DAILY_CALL_LIMIT:'0'});
 const owner={kind:'user',role:'member',id:randomUUID(),email:randomUUID()+'@test.invalid',name:'Owner'};
 t.after(async()=>{await db.query('DELETE FROM design_documents WHERE owner_id=$1',[owner.id]);await db.query('DELETE FROM users WHERE id=$1',[owner.id]);for(const[k,v]of Object.entries(old))if(v===undefined)delete process.env[k];else process.env[k]=v;});
 await db.query("INSERT INTO users(id,email,password_hash,name,role) VALUES($1,$2,'offline',$3,$4)",[owner.id,owner.email,owner.name,owner.role]);
 const design=(await createDesign(owner,'Multiple references')).document;
 const png=Buffer.from([137,80,78,71,13,10,26,10]);
 const a=await images.uploadBriefingImage(design.id,owner,'a.png','data:image/png;base64,'+Buffer.concat([png,Buffer.from([1])]).toString('base64'));
 const b=await images.uploadBriefingImage(design.id,owner,'b.png','data:image/png;base64,'+Buffer.concat([png,Buffer.from([2])]).toString('base64'));
 const message={message_id:randomUUID(),message:'Use ambas',attachment_ids:[a.id,b.id]},turn=await agent.beginDesignAgentTurn(design.id,owner,message);
 let calls=0;const describe=async()=>{calls++;return {analysis:{summary:'Editorial',palette:['#123456'],typography:'Tipografia',layout:'Assimétrico',imagery:'Recortes',adaptation:'Adaptar',uncertainties:[]}};};
 await images.analyzeBriefingImage(design.id,owner,a.id,message.message_id,undefined,describe);
 await images.analyzeBriefingImage(design.id,owner,b.id,message.message_id,undefined,describe);
 await images.analyzeBriefingImage(design.id,owner,a.id,message.message_id,undefined,describe);
 assert.equal(calls,2);
 const jobs=await db.query('SELECT image_id,status FROM design_briefing_jobs WHERE message_id=$1 ORDER BY image_id',[message.message_id]);
 assert.deepEqual(jobs.rows.map(row=>row.image_id).sort(),[a.id,b.id].sort());assert.ok(jobs.rows.every(row=>row.status==='completed'));
 assert.equal(await agent.renewDesignAgentTurn(message.message_id),true);
 await agent.finishDesignAgentTurn(message.message_id,turn.task,{status:'completed',reply:'Read both',receipts:[]});
 assert.equal(await agent.renewDesignAgentTurn(message.message_id),false);
});
