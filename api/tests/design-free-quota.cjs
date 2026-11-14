const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path');
const {assertWorkersDailyQuota,recordWorkersDailyQuota}=require('../dist/services/design-free-quota.js');
const {designAgentModel}=require('../dist/services/design-agent-model.js');
const {referenceModelRequest}=require('../dist/services/reference-model.js');
const quota={errors:[{code:3036,message:'Daily free allocation exceeded'}]};

async function isolated(t){
 const keys=['OUTDECK_STORAGE_ROOT','DESIGN_AI_FREE_QUOTA_PAUSE','DESIGN_STUDIO_ACCEPTANCE','DESIGN_AI_ACCEPTANCE_MAX_CALLS','DESIGN_AI_ACCEPTANCE_LEDGER','WORKERS_AI_ACCOUNT_ID','WORKERS_AI_API_TOKEN','WORKERS_AI_GENERATION_ACCOUNT_ID','WORKERS_AI_GENERATION_API_TOKEN','WORKERS_AI_VISION_ACCOUNT_ID','WORKERS_AI_VISION_API_TOKEN','WORKERS_AI_VISION_LICENSE_ACCEPTED','REFERENCES_AI_ENABLED','DESIGN_AI_CHAT_URL','DESIGN_AI_CHAT_API_KEY','DESIGN_AI_CHAT_MODEL','DESIGN_AI_CHAT_FALLBACK_URL','DESIGN_AI_CHAT_FALLBACK_API_KEY','DESIGN_AI_CHAT_FALLBACK_MODEL'];
 const before=Object.fromEntries(keys.map(k=>[k,process.env[k]])),fetch=global.fetch;
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'outdeck-free-quota-'));
 for(const key of keys)delete process.env[key];
 Object.assign(process.env,{OUTDECK_STORAGE_ROOT:root,DESIGN_AI_FREE_QUOTA_PAUSE:'1'});
 global.fetch=async()=>{throw Error('A mocked provider response is required; no network is permitted');};
 t.after(async()=>{global.fetch=fetch;for(const key of keys)if(before[key]===undefined)delete process.env[key];else process.env[key]=before[key];const target=path.resolve(root);assert.equal(path.dirname(target),path.resolve(os.tmpdir()));assert.match(path.basename(target),/^outdeck-free-quota-/);await fs.rm(target,{recursive:true,force:true});});
 return root;
}

test('a daily pause survives module reload, expires at 00:00 UTC, and keeps unrelated accounts available',async t=>{
 const root=await isolated(t),now=Date.parse('2026-11-14T18:00:00Z'),reset=Date.parse('2026-11-15T00:00:00Z');
 const error=await recordWorkersDailyQuota('private-account',quota,now);assert.equal(error.code,'DESIGN_AI_QUOTA');assert.match(error.message,/14\/11.*21:00/);
 delete require.cache[require.resolve('../dist/services/design-free-quota.js')];
 const reloaded=require('../dist/services/design-free-quota.js');
 await assert.rejects(reloaded.assertWorkersDailyQuota('private-account',reset-1),e=>e.code==='DESIGN_AI_QUOTA');
 await reloaded.assertWorkersDailyQuota('other-account',now);await reloaded.assertWorkersDailyQuota('private-account',reset);
 const directory=path.join(root,'private','ai-free-quota'),files=await fs.readdir(directory);assert.equal(files.length,1);assert.ok(!files[0].includes('private-account'));assert.deepEqual(JSON.parse(await fs.readFile(path.join(directory,files[0]),'utf8')),{resetAt:reset});
});

test('a generic rate or capacity error never blocks the free account until tomorrow',async t=>{
 await isolated(t);
 for(const body of [{errors:[{code:3040,message:'Out of capacity'}]},{error:{message:'Rate limited'}},{error:{message:'Monthly quota exceeded'}}])assert.equal(await recordWorkersDailyQuota('account',body),undefined);
 await assertWorkersDailyQuota('account');
});

test('pause is opt-in and does not write state when disabled',async t=>{
 const root=await isolated(t);process.env.DESIGN_AI_FREE_QUOTA_PAUSE='0';
 assert.equal(await recordWorkersDailyQuota('account',quota),undefined);await assertWorkersDailyQuota('account');
 assert.deepEqual(await fs.readdir(root),[]);
});

test('chat daily quota pauses generation and vision sharing the account without reserving more attempts or using fallback',async t=>{
 const root=await isolated(t),account='a'.repeat(32);
 Object.assign(process.env,{WORKERS_AI_ACCOUNT_ID:account,WORKERS_AI_API_TOKEN:'private-chat-token',WORKERS_AI_GENERATION_ACCOUNT_ID:account,WORKERS_AI_GENERATION_API_TOKEN:'private-generation-token',WORKERS_AI_VISION_ACCOUNT_ID:account,WORKERS_AI_VISION_API_TOKEN:'private-vision-token',WORKERS_AI_VISION_LICENSE_ACCEPTED:'1',REFERENCES_AI_ENABLED:'1',DESIGN_STUDIO_ACCEPTANCE:'1',DESIGN_AI_ACCEPTANCE_MAX_CALLS:'4',DESIGN_AI_ACCEPTANCE_LEDGER:path.join(root,'private','budget'),DESIGN_AI_CHAT_FALLBACK_URL:'https://fallback.example.invalid/v1/chat/completions',DESIGN_AI_CHAT_FALLBACK_API_KEY:'private-fallback-token',DESIGN_AI_CHAT_FALLBACK_MODEL:'test'});
 let calls=0;global.fetch=async()=>{calls++;return new Response(JSON.stringify(quota),{status:429});};
 for(const request of [()=>designAgentModel([],'chat'),()=>designAgentModel([],'generation'),()=>referenceModelRequest('descreva'),()=>designAgentModel([],'chat')])await assert.rejects(request(),e=>e.code==='DESIGN_AI_QUOTA');
 assert.equal(calls,1);assert.equal((await fs.readdir(process.env.DESIGN_AI_ACCEPTANCE_LEDGER)).length,1);
});

test('a vision quota response also pauses chat, including a provider error with HTTP 200',async t=>{
 await isolated(t);const account='b'.repeat(32);
 Object.assign(process.env,{WORKERS_AI_ACCOUNT_ID:account,WORKERS_AI_API_TOKEN:'test',WORKERS_AI_VISION_ACCOUNT_ID:account,WORKERS_AI_VISION_API_TOKEN:'test',WORKERS_AI_VISION_LICENSE_ACCEPTED:'1',REFERENCES_AI_ENABLED:'1'});
 let calls=0;global.fetch=async()=>{calls++;return new Response(JSON.stringify({success:false,...quota}));};
 await assert.rejects(referenceModelRequest('descreva'),e=>e.code==='DESIGN_AI_QUOTA');
 await assert.rejects(designAgentModel([],'chat'),e=>e.code==='DESIGN_AI_QUOTA');assert.equal(calls,1);
});

test('unreadable or malformed pause storage fails before spending a provider attempt',async t=>{
 const root=await isolated(t);Object.assign(process.env,{WORKERS_AI_ACCOUNT_ID:'account',WORKERS_AI_API_TOKEN:'test'});
 await recordWorkersDailyQuota('account',quota);const directory=path.join(root,'private','ai-free-quota'),[file]=await fs.readdir(directory);await fs.writeFile(path.join(directory,file),'invalid-json');
 let calls=0;global.fetch=async()=>{calls++;throw Error('must not call');};
 await assert.rejects(designAgentModel([],'chat'),e=>e.code==='DESIGN_AI_QUOTA_STATE');assert.equal(calls,0);
});
