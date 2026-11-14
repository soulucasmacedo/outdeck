const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path');
const {designAgentModel}=require('../dist/services/design-agent-model.js');

const keys=['WORKERS_AI_ACCOUNT_ID','WORKERS_AI_API_TOKEN','WORKERS_AI_MODEL','WORKERS_AI_GENERATION_ACCOUNT_ID','WORKERS_AI_GENERATION_API_TOKEN','TOKEN_WORKERAI','DESIGN_AI_CHAT_URL','DESIGN_AI_CHAT_API_KEY','DESIGN_AI_CHAT_MODEL','DESIGN_AI_CHAT_WORKSPACE_ID','DESIGN_AI_CHAT_FALLBACK_URL','DESIGN_AI_CHAT_FALLBACK_API_KEY','DESIGN_AI_CHAT_FALLBACK_MODEL','DESIGN_STUDIO_ACCEPTANCE','DESIGN_AI_ACCEPTANCE_MAX_CALLS','DESIGN_AI_ACCEPTANCE_LEDGER','OUTDECK_STORAGE_ROOT'];
function isolated(t){const old=Object.fromEntries(keys.map(k=>[k,process.env[k]])),fetch=global.fetch;for(const k of keys)delete process.env[k];t.after(()=>{global.fetch=fetch;for(const k of keys)if(old[k]===undefined)delete process.env[k];else process.env[k]=old[k];});}

test('an explicitly configured compatible provider receives the conversation without Workers credentials',async t=>{
  isolated(t);Object.assign(process.env,{DESIGN_AI_CHAT_URL:'https://api.example.invalid/v1/chat/completions',DESIGN_AI_CHAT_API_KEY:'private-test-key',DESIGN_AI_CHAT_MODEL:'alternative-model',DESIGN_AI_CHAT_WORKSPACE_ID:'test-workspace'});
  global.fetch=async(url,options)=>{const body=JSON.parse(options.body);assert.equal(url,'https://api.example.invalid/v1/chat/completions');assert.equal(options.headers.Authorization,'Bearer private-test-key');assert.equal(options.headers['anthropic-workspace-id'],'test-workspace');assert.equal(body.model,'alternative-model');assert.equal(body.temperature,undefined);assert.equal(body.reasoning_effort,undefined);return new Response(JSON.stringify({choices:[{message:{content:'Entendi sua ideia.'},finish_reason:'stop'}]}));};
  assert.equal((await designAgentModel([{role:'user',content:'Uma apresentação para clientes'}],'chat')).reply,'Entendi sua ideia.');
});

test('reference composition is offered only when actual reference studies are present',async t=>{
 isolated(t);Object.assign(process.env,{WORKERS_AI_GENERATION_ACCOUNT_ID:'test-account',WORKERS_AI_GENERATION_API_TOKEN:'test'});const requests=[];
 global.fetch=async(_url,init)=>{requests.push(JSON.parse(init.body));return new Response(JSON.stringify({choices:[{message:{content:'Entendi.'},finish_reason:'stop'}]}));};
 const context={text_edit_only:false,free_composition_required:true,creation_request:{count:1},reference_ideas:[],visual_references:[]};
 await designAgentModel([{role:'user',content:JSON.stringify(context)}],'generation');
 context.reference_ideas=[{id:'real',studies:[{name:'Editorial'}]}];await designAgentModel([{role:'user',content:JSON.stringify(context)}],'generation');
 assert.equal(requests[0].tools.some(tool=>tool.function.name==='compose_reference_scene'),false);assert.equal(requests[1].tools.some(tool=>tool.function.name==='compose_reference_scene'),true);
 assert.ok(requests[0].tools.some(tool=>tool.function.name==='compose_scene'));
});

test('a configured fallback handles explicit provider rejection and reserves each attempt',async t=>{
  isolated(t);const root=await fs.mkdtemp(path.join(os.tmpdir(),'outdeck-routing-'));t.after(async()=>{const target=path.resolve(root);assert.equal(path.dirname(target),path.resolve(os.tmpdir()));assert.match(path.basename(target),/^outdeck-routing-/);await fs.rm(target,{recursive:true,force:true});});
  Object.assign(process.env,{WORKERS_AI_ACCOUNT_ID:'test-account',WORKERS_AI_API_TOKEN:'worker-token',DESIGN_AI_CHAT_FALLBACK_URL:'https://fallback.example.invalid/v1/chat/completions',DESIGN_AI_CHAT_FALLBACK_API_KEY:'fallback-token',DESIGN_AI_CHAT_FALLBACK_MODEL:'fallback-model',DESIGN_STUDIO_ACCEPTANCE:'1',DESIGN_AI_ACCEPTANCE_MAX_CALLS:'2',DESIGN_AI_ACCEPTANCE_LEDGER:path.join(root,'private','budget'),OUTDECK_STORAGE_ROOT:root});
  const urls=[];global.fetch=async(url)=>{urls.push(url);return urls.length===1?new Response(JSON.stringify({errors:[{code:3040,message:'Out of capacity'}]}),{status:429}):new Response(JSON.stringify({choices:[{message:{content:'Posso ajudar.'},finish_reason:'stop'}]}));};
  assert.equal((await designAgentModel([],'chat')).reply,'Posso ajudar.');assert.equal(urls.length,2);assert.match(urls[1],/fallback\.example/);
  assert.equal((await fs.readdir(process.env.DESIGN_AI_ACCEPTANCE_LEDGER)).length,2);
});

test('an uncertain timeout does not automatically send the request to another provider',async t=>{
  isolated(t);Object.assign(process.env,{WORKERS_AI_ACCOUNT_ID:'test-account',WORKERS_AI_API_TOKEN:'worker-token',DESIGN_AI_CHAT_FALLBACK_URL:'https://fallback.example.invalid/v1/chat/completions',DESIGN_AI_CHAT_FALLBACK_API_KEY:'fallback-token',DESIGN_AI_CHAT_FALLBACK_MODEL:'fallback-model'});
  let calls=0;global.fetch=async()=>{calls++;const error=new Error('timeout');error.name='TimeoutError';throw error;};
  await assert.rejects(designAgentModel([],'chat'),error=>error.code==='DESIGN_AI_TIMEOUT');assert.equal(calls,1);
});

test('partial or insecure provider configuration is rejected before a request',async t=>{
  isolated(t);let calls=0;global.fetch=async()=>{calls++;throw Error('unexpected request');};
  process.env.DESIGN_AI_CHAT_URL='http://provider.example.invalid/chat/completions';
  await assert.rejects(designAgentModel([],'chat'),error=>error.code==='DESIGN_AI_CONFIG');
  process.env.DESIGN_AI_CHAT_API_KEY='test';process.env.DESIGN_AI_CHAT_MODEL='test';
  await assert.rejects(designAgentModel([],'chat'),error=>error.code==='DESIGN_AI_CONFIG');assert.equal(calls,0);
});

test('provider batches support twelve tool calls but keep a bounded maximum',async t=>{
 isolated(t);Object.assign(process.env,{WORKERS_AI_ACCOUNT_ID:'test-account',WORKERS_AI_API_TOKEN:'test-token'});
 let count=12;global.fetch=async()=>new Response(JSON.stringify({choices:[{message:{content:'',tool_calls:Array.from({length:count},(_,index)=>({id:`call-${index}`,type:'function',function:{name:'edit_text',arguments:JSON.stringify({role:'title',text:`Título ${index+1}`,artboard_id:`page-${index+1}`})}}))},finish_reason:'tool_calls'}]}));
 const result=await designAgentModel([],'chat');assert.equal(result.tools.length,12);assert.equal(result.call_ids.length,12);
 count=17;await assert.rejects(designAgentModel([],'chat'),error=>error.code==='DESIGN_AI_RESPONSE');
});
