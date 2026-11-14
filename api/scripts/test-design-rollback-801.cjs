// Isolated PostgreSQL only. Exercise the patched historical briefing store
// against migration 007 without invoking an external model or production.
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path'),{execFileSync}=require('node:child_process'),{randomUUID}=require('node:crypto');
const ts=require('typescript');
const uri=process.env.DATABASE_URL,configured=Boolean(uri);
if(configured)assert.match(new URL(uri).pathname.slice(1),/^outdeck_(design|reliability)_test_[a-z0-9_]+$/,'Refusing non-test database');
const repo=path.resolve(__dirname,'../..'),api=path.resolve(__dirname,'..'),revision='80106e4f9475639734233ff38a9a59571f8bc42e';
test('patched production-era briefing store isolates sibling jobs on schema 007',{skip:configured?false:'Set isolated test DATABASE_URL'},async t=>{
 const folder=await fs.mkdtemp(path.join(os.tmpdir(),'outdeck-rollback-801-'));
 t.after(async()=>{const target=path.resolve(folder);assert.equal(path.dirname(target),path.resolve(os.tmpdir()));assert.match(path.basename(target),/^outdeck-rollback-801-/);await fs.rm(target,{recursive:true,force:true,maxRetries:3,retryDelay:100});});
 const src=path.join(folder,'api/src/services');await fs.mkdir(src,{recursive:true});
 const original=execFileSync('git',['-c',`safe.directory=${repo.replace(/\\/g,'/')}`,'show',`${revision}:api/src/services/design-briefing-store.ts`],{cwd:repo,encoding:'utf8'});
 await fs.writeFile(path.join(src,'design-briefing-store.ts'),original);
 const oldAgent=execFileSync('git',['-c',`safe.directory=${repo.replace(/\\/g,'/')}`,'show',`${revision}:api/src/services/design-agent-store.ts`],{cwd:repo,encoding:'utf8'});
 await fs.writeFile(path.join(src,'design-agent-store.ts'),oldAgent);
 const patch=path.join(repo,'ops/design-studio/rollback-801-multi-image.patch');
 execFileSync('git',['apply','--check',patch],{cwd:folder});execFileSync('git',['apply',patch],{cwd:folder});
 await fs.cp(path.join(api,'dist'),path.join(folder,'dist'),{recursive:true});
 for(const name of ['design-briefing-store','design-agent-store']){
  const changed=await fs.readFile(path.join(src,name+'.ts'),'utf8');
  const compiled=ts.transpileModule(changed,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText;
  await fs.writeFile(path.join(folder,'dist/services',name+'.js'),compiled);
 }
 await fs.symlink(path.join(api,'node_modules'),path.join(folder,'node_modules'),process.platform==='win32'?'junction':'dir');
 const db=require(path.join(folder,'dist/db/index.js')),images=require(path.join(folder,'dist/services/design-briefing-store.js')),agent=require(path.join(folder,'dist/services/design-agent-store.js'));
 const keys=['WORKERS_AI_ACCOUNT_ID','WORKERS_AI_API_TOKEN','WORKERS_AI_GENERATION_ACCOUNT_ID','WORKERS_AI_GENERATION_API_TOKEN','WORKERS_AI_VISION_ACCOUNT_ID','WORKERS_AI_VISION_API_TOKEN','REFERENCES_AI_ENABLED','WORKERS_AI_VISION_LICENSE_ACCEPTED','REFERENCES_AI_DAILY_CALL_LIMIT'];
 const old=Object.fromEntries(keys.map(k=>[k,process.env[k]]));
 Object.assign(process.env,{WORKERS_AI_ACCOUNT_ID:'a'.repeat(32),WORKERS_AI_API_TOKEN:'chat',WORKERS_AI_GENERATION_ACCOUNT_ID:'b'.repeat(32),WORKERS_AI_GENERATION_API_TOKEN:'generation',WORKERS_AI_VISION_ACCOUNT_ID:'c'.repeat(32),WORKERS_AI_VISION_API_TOKEN:'vision',REFERENCES_AI_ENABLED:'1',WORKERS_AI_VISION_LICENSE_ACCEPTED:'1',REFERENCES_AI_DAILY_CALL_LIMIT:'1000'});
 const [owner,design,task,message1,message2,image1,image2,image3,image4]=Array.from({length:9},()=>randomUUID());
 t.after(async()=>{try{await db.query('DELETE FROM design_documents WHERE id=$1',[design]);await db.query('DELETE FROM users WHERE id=$1',[owner]);}finally{await db.closePool();for(const[k,v]of Object.entries(old))if(v===undefined)delete process.env[k];else process.env[k]=v;}});
 await db.query("INSERT INTO users(id,email,password_hash,name,role) VALUES($1,$2,'offline','Rollback test','member')",[owner,owner+'@test.invalid']);
 await db.query("INSERT INTO design_documents(id,owner_id,document,version) VALUES($1,$2,$3,0)",[design,owner,JSON.stringify({schema:'outdeck.design/1',version:0})]);
 await db.query("INSERT INTO design_agent_tasks(id,design_id,actor_id,status) VALUES($1,$2,$3,'completed')",[task,design,owner]);
 for(const id of [message1,message2])await db.query("INSERT INTO design_agent_messages(id,task_id,design_id,actor_id,request_hash,message,status) VALUES($1,$2,$3,$4,'offline','test','completed')",[id,task,design,owner]);
 for(const id of [image1,image2,image3,image4])await db.query("INSERT INTO design_briefing_images(id,design_id,actor_id,name,mime,sha256,data) VALUES($1,$2,$3,'test.png','image/png',$4,$5)",[id,design,owner,id,Buffer.from([137,80,78,71,13,10,26,10])]);
 await db.query("INSERT INTO design_briefing_jobs(message_id,image_id,status,error_code) VALUES($1,$2,'failed','PREVIOUS_ERROR')",[message1,image1]);
 await db.query("INSERT INTO design_briefing_jobs(message_id,image_id,status,usage) VALUES($1,$2,'completed',$3)",[message2,image3,JSON.stringify({neurons:42})]);
 const principal={kind:'user',role:'member',id:owner};let calls=0;
 const analysis={summary:'Editorial',palette:['#123456'],typography:'Title',layout:'Columns',imagery:'Shapes',adaptation:'Adapt',uncertainties:[]};
 await images.analyzeBriefingImage(design,principal,image2,message1,undefined,async()=>{calls++;return {analysis,usage:{neurons:10}};});
 const first=await db.query('SELECT image_id,status,error_code FROM design_briefing_jobs WHERE message_id=$1 ORDER BY image_id',[message1]);
 assert.equal(first.rows.find(row=>row.image_id===image1).status,'failed');assert.equal(first.rows.find(row=>row.image_id===image1).error_code,'PREVIOUS_ERROR');assert.equal(first.rows.find(row=>row.image_id===image2).status,'completed');
 await assert.rejects(images.analyzeBriefingImage(design,principal,image4,message2,undefined,async()=>{calls++;throw new Error('offline failure');}));
 const second=await db.query('SELECT image_id,status,usage FROM design_briefing_jobs WHERE message_id=$1 ORDER BY image_id',[message2]);
 assert.equal(second.rows.find(row=>row.image_id===image3).status,'completed');assert.deepEqual(second.rows.find(row=>row.image_id===image3).usage,{neurons:42});assert.equal(second.rows.find(row=>row.image_id===image4).status,'unknown');assert.equal(calls,2);
 for(const context of [{pending_visual_references:[image2]},{creative_draft:{title:'preview'}},{generation_plan:{scene:{}}},{generation_plan:{formats:[]}},{proposal:{status:'proposed',slides:[{layout:'free'}]}}]){
  await db.query('UPDATE design_agent_tasks SET context=$2 WHERE id=$1',[task,JSON.stringify(context)]);
  const id=randomUUID();await assert.rejects(agent.beginDesignAgentTurn(design,principal,{message_id:id,message:'Continue'}),e=>e.code==='DESIGN_ROLLBACK_PENDING');
  const saved=await db.query('SELECT context,status FROM design_agent_tasks WHERE id=$1',[task]);assert.deepEqual(saved.rows[0].context,context);assert.equal(saved.rows[0].status,'completed');
  assert.equal((await db.query('SELECT count(*)::int AS count FROM design_agent_messages WHERE id=$1',[id])).rows[0].count,0);
 }
 await db.query("UPDATE design_agent_tasks SET context='{}' WHERE id=$1",[task]);
 const ordinaryId=randomUUID(),ordinary=await agent.beginDesignAgentTurn(design,principal,{message_id:ordinaryId,message:'Hello'});
 assert.equal(ordinary.task.id,task);await agent.finishDesignAgentTurn(ordinaryId,ordinary.task,{status:'completed',reply:'Hello',receipts:[]});
});
