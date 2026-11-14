const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path');
const {designAgentModel}=require('../dist/services/design-agent-model.js');
const {referenceModelRequest}=require('../dist/services/reference-model.js');
test('acceptance budget atomically caps concurrent provider attempts and survives failures',async t=>{
 const keys=['OUTDECK_STORAGE_ROOT','DESIGN_STUDIO_ACCEPTANCE','DESIGN_AI_ACCEPTANCE_MAX_CALLS','DESIGN_AI_ACCEPTANCE_LEDGER','WORKERS_AI_ACCOUNT_ID','WORKERS_AI_API_TOKEN'],old=Object.fromEntries(keys.map(k=>[k,process.env[k]])),original=global.fetch,root=await fs.mkdtemp(path.join(os.tmpdir(),'outdeck-budget-'));
 t.after(async()=>{global.fetch=original;for(const k of keys)if(old[k]===undefined)delete process.env[k];else process.env[k]=old[k];await fs.rm(root,{recursive:true,force:true});});
 Object.assign(process.env,{OUTDECK_STORAGE_ROOT:root,DESIGN_STUDIO_ACCEPTANCE:'1',DESIGN_AI_ACCEPTANCE_MAX_CALLS:'2',DESIGN_AI_ACCEPTANCE_LEDGER:path.join(root,'private','round'),WORKERS_AI_ACCOUNT_ID:'offline',WORKERS_AI_API_TOKEN:'private-offline-token'});
 let calls=0;global.fetch=async()=>{calls++;return new Response(JSON.stringify({error:{message:'quota'}}),{status:429});};
 const results=await Promise.allSettled(Array.from({length:6},()=>designAgentModel([],'chat')));assert.equal(calls,2);assert.equal(results.filter(r=>r.reason?.code==='DESIGN_AI_BUDGET_EXHAUSTED').length,4);
 await assert.rejects(designAgentModel([],'chat'),e=>e.code==='DESIGN_AI_BUDGET_EXHAUSTED');assert.equal(calls,2);
 const files=await fs.readdir(process.env.DESIGN_AI_ACCEPTANCE_LEDGER);assert.equal(files.length,2);for(const file of files)assert.ok(!(await fs.readFile(path.join(process.env.DESIGN_AI_ACCEPTANCE_LEDGER,file),'utf8')).includes('private-offline-token'));
 process.env.DESIGN_AI_ACCEPTANCE_LEDGER=path.join(root,'outside');await assert.rejects(designAgentModel([],'chat'),e=>e.code==='DESIGN_AI_BUDGET_CONFIG');assert.equal(calls,2);
 process.env.DESIGN_AI_ACCEPTANCE_LEDGER=path.join(root,'private','ten');process.env.DESIGN_AI_ACCEPTANCE_MAX_CALLS='10';const ten=await Promise.allSettled(Array.from({length:12},()=>designAgentModel([],'chat')));assert.equal(calls,12);assert.equal(ten.filter(r=>r.reason?.code==='DESIGN_AI_BUDGET_EXHAUSTED').length,2);process.env.DESIGN_AI_ACCEPTANCE_MAX_CALLS='11';await assert.rejects(designAgentModel([],'chat'),e=>e.code==='DESIGN_AI_QUOTA');assert.equal(calls,13);process.env.DESIGN_AI_ACCEPTANCE_MAX_CALLS='101';await assert.rejects(designAgentModel([],'chat'),e=>e.code==='DESIGN_AI_BUDGET_CONFIG');assert.equal(calls,13);
});

test('chat and vision share the same durable acceptance budget',async t=>{
 const keys=['OUTDECK_STORAGE_ROOT','DESIGN_STUDIO_ACCEPTANCE','DESIGN_AI_ACCEPTANCE_MAX_CALLS','DESIGN_AI_ACCEPTANCE_LEDGER','WORKERS_AI_ACCOUNT_ID','WORKERS_AI_API_TOKEN','WORKERS_AI_GENERATION_ACCOUNT_ID','WORKERS_AI_GENERATION_API_TOKEN','WORKERS_AI_VISION_ACCOUNT_ID','WORKERS_AI_VISION_API_TOKEN','REFERENCES_AI_ENABLED','WORKERS_AI_VISION_LICENSE_ACCEPTED'],old=Object.fromEntries(keys.map(k=>[k,process.env[k]])),original=global.fetch,root=await fs.mkdtemp(path.join(os.tmpdir(),'outdeck-shared-budget-'));
 t.after(async()=>{global.fetch=original;for(const k of keys)if(old[k]===undefined)delete process.env[k];else process.env[k]=old[k];const target=path.resolve(root);assert.equal(path.dirname(target),path.resolve(os.tmpdir()));assert.match(path.basename(target),/^outdeck-shared-budget-/);await fs.rm(target,{recursive:true,force:true});});
 Object.assign(process.env,{OUTDECK_STORAGE_ROOT:root,DESIGN_STUDIO_ACCEPTANCE:'1',DESIGN_AI_ACCEPTANCE_MAX_CALLS:'2',DESIGN_AI_ACCEPTANCE_LEDGER:path.join(root,'private','budget'),WORKERS_AI_ACCOUNT_ID:'a'.repeat(32),WORKERS_AI_API_TOKEN:'chat-token',WORKERS_AI_GENERATION_ACCOUNT_ID:'b'.repeat(32),WORKERS_AI_GENERATION_API_TOKEN:'generation-token',WORKERS_AI_VISION_ACCOUNT_ID:'c'.repeat(32),WORKERS_AI_VISION_API_TOKEN:'vision-token',REFERENCES_AI_ENABLED:'1',WORKERS_AI_VISION_LICENSE_ACCEPTED:'1'});
 let calls=0;global.fetch=async url=>{calls++;return new Response(JSON.stringify(String(url).includes('/ai/run/')?{success:true,result:{response:'{}'}}:{choices:[{message:{content:'Olá'},finish_reason:'stop'}]}));};
 await designAgentModel([],'chat');await referenceModelRequest('descreva');
 await assert.rejects(designAgentModel([],'chat'),e=>e.code==='DESIGN_AI_BUDGET_EXHAUSTED');assert.equal(calls,2);
 const entries=await Promise.all((await fs.readdir(process.env.DESIGN_AI_ACCEPTANCE_LEDGER)).map(file=>fs.readFile(path.join(process.env.DESIGN_AI_ACCEPTANCE_LEDGER,file),'utf8')));
 assert.deepEqual(entries.map(entry=>JSON.parse(entry).kind).sort(),['chat','vision']);
});
