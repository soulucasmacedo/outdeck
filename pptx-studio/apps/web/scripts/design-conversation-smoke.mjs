// Real controller, Rust core and WASM renderer; only authentication/model IO is mocked.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {spawn,spawnSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {mkdirSync,writeFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';
const web=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),root=path.resolve(web,'../../..');
const require=createRequire(import.meta.url),{runDesignAgentTurn}=require(path.join(root,'api/dist/services/design-agent.js'));
const binary=process.env.DESIGN_CORE_BIN??path.join(root,'design-core/target/debug',`design-core${process.platform==='win32'?'.exe':''}`);
process.env.DESIGN_CORE_BIN=binary;
const moduleName=process.env.DESIGN_PLAYWRIGHT_MODULE??'playwright';
const {chromium}=await import(path.isAbsolute(moduleName)?pathToFileURL(moduleName).href:moduleName);
const output=path.resolve(root,'tmp/design-conversation-qa');mkdirSync(output,{recursive:true});
const forceCpu=process.env.DESIGN_SMOKE_WEBGPU!=='1';
const core=request=>{const p=spawnSync(binary,[],{input:JSON.stringify(request),encoding:'utf8',windowsHide:true,maxBuffer:32*1024*1024});if(p.error)throw p.error;const r=JSON.parse(p.stdout);assert.equal(r.ok,true,JSON.stringify(r.error));return r;};
const id=randomUUID(),principal={kind:'user',id:randomUUID(),role:'member',email:'test@example.invalid',name:'QA'};
let document=core({action:'create',id,title:'Nova ideia'}).document;
document=core({action:'apply',document,base_version:0,transaction_id:randomUUID(),actor:'user',operations:[{op:'artboard.add',artboard:{id:'first-board',name:'Apresentação 1',frame:{x:0,y:0,w:1600,h:900},background:{type:'solid',color:[.96,.96,.93,1]}}}]}).document;
const task={id:randomUUID(),status:'running',context:{}},history=[],outcomes=[];
const state=receipt=>({document,receipt,canUndo:!!receipt,canRedo:false});
const titles=['OutDeck: ideias que ganham forma','Criar não precisa começar do zero','Um espaço para cada possibilidade','Do contexto ao design','Você decide os detalhes','Vamos dar forma à próxima ideia?'];
const layouts=['cover','split','cards','statement','steps','closing'];
const api=createServer(async(req,res)=>{
 try{
  const url=new URL(req.url,'http://localhost'),chunks=[];for await(const p of req)chunks.push(p);
  const input=chunks.length?JSON.parse(Buffer.concat(chunks)):{};
  const send=v=>{res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify(v));};
  if(url.pathname.endsWith('/studio/config'))return send({designStudioEnabled:true,families:[],media:{pexels:false}});
  if(url.pathname.endsWith('/overview'))return send({totals:{},recentJobs:[],recentPresentations:[]});
  if(/\/(projects|presentations)$/.test(url.pathname))return send({items:[],meta:{total:0}});
  if(url.pathname===`/api/v1/designs/${id}`)return send(state());
  if(url.pathname.endsWith('/agent/tasks'))return send({tasks:[],messages:[]});
  if(url.pathname.endsWith('/agent/messages')){
   res.writeHead(200,{'Content-Type':'text/event-stream','X-Accel-Buffering':'no'});
   const outcome=await runDesignAgentTurn({input,principal,state:state(),task,history,emit:(event,value)=>res.write(`event: ${event}\ndata: ${JSON.stringify(value)}\n\n`)},{
    checkpoint:async()=>{},
    mutate:async c=>{const r=core({action:'apply',document,base_version:c.base_version,transaction_id:c.operation_id,actor:c.actor,operations:c.operations,editable_node_ids:c.editable_node_ids});document=r.document;return state(r.receipt);},
    model:async(messages,kind)=>{
     if(kind==='generation')return{tools:[{name:'compose_deck',title:'Conheça o OutDeck',theme:'citrus',slides:titles.map((title,i)=>({layout:layouts[i],title,subtitle:'Converse, experimente e transforme ideias em apresentações e peças editáveis.',items:[{title:'Uma conversa com contexto',body:'Sua ideia orienta o conteúdo e a direção visual.'},{title:'Objetos de verdade',body:'Ajuste textos, formas e efeitos no canvas.'},{title:'Do seu jeito',body:'Exporte para apresentação, imagem ou documento.'}]}))}],done:true};
     const context=JSON.parse(messages.findLast(m=>m.role==='user').content);assert.equal(context.explicit_text_role,'title');
     return{tools:[{name:'edit_text',role:'title',text:'OutDeck: sua ideia merece um design à altura'}],done:true};
    },
   });
   outcomes.push(outcome);history.push({message:input.message,reply:outcome.reply});
   res.write(`event: done\ndata: ${JSON.stringify({status:outcome.status,task_id:task.id})}\n\n`);res.end();return;
  }
  res.writeHead(404);res.end('{}');
 }catch(error){console.error(error.message);if(!res.headersSent)res.writeHead(500);res.end('{}');}
});
await new Promise(r=>api.listen(0,'127.0.0.1',r));
const origin='http://127.0.0.1:5191';
const vite=spawn(process.execPath,[path.join(web,'node_modules/vite/bin/vite.js'),'--host','127.0.0.1','--port','5191','--strictPort'],{cwd:web,windowsHide:true,env:{...process.env,VITE_API_ORIGIN:`http://127.0.0.1:${api.address().port}`},stdio:'ignore'});
let browser,page;
try{
 for(let i=0;i<100;i++){if(await fetch(origin).then(r=>r.ok).catch(()=>false))break;await delay(100);}
 browser=await chromium.launch({headless:true,...(process.env.DESIGN_BROWSER_EXECUTABLE?{executablePath:process.env.DESIGN_BROWSER_EXECUTABLE}:{}),args:forceCpu?['--disable-webgpu']:[]});
 const context=await browser.newContext({viewport:{width:1600,height:1000}});
 const token=`eyJhbGciOiJIUzI1NiJ9.${Buffer.from(JSON.stringify({exp:Math.floor(Date.now()/1000)+3600,id:'qa'})).toString('base64url')}.synthetic`,record={id:'qa',nome:'Design QA',email:'qa@example.invalid',collectionName:'users_copylot'};
 await context.addInitScript(({token,record,forceCpu})=>{localStorage.setItem('pocketbase_auth',JSON.stringify({token,model:record}));if(forceCpu)Object.defineProperty(navigator,'gpu',{value:undefined,configurable:true});},{token,record,forceCpu});
 await context.route('**/api/collections/**/auth-refresh',r=>r.fulfill({json:{token,record}}));
 page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(`${origin}/#/design/${id}`);await page.getByLabel('Canvas de design',{exact:true}).waitFor();
 await page.getByLabel('Mensagem para o agente',{exact:true}).fill('preciso criar uma apresentação moderna com a proposta de apresentar o outdeck');
 await page.getByRole('button',{name:'Enviar mensagem',exact:true}).click();
 await page.getByText(/Criei 6 slides/).waitFor();assert.equal(document.artboards.length,6);
 if(!forceCpu)await page.locator('.design-canvas-status').getByText('WebGPU',{exact:true}).waitFor();
 assert.equal(await page.locator('.design-render-error').count(),0);
 await page.getByRole('button',{name:`Slide 1: ${titles[0]}`,exact:true}).waitFor();
 assert.equal(await page.getByRole('button',{name:`Slide 1: ${titles[0]}`,exact:true}).getAttribute('aria-current'),'page');
 assert.equal(await page.getByLabel('Título do design',{exact:true}).inputValue(),'Conheça o OutDeck');
 await page.screenshot({path:path.join(output,'composed-deck.png'),fullPage:true});
 await page.getByRole('button',{name:'Camadas',exact:true}).click();await page.getByRole('button',{name:'card-0',exact:true}).click();
 await page.getByRole('button',{name:'Agente',exact:true}).click();
 await page.getByLabel('Mensagem para o agente',{exact:true}).fill('mude o titulo não faz sentido');await page.getByRole('button',{name:'Enviar mensagem',exact:true}).click();
 await page.getByText(/O título agora é/).waitFor();
 const heading=Object.values(document.nodes).find(n=>n.artboard_id===document.artboards[0].id&&n.metadata.semantic_role==='title');
 assert.equal(heading.text.runs[0].text,'OutDeck: sua ideia merece um design à altura');
 const chat=await page.locator('.design-agent-panel').boundingBox(),canvas=await page.getByLabel('Canvas de design',{exact:true}).boundingBox();assert.ok(chat.x+chat.width<=canvas.x+1,'Chat must not cover the artboard');
 assert.ok(outcomes.every(o=>o.status==='completed'));assert.deepEqual(errors,[]);
 await page.screenshot({path:path.join(output,'edited-title.png'),fullPage:true});
 await page.setViewportSize({width:390,height:844});await page.locator('.design-inspector-shell').waitFor({state:'detached'});
 assert.ok(await page.getByLabel('Mensagem para o agente',{exact:true}).isVisible());
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Mobile layout must not overflow horizontally');
 await page.screenshot({path:path.join(output,'mobile.png'),fullPage:true});
 writeFileSync(path.join(output,'document.json'),JSON.stringify(document));
 console.log(JSON.stringify({status:'passed',slides:6,title_edit:true,chat_docked:true,focus_on_cover:true,provider_calls:0,output}));
}catch(error){if(page)await page.screenshot({path:path.join(output,'failure.png'),fullPage:true}).catch(()=>{});throw error;}
finally{await browser?.close();vite.kill();await new Promise(r=>api.close(r));}
