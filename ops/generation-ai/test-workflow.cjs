// Pure synthetic workflow tests. No provider, n8n service, or real credential is accessed.
const assert = require('node:assert/strict');
const { test, after } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { switchGenerationAccount } = require('./workflow.cjs');

const writers = ['Workers AI - Copy e Storyboard', 'Workers AI - Revisar copy'];
const checkers = ['Conferir resposta Workers AI - Copy', 'Conferir resposta Workers AI - Revisão'];
const previousAccount = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const nextAccount = 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
const url = (account = previousAccount) => `https://api.cloudflare.com/client/v4/accounts/${account}/ai/run/@cf/openai/gpt-oss-120b`;
const connection = () => ({accountId:nextAccount,authentication:'predefinedCredentialType',nodeCredentialType:'cloudflareApi',credentials:{cloudflareApi:{id:'selected-existing-id',name:'Selected existing Cloudflare account'}}});
const find = (workflow,name) => workflow.nodes.find(node=>node.name===name);
function fixture() {
  return {
    id:'outdeckrefv5a1005',name:'OutDeck synthetic workflow',versionId:'old-version',activeVersionId:'old-active',activeVersion:{id:'old-active'},triggerCount:3,shared:[{project:'test'}],createdAt:'2026-10-01',updatedAt:'2026-10-31',active:true,settings:{executionOrder:'v1'},
    nodes:[
      {id:'completed',name:'Status - COMPLETED',type:'n8n-nodes-base.httpRequest',parameters:{url:'http://172.17.0.1:8084/internal/processor/callbacks',method:'POST'},credentials:{httpHeaderAuth:{id:'internal-unchanged-id',name:'Callback unchanged'}}},
      ...writers.map((name,index)=>({id:'writer-'+index,name,type:'n8n-nodes-base.httpRequest',typeVersion:4.2,position:[index*100,100],parameters:{url:url(),method:'POST',authentication:'genericCredentialType',genericAuthType:'httpHeaderAuth',sendBody:true,specifyBody:'json',jsonBody:'={{ JSON.stringify({ messages: $json.messages, max_tokens: 9000 }) }}',options:{redirect:{redirect:{maxRedirects:3}},response:{response:{fullResponse:true,neverError:true}},timeout:180000}},credentials:{httpHeaderAuth:{id:'old-workers-id-'+index,name:'Previous account credential'},httpBasicAuth:{id:'obsolete-auth',name:'Obsolete auth'}},retryOnFail:true,maxTries:4,waitBetweenTries:1000,notes:'Original request notes'})),
      ...checkers.map((name,index)=>({id:'checker-'+index,name,type:'n8n-nodes-base.code',parameters:{mode:'runOnceForAllItems',jsCode:'return $input.all();'},position:[index*100,200]})),
      {id:'other',name:'Compose and render',type:'n8n-nodes-base.code',parameters:{jsCode:'return $input.all();'},credentials:{httpHeaderAuth:{id:'unchanged-render-ref',name:'Render reference'}},position:[300,400]},
    ],
    connections:{[writers[0]]:{main:[[{node:checkers[0],type:'main',index:0}]]},[checkers[0]]:{main:[[{node:'Compose and render',type:'main',index:0}]]}},
  };
}
const gate = (workflow,body,statusCode=200,runIndex=0,headers={}) => new Function('$input','$runIndex',find(workflow,checkers[0]).parameters.jsCode)({first:()=>({json:{body,statusCode,headers}})},runIndex);

const tmpRoot = path.resolve(__dirname, '../../tmp');
let temporary;
after(() => {
  if (!temporary) return;
  const resolved=path.resolve(temporary);
  assert.ok(resolved.startsWith(tmpRoot+path.sep) && path.basename(resolved).startsWith('generation-ai-workflow-'));
  fs.rmSync(resolved,{recursive:true,force:true});
});
const cli=(...args)=>{const result=spawnSync(process.execPath,[path.join(__dirname,'patch-workflow.cjs'),...args],{encoding:'utf8',windowsHide:true});if(result.error)throw result.error;return result;};

test('generation account switch preserves workflow and uses existing Cloudflare references',async(t)=>{
  await t.test('changes exactly four nodes and preserves connections, IDs and unrelated nodes',()=>{
    const workflow=fixture(),before=structuredClone(workflow),selected=connection();
    assert.deepEqual(switchGenerationAccount(workflow,selected),[...writers,...checkers]);
    assert.deepEqual(workflow.connections,before.connections);assert.deepEqual(workflow.settings,before.settings);assert.equal(workflow.nodes.length,before.nodes.length);
    for(const original of before.nodes){const after=find(workflow,original.name);assert.equal(after.id,original.id);assert.deepEqual(after.position,original.position);if(![...writers,...checkers].includes(original.name))assert.deepEqual(after,original);}
    assert.deepEqual(selected,connection(),'Connection input must remain untouched');
  });

  await t.test('changes only account/authentication while preserving model, body, options and180s timeout',()=>{
    const workflow=fixture(),before=structuredClone(workflow);switchGenerationAccount(workflow,connection());
    for(const name of writers){
      const current=find(workflow,name),original=find(before,name);
      const expected=structuredClone(original);expected.parameters.url=url(nextAccount);expected.parameters.authentication='predefinedCredentialType';expected.parameters.nodeCredentialType='cloudflareApi';delete expected.parameters.genericAuthType;expected.credentials=connection().credentials;expected.retryOnFail=false;
      assert.deepEqual(current,expected);assert.equal(current.parameters.options.timeout,180000);assert.equal(current.parameters.jsonBody,original.parameters.jsonBody);
      assert.equal(current.parameters.url.replace(nextAccount,previousAccount),original.parameters.url);
      assert.doesNotMatch(JSON.stringify(current),/old-workers-id-|obsolete-auth|WORKERS_AI_API_TOKEN|TOKEN_WORKERAI|Bearer /);
    }
  });

  await t.test('clones credential references independently without sharing mutable state',()=>{
    const workflow=fixture(),selected=connection();switchGenerationAccount(workflow,selected);
    const first=find(workflow,writers[0]),second=find(workflow,writers[1]);
    assert.deepEqual(first.credentials,selected.credentials);assert.notEqual(first.credentials,selected.credentials);assert.notEqual(first.credentials.cloudflareApi,selected.credentials.cloudflareApi);assert.notEqual(first.credentials.cloudflareApi,second.credentials.cloudflareApi);
    first.credentials.cloudflareApi.name='Changed locally';assert.equal(selected.credentials.cloudflareApi.name,connection().credentials.cloudflareApi.name);assert.equal(second.credentials.cloudflareApi.name,connection().credentials.cloudflareApi.name);
  });

  await t.test('rejects invalid IDs, auth types, inline tokens and extra connection fields before mutation',()=>{
    const bad=[null,[],{}, {...connection(),accountId:'invalid'}, {...connection(),accountId:'a'.repeat(31)}, {...connection(),accountId:'g'.repeat(32)}, {...connection(),authentication:'genericCredentialType'}, {...connection(),nodeCredentialType:'httpHeaderAuth'}, {...connection(),genericAuthType:'httpHeaderAuth'}, {...connection(),token:'synthetic-inline-token'}, {...connection(),credentials:{cloudflareApi:{...connection().credentials.cloudflareApi,apiToken:'synthetic-inline-token'}}}, {...connection(),credentials:{...connection().credentials,httpHeaderAuth:{id:'extra',name:'Unexpected'}}}, {...connection(),credentials:{cloudflareApi:{id:'Bearer synthetic-secret',name:'Bad reference'}}}, {...connection(),credentials:{cloudflareApi:{id:'valid-reference',name:''}}}, {...connection(),credentials:{cloudflareApi:{id:'valid-reference',name:'name\nheader'}}}];
    for(const selected of bad){const workflow=fixture(),before=structuredClone(workflow);assert.throws(()=>switchGenerationAccount(workflow,selected));assert.deepEqual(workflow,before);}
  });

  await t.test('rejects wrong native URLs and missing/duplicate/wrong-type nodes atomically',()=>{
    const wrongUrls=['http://api.cloudflare.com/client/v4/accounts/'+previousAccount+'/ai/run/@cf/openai/gpt-oss-120b','https://evil.invalid/client/v4/accounts/'+previousAccount+'/ai/run/@cf/openai/gpt-oss-120b',url()+'?token=synthetic-secret',url()+'#secret',url().replace('gpt-oss-120b','other-model'),'http://172.17.0.1:8084/internal/ai/completions',url().replace(previousAccount,'not-an-account')];
    for(const bad of wrongUrls){const workflow=fixture();find(workflow,writers[1]).parameters.url=bad;const before=structuredClone(workflow);assert.throws(()=>switchGenerationAccount(workflow,connection()),/URL Workers AI inesperada/);assert.deepEqual(workflow,before);}
    for(const name of [...writers,...checkers])for(const kind of ['missing','duplicate','type']){
      const workflow=fixture();if(kind==='missing')workflow.nodes=workflow.nodes.filter(node=>node.name!==name);else if(kind==='duplicate')workflow.nodes.push(structuredClone(find(workflow,name)));else find(workflow,name).type='unexpected.type';
      const before=structuredClone(workflow);assert.throws(()=>switchGenerationAccount(workflow,connection()));assert.deepEqual(workflow,before);
    }
    for(const workflow of [null,{},[],{nodes:null}])assert.throws(()=>switchGenerationAccount(workflow,connection()),/Workflow inválido/);
  });

  await t.test('provider gates preserve success and recognize quota4006 without retry',()=>{
    const workflow=fixture();switchGenerationAccount(workflow,connection());const body={success:true,result:{response:'{"slides":[{"title":"Synthetic copy"}]}'}};
    assert.equal(gate(workflow,body)[0].json.body,body);assert.deepEqual(gate(workflow,body)[0].json._outdeck_ai,{retry:false,attempt:1});
    assert.equal(find(workflow,checkers[0]).parameters.jsCode,find(workflow,checkers[1]).parameters.jsCode);
    for(const code of [4006,3036,'AI_QUOTA'])assert.throws(()=>gate(workflow,{errors:[{code}]},429),/\[AI_QUOTA\]/);
  });

  await t.test('temporary errors use bounded15/45/60s delays and terminate after three attempts',()=>{
    const workflow=fixture();switchGenerationAccount(workflow,connection());
    for(const code of [3040,'AI_BUSY','AI_TIMEOUT','AI_NETWORK']){
      assert.equal(gate(workflow,{errors:[{code}]},503,0)[0].json._outdeck_ai.delay_seconds,15);
      assert.equal(gate(workflow,{errors:[{code}]},503,1)[0].json._outdeck_ai.delay_seconds,45);
      assert.throws(()=>gate(workflow,{errors:[{code}]},503,2),/\[AI_BUSY\]/);
    }
    assert.equal(gate(workflow,{errors:[{code:3040}]},429,0,{'retry-after':'120'})[0].json._outdeck_ai.delay_seconds,60);
    for(const code of ['AI_ACCESS','AI_NOT_CONFIGURED','AI_CONFIGURATION'])assert.throws(()=>gate(workflow,{errors:[{code}]},502),/\[AI_ACCESS\]/);
    assert.throws(()=>gate(workflow,{errors:[{code:'AI_LENGTH'}]},502),/\[AI_LENGTH\]/);
  });

  await t.test('three-argument CLI preserves source and writes only a fresh private draft',()=>{
    fs.mkdirSync(tmpRoot,{recursive:true});temporary=fs.mkdtempSync(path.join(tmpRoot,'generation-ai-workflow-'));
    const input=path.join(temporary,'source.json'),selected=path.join(temporary,'connection.json'),output=path.join(temporary,'private','patched.json');
    fs.writeFileSync(input,JSON.stringify([fixture()]));fs.writeFileSync(selected,JSON.stringify(connection()));const original=fs.readFileSync(input),originalConnection=fs.readFileSync(selected);
    const result=cli(input,selected,output);assert.equal(result.status,0,result.stderr);assert.deepEqual(fs.readFileSync(input),original);assert.deepEqual(fs.readFileSync(selected),originalConnection);
    const [patched]=JSON.parse(fs.readFileSync(output,'utf8'));assert.equal(find(patched,writers[0]).parameters.url,url(nextAccount));assert.deepEqual(patched.connections,fixture().connections);assert.match(patched.versionId,/^[a-f0-9-]{36}$/i);
    for(const key of ['activeVersionId','activeVersion','triggerCount','shared','createdAt','updatedAt'])assert.equal(key in patched,false);
    assert.equal(JSON.parse(result.stdout).publication,'not_performed');assert.doesNotMatch(result.stdout,/selected-existing-id|synthetic-inline-token/);
    const saved=fs.readFileSync(output);assert.notEqual(cli(input,selected,output).status,0);assert.deepEqual(fs.readFileSync(output),saved);
    assert.notEqual(cli(input,selected).status,0);assert.notEqual(cli(input,selected,path.join(temporary,'public-output.json')).status,0);
    const badInput=path.join(temporary,'wrong-source.json');fs.writeFileSync(badInput,JSON.stringify([{...fixture(),id:'not-outdeck'}]));assert.notEqual(cli(badInput,selected,path.join(temporary,'private','wrong.json')).status,0);
  });
});
