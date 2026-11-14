/** Browser verification of the agent-first entry; all HTTP responses are local fixtures. */
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';

const web=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),root=path.resolve(web,'../../..');
const coreBinary=process.env.DESIGN_CORE_BIN??path.join(root,'design-core','target','debug',`design-core${process.platform==='win32'?'.exe':''}`);
const moduleName=process.env.DESIGN_PLAYWRIGHT_MODULE??'playwright';
const {chromium}=await import(path.isAbsolute(moduleName)?pathToFileURL(moduleName).href:moduleName);
const executable=process.env.DESIGN_BROWSER_EXECUTABLE??(process.platform==='win32'?'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe':undefined);
const output=path.resolve(process.env.DESIGN_SMOKE_OUTPUT??path.join(root,'tmp/design-browser-qa'));
mkdirSync(output,{recursive:true});
assert.ok(existsSync(coreBinary),'Build design-core before running the browser test.');
assert.ok(existsSync(path.join(web,'public/design/design_renderer_bg.wasm')),'Build the design renderer before running the browser test.');
function createDocument(id,title='Nova ideia'){
  const result=spawnSync(coreBinary,[],{input:JSON.stringify({action:'create',id,title}),encoding:'utf8',windowsHide:true});
  if(result.error)throw result.error;const value=JSON.parse(result.stdout);assert.equal(value.ok,true);return value.document;
}
const previousId=randomUUID(),documents=new Map([[previousId,createDocument(previousId,'Identidade de marca')]]);
let enabled=true,vision=false,failDocumentReads=false,failTasks=false,failedCreations=0,creates=0,messages=[],uploads=[],overviewCalls=0;
const state=document=>({document,canUndo:false,canRedo:false});
const server=createServer(async(req,res)=>{
  const url=new URL(req.url,'http://localhost'),chunks=[];for await(const chunk of req)chunks.push(chunk);
  let body={};if(chunks.length)body=JSON.parse(Buffer.concat(chunks).toString('utf8'));
  const send=(value,status=200)=>{res.writeHead(status,{'Content-Type':'application/json'});res.end(JSON.stringify(value));};
  if(url.pathname==='/api/v1/studio/config')return send({designStudioEnabled:enabled,designReferencesEnabled:false,families:[],media:{pexels:false}});
  if(url.pathname==='/api/v1/overview'){overviewCalls++;return send({totals:{},recentJobs:[],recentPresentations:[]});}
  if(url.pathname==='/api/v1/designs'&&req.method==='GET')return send({items:[{id:previousId,title:'Identidade de marca',artboard_count:2,version:3}]});
  if(url.pathname==='/api/v1/designs'&&req.method==='POST'){
    creates++;if(failedCreations){failedCreations--;return send({message:'Não foi possível criar agora.'},503);}
    const document=createDocument(randomUUID(),body.title);documents.set(document.id,document);return send(state(document),201);
  }
  const match=/^\/api\/v1\/designs\/([0-9a-f-]{36})(.*)$/.exec(url.pathname);
  if(match){
    const document=documents.get(match[1]);if(!document)return send({message:'Documento não encontrado.'},404);
    if(match[2]===''&&req.method==='GET')return failDocumentReads?send({message:'Não foi possível abrir o documento.'},503):send(state(document));
    if(match[2]==='/agent/tasks')return failTasks?send({message:'Não foi possível abrir a conversa.'},503):send({tasks:[],messages:[],attachments:[],vision:{enabled:vision,licenseAccepted:vision}});
    if(match[2]==='/agent/attachments'&&req.method==='POST'){
      uploads.push(body);return send({attachment:{id:randomUUID(),name:body.name,mime:'image/png',size:68}});
    }
    if(match[2]==='/agent/messages'&&req.method==='POST'){
      messages.push(body);return send({message:'Conexão de teste indisponível.'},503);
    }
  }
  return send({message:`Fixture ausente: ${url.pathname}`},404);
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const port=Number(process.env.AGENT_HOME_SMOKE_PORT??5194),origin=`http://127.0.0.1:${port}`;
const vite=spawn(process.execPath,[path.join(web,'node_modules/vite/bin/vite.js'),'--host','127.0.0.1','--port',String(port),'--strictPort'],{cwd:web,windowsHide:true,env:{...process.env,VITE_API_ORIGIN:`http://127.0.0.1:${server.address().port}`},stdio:'ignore'});
async function eventually(fn,message){for(let i=0;i<150;i++){if(await fn())return;await delay(100);}throw Error(message);}
let browser;
try{
  await eventually(()=>fetch(origin).then(r=>r.ok).catch(()=>false),'Vite did not start');
  browser=await chromium.launch({headless:true,...(executable?{executablePath:executable}:{}),args:['--disable-webgpu']});
  const context=await browser.newContext({viewport:{width:1600,height:1000}});
  const token=`eyJhbGciOiJIUzI1NiJ9.${Buffer.from(JSON.stringify({exp:Math.floor(Date.now()/1000)+3600,id:'qa'})).toString('base64url')}.synthetic`,record={id:'qa',nome:'Pessoa Criativa',email:'qa@example.invalid',collectionName:'users_copylot'};
  await context.addInitScript(({token,record})=>{localStorage.setItem('pocketbase_auth',JSON.stringify({token,model:record}));Object.defineProperty(navigator,'gpu',{value:undefined,configurable:true});},{token,record});
  await context.route('**/api/collections/**/auth-refresh',route=>route.fulfill({json:{token,record}}));
  const page=await context.newPage(),errors=[];page.on('pageerror',error=>errors.push(error.message));
  await page.goto(origin);await page.getByRole('heading',{name:'O que vamos criar hoje?'}).waitFor();
  await page.getByRole('link',{name:'Identidade de marca'}).waitFor();
  assert.equal(creates,0,'The home page must not create empty documents');assert.equal(overviewCalls,0,'The old overview must not be fetched');
  await page.screenshot({path:path.join(output,'agent-home-desktop.png'),fullPage:true});
  for(const hash of ['#/overview','#/design']){await page.goto(origin+'/'+hash);await page.getByRole('heading',{name:'O que vamos criar hoje?'}).waitFor();}
  await page.getByRole('link',{name:'Todos os designs'}).click();await page.getByRole('heading',{name:'Um espaço. Muitas possibilidades.'}).waitFor();
  await page.getByRole('link',{name:'Voltar para o agente'}).click();await page.getByRole('heading',{name:'O que vamos criar hoje?'}).waitFor();
  await page.setViewportSize({width:390,height:844});
  await page.waitForFunction(()=>document.querySelector('.agent-home-sidebar').getBoundingClientRect().right<=1);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'The mobile entry must fit the screen');
  await page.screenshot({path:path.join(output,'agent-home-mobile.png'),fullPage:true});
  await page.getByRole('button',{name:'Abrir navegação'}).click();await page.getByRole('link',{name:'Identidade de marca'}).waitFor();await page.getByRole('button',{name:'Fechar navegação',exact:true}).first().click();
  await page.setViewportSize({width:1600,height:1000});
  const prompt='Quero desenhar uma identidade visual para minha marca.';
  await page.getByLabel('Mensagem para o agente').fill(prompt);failedCreations=1;
  await page.getByRole('button',{name:'Enviar mensagem',exact:true}).click();
  await page.getByText('Não foi possível criar agora.').waitFor();
  assert.equal(await page.getByLabel('Mensagem para o agente').inputValue(),prompt,'A failed creation must keep the draft');
  failDocumentReads=true;
  await page.getByRole('button',{name:'Enviar mensagem',exact:true}).click();
  await page.getByText('Documento indisponível. Sua mensagem continua preservada.').waitFor();
  assert.equal(messages.length,0,'A failed document load must not send or discard the prompt');
  failDocumentReads=false;await page.getByRole('button',{name:'Tentar novamente',exact:true}).click();
  await page.getByText('Conexão de teste indisponível.').first().waitFor();
  assert.equal(messages.length,1,'The initial message must be sent only once');assert.equal(messages[0].message,prompt);
  assert.equal(await page.getByLabel('Mensagem para o agente').inputValue(),prompt,'A failed request must restore the draft');
  await page.goto(origin+'/#/agent');await page.getByRole('heading',{name:'O que vamos criar hoje?'}).waitFor();
  const file={name:'referencia.png',mimeType:'image/png',buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l9sAAAAASUVORK5CYII=','base64')};
  await page.getByLabel('Mensagem para o agente').fill('Use esta referência.');await page.getByLabel('Imagens de referência').setInputFiles(file);
  await page.getByAltText('Referência pronta para enviar').waitFor();await page.getByRole('button',{name:'Enviar mensagem',exact:true}).click();
  await page.getByText('A leitura de referências está indisponível. Remova as imagens para enviar sua ideia em texto.').waitFor();
  assert.equal(messages.length,1,'Unavailable vision must not send a message');assert.equal(uploads.length,0);
  assert.equal(await page.getByLabel('Mensagem para o agente').inputValue(),'Use esta referência.');await page.getByAltText('Referência pronta para enviar').waitFor();
  vision=true;await page.goto(origin+'/#/agent');await page.getByRole('heading',{name:'O que vamos criar hoje?'}).waitFor();
  await page.getByLabel('Mensagem para o agente').fill('Crie a partir desta imagem.');await page.getByLabel('Imagens de referência').setInputFiles(file);
  await page.getByAltText('Referência pronta para enviar').waitFor();await page.getByRole('button',{name:'Enviar mensagem',exact:true}).click();
  await page.getByText('Conexão de teste indisponível.').first().waitFor();
  assert.equal(messages.length,2);assert.equal(messages[1].message,'Crie a partir desta imagem.');assert.equal(messages[1].attachment_ids.length,1);
  assert.equal(uploads.length,1);assert.equal(uploads[0].name,'referencia.png');await page.getByAltText('Referência pronta para enviar').waitFor();
  failTasks=true;await page.goto(origin+'/#/agent');await page.getByRole('heading',{name:'O que vamos criar hoje?'}).waitFor();
  await page.getByLabel('Mensagem para o agente').fill('Este rascunho deve ser preservado.');await page.getByRole('button',{name:'Enviar mensagem',exact:true}).click();
  await page.getByText('Não foi possível abrir a conversa.').waitFor();
  await eventually(async()=>await page.getByLabel('Mensagem para o agente').inputValue()==='Este rascunho deve ser preservado.','A failed conversation load must preserve the prompt');
  assert.equal(messages.length,2);failTasks=false;
  enabled=false;await page.goto(origin+'/#/agent');await page.getByText('O novo estúdio ainda não está habilitado neste ambiente.').waitFor();
  assert.equal(await page.getByRole('button',{name:'Enviar mensagem',exact:true}).isDisabled(),true);assert.equal(overviewCalls,0);
  assert.deepEqual(errors,[]);
  console.log(JSON.stringify({status:'passed',directEntry:true,preservedDraft:true,referenceHandoff:true,unavailableVision:true,mobile:true,agentCalls:'mock HTTP only',screenshots:output}));
}finally{await browser?.close();vite.kill();await new Promise(resolve=>server.close(resolve));}
