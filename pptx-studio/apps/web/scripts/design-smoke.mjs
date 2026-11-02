/** Isolated browser acceptance: real Rust CLI + built WASM, mocked auth/HTTP/AI. */
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';

const web=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const root=path.resolve(web,'../../..');
const binary=process.env.DESIGN_CORE_BIN??path.join(root,'design-core','target','debug',`design-core${process.platform==='win32'?'.exe':''}`);
assert.ok(existsSync(binary),'Build design-core before running the browser smoke test.');
assert.ok(existsSync(path.join(web,'public/design/design_renderer_bg.wasm')),'Run node design-renderer/build.mjs before the browser smoke test.');
const moduleName=process.env.DESIGN_PLAYWRIGHT_MODULE??'playwright';
const {chromium}=await import(path.isAbsolute(moduleName)?pathToFileURL(moduleName).href:moduleName);
const executable=process.env.DESIGN_BROWSER_EXECUTABLE??(process.platform==='win32'?'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe':undefined);
const output=path.resolve(process.env.DESIGN_SMOKE_OUTPUT??path.join(root,'tmp/design-browser-qa'));
mkdirSync(output,{recursive:true});
function core(request){
  const result=spawnSync(binary,[],{input:JSON.stringify(request),encoding:'utf8',windowsHide:true,maxBuffer:32*1024*1024});
  if(result.error)throw result.error;
  const response=JSON.parse(result.stdout);if(!response.ok)throw Object.assign(Error(response.error.message),{code:response.error.code});return response;
}
const id=randomUUID(),tasks=[];
let document=core({action:'create',id,title:'Teste de aceitação do Design Studio'}).document;
document=core({action:'apply',document,base_version:0,transaction_id:randomUUID(),actor:'user',operations:[{op:'artboard.add',artboard:{id:'artboard-1',name:'Apresentação 1',frame:{x:0,y:0,w:1600,h:900},background:{type:'solid',color:[.95,.93,.88,1]}}}]}).document;
const applied=[],undone=[];
const state=(receipt)=>({document,receipt,canUndo:applied.length>0,canRedo:undone.length>0});
function apply(operations,actor='user',transaction_id=randomUUID(),editable_node_ids=[]){
  const result=core({action:'apply',document,base_version:document.version,transaction_id,actor,operations,editable_node_ids});document=result.document;
  if(result.receipt.changed){applied.push({forward:operations,inverse:result.receipt.undo});undone.length=0;}
  return state(result.receipt);
}
let agentCommits=0;
const api=createServer(async(req,res)=>{
  const url=new URL(req.url,'http://localhost');
  let input={};
  try{
    if(req.method==='POST'){const chunks=[];for await(const part of req)chunks.push(part);input=JSON.parse(Buffer.concat(chunks).toString('utf8')||'{}');}
    const send=(value,status=200)=>{res.writeHead(status,{'Content-Type':'application/json'});res.end(JSON.stringify(value));};
    if(url.pathname.endsWith('/overview'))return send({totals:{activeJobs:0,presentations:0,projects:0,completedJobs:0},recentJobs:[],recentPresentations:[]});
    if(url.pathname.endsWith('/studio/config'))return send({designStudioEnabled:true,families:[],fonts:[],media:{pexels:false}});
    if(/\/(?:projects|presentations)$/.test(url.pathname))return send({items:[],meta:{total:0,limit:24,offset:0}});
    if(url.pathname===`/api/v1/designs/${id}`)return send(state());
    if(url.pathname===`/api/v1/designs/${id}/agent/tasks`)return send({tasks,messages:[]});
    if(url.pathname===`/api/v1/designs/${id}/ops`){
      if(input.base_version!==document.version)return send({error:'DESIGN_VERSION_CONFLICT',message:'Version conflict'},409);
      return send(apply(input.operations,'user',input.operation_id));
    }
    if(url.pathname===`/api/v1/designs/${id}/undo`||url.pathname===`/api/v1/designs/${id}/redo`){
      if(input.base_version!==document.version)return send({error:'DESIGN_VERSION_CONFLICT',message:'Version conflict'},409);
      const undo=url.pathname.endsWith('/undo'),source=undo?applied:undone,destination=undo?undone:applied,item=source.pop();
      assert.ok(item,'History must exist');
      const result=core({action:'apply',document,base_version:document.version,transaction_id:input.operation_id,actor:'system',operations:undo?item.inverse:item.forward});
      document=result.document;
      if(undo)item.forward=result.receipt.undo;else item.inverse=result.receipt.undo;
      destination.push(item);return send(state(result.receipt));
    }
    if(url.pathname===`/api/v1/designs/${id}/agent/messages`){
      assert.ok(input.message_id);assert.ok(input.selection_ids?.length,'The active selection must reach the agent.');
      const nodeId=input.selection_ids[0],task={id:randomUUID(),status:'running',context:{brief:input.message}};
      res.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-cache','X-Accel-Buffering':'no'});
      const emit=(event,data)=>res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
      emit('task',task);emit('activity',{phase:'applying',label:'Arredondando o card'});
      await delay(100);
      const first=apply([{op:'node.update',id:nodeId,patch:{style:{corner_radii:{tl:64,tr:64,br:64,bl:64}}}}],'agent',randomUUID(),[nodeId]);
      agentCommits++;emit('document',first);emit('activity',{phase:'committed',label:'Cantos ajustados',receipt:first.receipt});
      await delay(350);
      const second=apply([{op:'node.update',id:nodeId,patch:{style:{opacity:.7}}}],'agent',randomUUID(),[nodeId]);
      agentCommits++;emit('document',second);emit('activity',{phase:'committed',label:'Opacidade ajustada',receipt:second.receipt});
      task.status='completed';tasks.push(task);emit('message',{text:'Duas etapas confirmadas no documento.'});emit('task',task);emit('done',{task_id:task.id,status:'completed'});res.end();return;
    }
    return send({error:'MOCK_ENDPOINT_MISSING',message:url.pathname},404);
  }catch(error){console.error('Mock API:',error.message);if(!res.headersSent)res.writeHead(500,{'Content-Type':'application/json'});res.end(JSON.stringify({error:'MOCK_FAILED',message:error.message}));}
});
await new Promise((resolve)=>api.listen(0,'127.0.0.1',resolve));
const apiOrigin=`http://127.0.0.1:${api.address().port}`;
const port=Number(process.env.DESIGN_SMOKE_PORT??5189),origin=`http://127.0.0.1:${port}`;
const vite=spawn(process.execPath,[path.join(web,'node_modules/vite/bin/vite.js'),'--host','127.0.0.1','--port',String(port),'--strictPort'],{cwd:web,windowsHide:true,env:{...process.env,VITE_API_ORIGIN:apiOrigin},stdio:['ignore','pipe','pipe']});
let viteOutput='';for(const stream of[vite.stdout,vite.stderr])stream.on('data',(data)=>{viteOutput+=data.toString();});
let browser,page;
async function eventually(predicate,message){for(let n=0;n<100;n++){if(await predicate())return;await delay(100);}throw Error(message);}
try{
  await eventually(async()=>fetch(origin).then((r)=>r.ok).catch(()=>false),`Vite did not start: ${viteOutput}`);
  browser=await chromium.launch({headless:true,...(executable?{executablePath:executable}:{}),args:['--disable-webgpu']});
  const context=await browser.newContext({viewport:{width:1600,height:1000},deviceScaleFactor:1});
  const token=`eyJhbGciOiJIUzI1NiJ9.${Buffer.from(JSON.stringify({exp:Math.floor(Date.now()/1000)+3600,id:'design-smoke-user'})).toString('base64url')}.synthetic`;
  const record={id:'design-smoke-user',email:'test@example.invalid',nome:'Design QA',collectionName:'users_copylot'};
  await context.addInitScript(({token,record})=>{
    localStorage.setItem('pocketbase_auth',JSON.stringify({token,model:record}));
    Object.defineProperty(navigator,'gpu',{value:undefined,configurable:true});
  },{token,record});
  await context.route('**/api/collections/**/auth-refresh',async(route)=>route.fulfill({json:{token,record}}));
  page=await context.newPage();const errors=[];
  page.on('pageerror',(error)=>errors.push(error.message));
  await page.goto(`${origin}/#/design/${id}`);
  await page.getByRole('button',{name:'Enquadrar',exact:true}).waitFor();
  await page.locator('.design-canvas-status').getByText(/CPU/).waitFor({timeout:60_000});
  assert.equal(await page.locator('.design-render-error').count(),0,'WASM renderer must initialize without an error');
  if(await page.getByRole('button',{name:'Minimizar agente',exact:true}).count())await page.getByRole('button',{name:'Minimizar agente',exact:true}).click();
  await page.getByTitle('Retângulo',{exact:true}).click();
  await eventually(()=>Object.keys(document.nodes).length===1,'The shape was not committed');
  await page.getByLabel('Superior E',{exact:true}).fill('80');
  await page.getByLabel('Superior E',{exact:true}).press('Enter');
  const nodeId=Object.keys(document.nodes)[0];
  await eventually(()=>document.nodes[nodeId].style.corner_radii.tl===80,'Inspector radius was not committed');
  const beforeDrag=structuredClone(document.nodes[nodeId].frame);
  const selection=await page.locator('.design-selection-box').boundingBox();assert.ok(selection);
  await page.mouse.move(selection.x+selection.width*.5,selection.y+selection.height*.5);
  await page.mouse.down();await page.mouse.move(selection.x+selection.width*.5+45,selection.y+selection.height*.5+30,{steps:8});await page.mouse.up();
  await eventually(()=>document.nodes[nodeId].frame.x!==beforeDrag.x,'Canvas drag did not commit real geometry');
  const afterDrag=structuredClone(document.nodes[nodeId].frame);
  await page.getByRole('button',{name:'Desfazer',exact:true}).click();
  await eventually(()=>document.nodes[nodeId].frame.x===beforeDrag.x,'Undo did not restore geometry');
  await page.getByRole('button',{name:'Refazer',exact:true}).click();
  await eventually(()=>document.nodes[nodeId].frame.x===afterDrag.x,'Redo did not restore geometry');
  assert.equal(document.nodes[nodeId].user_edited,true,'History must preserve manual protection');
  const rendered=await page.getByLabel('Canvas de design',{exact:true}).evaluate((canvas)=>({width:canvas.width,height:canvas.height,png:canvas.toDataURL('image/png').length}));
  assert.ok(rendered.width>100&&rendered.height>100&&rendered.png>2000,'The actual Rust/WASM renderer must draw a bitmap');
  if(process.env.DESIGN_SMOKE_SKIP_AGENT!=='1'){
    if(await page.getByRole('button',{name:'Agente',exact:true}).count())await page.getByRole('button',{name:'Agente',exact:true}).click();
    await page.getByLabel('Mensagem para o agente',{exact:true}).fill('Arredonde o card e deixe a opacidade em 70%');
    await page.getByRole('button',{name:'Enviar mensagem',exact:true}).click();
    await eventually(()=>agentCommits===2,'Both SSE batches must commit');
    await page.getByText('Duas etapas confirmadas no documento.',{exact:true}).waitFor();
    await eventually(async()=>Number(await page.getByLabel('Opacidade (%)',{exact:true}).inputValue())===70,'SSE document updates did not reach the inspector');
    assert.equal(document.nodes[nodeId].style.corner_radii.tl,64);
  }
  await page.screenshot({path:path.join(output,'design-smoke.png'),fullPage:true});
  assert.deepEqual(errors,[],'No uncaught errors in the browser');
  console.log(JSON.stringify({status:'passed',renderer:'rust-wasm-cpu',nativeCore:true,inspector:true,drag:true,history:true,agentSSECommits:agentCommits,version:document.version,screenshot:path.join(output,'design-smoke.png')}));
}catch(error){
  if(page){
    await page.screenshot({path:path.join(output,'design-smoke-failure.png'),fullPage:true}).catch(()=>{});
    writeFileSync(path.join(output,'design-smoke-failure.txt'),await page.locator('body').innerText().catch(()=>''),'utf8');
  }
  throw error;
}finally{
  await browser?.close();vite.kill();await new Promise((resolve)=>api.close(resolve));
}
