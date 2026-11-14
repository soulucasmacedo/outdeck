const {test}=require('node:test');
const assert=require('node:assert/strict');
const {designAgentModel,designProviderFailure}=require('../dist/services/design-agent-model.js');

test('provider capacity, rate limits, quota and access failures are distinct',()=>{
  assert.equal(designProviderFailure(429,{errors:[{code:3040,message:'Out of capacity'}]}).code,'DESIGN_AI_BUSY');
  assert.equal(designProviderFailure(429,{errors:[{code:3036,message:'Daily free allocation exceeded'}]}).code,'DESIGN_AI_QUOTA');
  assert.equal(designProviderFailure(429,{errors:[{message:'Rate limited'}]}).code,'DESIGN_AI_RATE_LIMIT');
  assert.equal(designProviderFailure(403,{errors:[{message:'Forbidden'}]}).code,'DESIGN_AI_ACCESS');
  assert.equal(designProviderFailure(400,{errors:[{message:'Invalid request'}]}).code,'DESIGN_AI_REQUEST');
});

test('a provider timeout is distinguished from a connection failure and cancellation',async t=>{
  const keys=['WORKERS_AI_ACCOUNT_ID','WORKERS_AI_API_TOKEN','DESIGN_STUDIO_ACCEPTANCE'];
  const old=Object.fromEntries(keys.map(key=>[key,process.env[key]])),original=global.fetch;
  t.after(()=>{global.fetch=original;for(const key of keys)if(old[key]===undefined)delete process.env[key];else process.env[key]=old[key];});
  process.env.WORKERS_AI_ACCOUNT_ID='test';process.env.WORKERS_AI_API_TOKEN='test-token';delete process.env.DESIGN_STUDIO_ACCEPTANCE;
  global.fetch=async()=>{const error=new Error('deadline');error.name='TimeoutError';throw error;};
  await assert.rejects(designAgentModel([],'chat'),error=>error.code==='DESIGN_AI_TIMEOUT');
  global.fetch=async()=>{throw new Error('network');};
  await assert.rejects(designAgentModel([],'chat'),error=>error.code==='DESIGN_AI_NETWORK');
  const controller=new AbortController();controller.abort();
  await assert.rejects(designAgentModel([],'chat',controller.signal),error=>error.code==='DESIGN_CANCELLED');
});

test('an invalid successful provider response is a protocol failure, not an empty answer',async t=>{
 const keys=['WORKERS_AI_ACCOUNT_ID','WORKERS_AI_API_TOKEN','DESIGN_STUDIO_ACCEPTANCE'],old=Object.fromEntries(keys.map(k=>[k,process.env[k]])),original=global.fetch;
 t.after(()=>{global.fetch=original;for(const k of keys)if(old[k]===undefined)delete process.env[k];else process.env[k]=old[k];});
 Object.assign(process.env,{WORKERS_AI_ACCOUNT_ID:'test',WORKERS_AI_API_TOKEN:'test'});delete process.env.DESIGN_STUDIO_ACCEPTANCE;
 for(const body of ['not-json','{}','null']){global.fetch=async()=>new Response(body,{status:200});await assert.rejects(designAgentModel([],'chat'),e=>e.code==='DESIGN_AI_PROTOCOL');}
});
