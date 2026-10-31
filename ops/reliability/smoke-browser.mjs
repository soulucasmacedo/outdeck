// Headless UI smoke against the isolated VPS stage. OAuth alone is mocked.
// Stage tokens stay in memory; API, persistence, WASM, charts and export are real.
import assert from 'node:assert/strict';
import { spawn,execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { readFile,writeFile,mkdir,rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { resolve,join,sep,extname } from 'node:path';
const repo=process.cwd(),web=resolve(repo,'pptx-studio/apps/web/dist'),out=resolve(repo,'tmp/browser-reliability');
const ssh='C:/Windows/System32/OpenSSH/ssh.exe';
const remote='/root/outdeck-release-20261031/reliability-20261031';
const config=execFileSync(ssh,['-o','BatchMode=yes','vps',`cat ${remote}/stage-api.env`],{encoding:'utf8',windowsHide:true});
const token=/^OUTDECK_API_TOKEN=(.+)$/m.exec(config)[1].trim();
const meta=JSON.parse(execFileSync(ssh,['-o','BatchMode=yes','vps',`cat ${remote}/browser.json`],{encoding:'utf8',windowsHide:true}));
const tunnel=spawn(ssh,['-N','-L','127.0.0.1:18094:127.0.0.1:8094','-o','ExitOnForwardFailure=yes','-o','BatchMode=yes','vps'],{windowsHide:true,stdio:'ignore'});
let dropSaveResponse=false,exportVersion;
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function backend(path,options={}){
  const r=await fetch(`http://127.0.0.1:18094/api/v1${path}`,{...options,headers:{authorization:`Bearer ${token}`,'content-type':'application/json',...options.headers}});
  if(!r.ok)throw new Error(`Stage API HTTP ${r.status}`);
  return r.json();
}
const server=createServer(async(req,res)=>{
  try{
    if(req.url.startsWith('/api/')||req.url==='/health'){
      const parts=[];for await(const part of req)parts.push(part);
      const body=parts.length?Buffer.concat(parts):undefined;
      if(req.url.endsWith('/document/ops'))await sleep(400);
      if(req.url.endsWith('/document/export'))exportVersion=JSON.parse(body.toString()).base_version;
      const upstream=await fetch(`http://127.0.0.1:18094${req.url}`,{method:req.method,headers:{authorization:`Bearer ${token}`,...(body?{'content-type':'application/json'}:{})},...(body?{body}:{})});
      const data=Buffer.from(await upstream.arrayBuffer());
      if(req.url.endsWith('/document/ops')&&dropSaveResponse){dropSaveResponse=false;res.writeHead(503,{'content-type':'application/json'});res.end(JSON.stringify({message:'Resposta de salvamento perdida no teste'}));return;}
      res.writeHead(upstream.status,{'content-type':upstream.headers.get('content-type')||'application/json'});res.end(data);return;
    }
    const name=decodeURIComponent(new URL(req.url,'http://localhost').pathname);
    const file=resolve(web,`.${name==='/'?'/index.html':name}`);
    if(!file.startsWith(web+sep))throw new Error('Invalid static path');
    const types={'.js':'text/javascript','.css':'text/css','.html':'text/html','.wasm':'application/wasm','.ttf':'font/ttf'};
    const data=await readFile(file);
    res.writeHead(200,{'content-type':types[extname(file)]||'application/octet-stream'});res.end(data);
  }catch(error){if(res.headersSent){res.destroy();return;}res.writeHead(error.code==='ENOENT'?404:502,{'content-type':'application/json'});res.end(JSON.stringify({message:'Falha no proxy de teste'}));}
});
let browser,ws;
const profile=join(out,`profile-${Date.now()}`);
try{
  await mkdir(out,{recursive:true});await mkdir(profile,{recursive:true});
  await new Promise(resolve=>server.listen(14173,'127.0.0.1',resolve));
  for(let i=0;;i++){try{await backend('/me');break;}catch(e){if(i>30)throw e;await sleep(200);}}
  const executable=['C:/Program Files/Google/Chrome/Application/chrome.exe','C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(existsSync);
  assert.ok(executable,'No Chromium browser installed');
  browser=spawn(executable,['--headless=new','--remote-debugging-port=0',`--user-data-dir=${profile}`,'--no-first-run','--no-default-browser-check','--use-angle=swiftshader','--enable-unsafe-swiftshader','about:blank'],{windowsHide:true,stdio:'ignore'});
  let port,targets;
  for(let i=0;i<100;i++){try{port=Number((await readFile(join(profile,'DevToolsActivePort'),'utf8')).split('\n')[0]);if(port){targets=await(await fetch(`http://127.0.0.1:${port}/json/list`)).json();if(targets.some(t=>t.type==='page'))break;}}catch{}await sleep(100);}
  assert.ok(port,'Browser did not start');
  assert.ok(targets?.some(t=>t.type==='page'),'Browser page did not start');
  ws=new WebSocket(targets.find(t=>t.type==='page').webSocketDebuggerUrl);
  await new Promise((resolve,reject)=>{ws.onopen=resolve;ws.onerror=reject;});
  let seq=0;const pending=new Map(),errors=[];
  ws.onmessage=e=>{const msg=JSON.parse(e.data);if(msg.id){const p=pending.get(msg.id);if(p){pending.delete(msg.id);msg.error?p.reject(new Error(msg.error.message)):p.resolve(msg.result);}}else if(msg.method==='Runtime.exceptionThrown')errors.push(msg.params.exceptionDetails.text);};
  const cdp=(method,params={})=>new Promise((resolve,reject)=>{const id=++seq;pending.set(id,{resolve,reject});ws.send(JSON.stringify({id,method,params}));});
  const evaluate=async(expression)=>{const r=await cdp('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw new Error(r.exceptionDetails.text);return r.result?.value;};
  const wait=async(expression,timeout=30000)=>{const start=Date.now();while(Date.now()-start<timeout){if(await evaluate(`Boolean(${expression})`))return;await sleep(150);}throw new Error(`UI timeout: ${expression}`);};
  await cdp('Runtime.enable');await cdp('Page.enable');
  await cdp('Emulation.setDeviceMetricsOverride',{width:1600,height:1000,deviceScaleFactor:1,mobile:false});
  const record={id:'stage-user',email:'stage@local.test',nome:'Validação isolada',verified:true,status:'ativo',collectionName:'users_copylot'};
  const fakeToken=`e30.${Buffer.from(JSON.stringify({id:record.id,type:'auth',exp:Math.floor(Date.now()/1000)+3600})).toString('base64url')}.stage`;
  await cdp('Page.addScriptToEvaluateOnNewDocument',{source:`localStorage.setItem('pocketbase_auth',JSON.stringify({token:${JSON.stringify(fakeToken)},record:${JSON.stringify(record)}}));const original=window.fetch;window.fetch=(url,init)=>String(url).includes('pocketbase.figueira.cloud')?Promise.resolve(new Response(JSON.stringify({token:${JSON.stringify(fakeToken)},record:${JSON.stringify(record)}}),{headers:{'content-type':'application/json'}})):original(url,init);`});
  await cdp('Page.navigate',{url:`http://127.0.0.1:14173/#/studio/${meta.presentationId}`});
  await wait("document.querySelectorAll('.studio-strip-card').length===1 && document.querySelector('canvas')");
  await evaluate("document.querySelector('.studio-strip-card').click()");
  await wait("document.querySelector('.studio-inspector input')");
  await wait("Number(document.querySelector('canvas')?.dataset.loadedTextures)>0",60000);
  await sleep(300);
  await writeFile(join(out,'studio.png'),Buffer.from((await cdp('Page.captureScreenshot',{format:'png'})).data,'base64'));
  async function editTitle(text){
    await evaluate("document.querySelector('.studio-inspector input').focus()");
    await cdp('Input.dispatchKeyEvent',{type:'keyDown',key:'a',code:'KeyA',modifiers:2,windowsVirtualKeyCode:65});
    await cdp('Input.dispatchKeyEvent',{type:'keyUp',key:'a',code:'KeyA',modifiers:2,windowsVirtualKeyCode:65});
    await cdp('Input.insertText',{text});
    await evaluate("document.querySelector('.studio-inspector input').blur()");
  }
  const before=await backend(`/presentations/${meta.presentationId}/document`);
  await editTitle('QA saved version');
  await evaluate("[...document.querySelectorAll('button')].find(b=>b.textContent.includes('Exportar PPTX')).click()");
  await wait("document.querySelector('.studio-saving')?.textContent==='Salvo'");
  const after=await backend(`/presentations/${meta.presentationId}/document`);
  assert.equal(after.version,before.version+1);assert.equal(exportVersion,after.version);
  dropSaveResponse=true;
  await editTitle('QA recovered version');
  await wait("[...document.querySelectorAll('button')].some(b=>b.textContent==='Recuperar alterações')");
  const committed=await backend(`/presentations/${meta.presentationId}/document`);
  await cdp('Page.reload');
  await wait("[...document.querySelectorAll('button')].some(b=>b.textContent==='Recuperar alterações')");
  await evaluate("[...document.querySelectorAll('button')].find(b=>b.textContent==='Recuperar alterações').click()");
  await wait("document.querySelector('.studio-saving')?.textContent==='Salvo'");
  const recovered=await backend(`/presentations/${meta.presentationId}/document`);
  assert.equal(recovered.version,committed.version,'Uncertain save was applied twice');
  assert.equal(recovered.deck.slides[0].title,'QA recovered version');
  assert.deepEqual(errors,[]);
  await writeFile(join(out,'recovered.png'),Buffer.from((await cdp('Page.captureScreenshot',{format:'png'})).data,'base64'));
  console.log(JSON.stringify({status:'passed',canvas:true,saveBeforeExport:true,draftRecovered:true,idempotentSave:true,version:recovered.version}));
}finally{
  ws?.close();browser?.kill();tunnel.kill();await new Promise(resolve=>server.close(resolve));
  await sleep(500);
  if(profile.startsWith(resolve(repo,'tmp')+sep))await rm(profile,{recursive:true,force:true,maxRetries:3,retryDelay:200}).catch(()=>{});
}
