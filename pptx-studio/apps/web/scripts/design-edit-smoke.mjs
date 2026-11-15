// Real controller, native JSON core, PNG exporter and browser renderer.
// Model decisions and semantic Vision verdicts are simulated. No AI requests.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {spawn} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {mkdirSync,mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {createRequire} from 'node:module';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';
const web=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),root=path.resolve(web,'../../..'),require=createRequire(import.meta.url);
process.env.OUTDECK_STORAGE_ROOT??=mkdtempSync(path.join(tmpdir(),'outdeck-edit-browser-'));
const {designCore}=require(path.join(root,'api/dist/services/design-core.js')),{runDesignAgentTurn}=require(path.join(root,'api/dist/services/design-agent.js'));
const {captureDesignArtboard}=require(path.join(root,'api/dist/services/design-capture.js')),{comparisonCapture}=require(path.join(root,'api/dist/services/design-edit-vision.js'));
const {editBoardHash,publicEditTask}=require(path.join(root,'api/dist/services/design-edit-contract.js'));
const moduleName=process.env.DESIGN_PLAYWRIGHT_MODULE??'playwright',{chromium}=await import(path.isAbsolute(moduleName)?pathToFileURL(moduleName).href:moduleName);
const output=path.join(root,'tmp/design-edit-qa');mkdirSync(output,{recursive:true});
const id=randomUUID(),principal={kind:'user',id:randomUUID(),role:'member',email:'qa@test.invalid',name:'QA'};
let document=(await designCore({action:'create',id,title:'Eight-page verified edit'})).document;
document=(await designCore({action:'apply',document,base_version:0,transaction_id:randomUUID(),actor:'user',operations:Array.from({length:8},(_,i)=>({op:'artboard.add',artboard:{id:'b'+i,name:'Página '+(i+1),frame:{x:i*380,y:0,w:320,h:400},background:{type:'solid',color:[.98,.96,.93,1]}}}))})).document;
const task={id:randomUUID(),status:'running',context:{}},history=[],proofs=new Map(),outcomes=[];let modelCalls=0,reviewCalls=0,mutations=0;
const svg='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 50"><path d="M5 25 Q50 -10 95 25 Q50 60 5 25Z" fill="none" stroke="#692F49" stroke-width="2"/><circle cx="50" cy="25" r="12" fill="#692F49"/></svg>';
const state=receipt=>({document,receipt,canUndo:!!mutations,canRedo:false});
const api=createServer(async(req,res)=>{
 try{
  const url=new URL(req.url,'http://localhost'),chunks=[];for await(const part of req)chunks.push(part);
  const input=chunks.length?JSON.parse(Buffer.concat(chunks)):{};
  const send=value=>{res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify(value));};
  if(url.pathname.endsWith('/studio/config'))return send({designStudioEnabled:true,designReferencesEnabled:false,families:[],media:{pexels:false}});
  if(url.pathname.endsWith('/me'))return send({id:principal.id,role:'admin',kind:'user'});
  if(url.pathname.endsWith('/overview'))return send({totals:{},recentJobs:[],recentPresentations:[]});
  if(/\/(projects|presentations)$/.test(url.pathname))return send({items:[],meta:{total:0}});
  if(url.pathname===`/api/v1/designs/${id}`)return send(state());
  if(url.pathname.endsWith('/agent/tasks'))return send({tasks:history.length?[publicEditTask(task)]:[],messages:history,attachments:[],vision:{enabled:false}});
  if(url.pathname.includes('/exports/')){assert.ok(req.headers.authorization);const proof=proofs.get(url.pathname.split('/').at(-1));assert.ok(proof);res.writeHead(200,{'Content-Type':'image/png'});res.end(proof);return;}
  if(url.pathname.endsWith('/agent/messages')){
   res.writeHead(200,{'Content-Type':'text/event-stream'});
   const outcome=await runDesignAgentTurn({input,principal,state:state(),task,history,emit:(event,value)=>res.write(`event: ${event}\ndata: ${JSON.stringify(value)}\n\n`)},{checkpoint:async()=>{},readCurrent:async()=>state(),
    mutate:async change=>{mutations++;const result=await designCore({action:'apply',document,base_version:change.base_version,transaction_id:change.operation_id,actor:change.actor,editable_node_ids:change.editable_node_ids,operations:change.operations});document=result.document;return state(result.receipt);},
    verifyEdit:async(contract,current,target)=>{reviewCalls++;const before=await captureDesignArtboard(contract.baseline,target.artboard_id),after=await captureDesignArtboard(current,target.artboard_id),comparison=await comparisonCapture(before,after);assert.ok(comparison.changed_pixels>100);const artifact={id:randomUUID(),message_id:input.message_id,filename:'proof.png',format:'png',source_version:current.version,bytes:after.data.length,expires_at:new Date(Date.now()+3600000).toISOString(),warnings:[]};proofs.set(artifact.id,after.data);return{before_hash:editBoardHash(contract.baseline,target.artboard_id),after_hash:editBoardHash(current,target.artboard_id),before_pixels:before.sha256,after_pixels:after.sha256,changed_pixels:comparison.changed_pixels,review:{verdict:'pass',change_visible:true,request_satisfied:true,text_readable:true,composition_ok:true,summary:'Parecer simulado: o novo olho aparece na captura.',issues:[]},preview:{artboard_id:target.artboard_id,title:target.name,width:after.width,height:after.height,artifact}};},
    model:async messages=>{modelCalls++;const context=JSON.parse(messages.at(-1).content);assert.equal(context.edit_contract.total,8);const ids=modelCalls===1?['b0']:context.allowed_artboard_ids;assert.ok(modelCalls===1||!ids.includes('b0'));return{tools:[{name:'use_svg_batch',items:ids.map(artboard_id=>({artboard_id,svg,frame:{x:80,y:160,w:160,h:80}}))}],done:true};}
   });
   outcomes.push(outcome);task.status=outcome.status;history.push({id:input.message_id,task_id:task.id,message:input.message,reply:outcome.reply,status:outcome.status==='waiting'?'partial':'completed',receipts:outcome.receipts});res.write(`event: done\ndata: ${JSON.stringify({status:outcome.status,task_id:task.id})}\n\n`);res.end();return;
  }
  res.writeHead(404);res.end('{}');
 }catch(error){console.error(error);if(!res.headersSent)res.writeHead(500);res.end('{}');}
});
await new Promise(resolve=>api.listen(0,'127.0.0.1',resolve));
const origin='http://127.0.0.1:5194';process.env.DESIGN_AGENT_MAX_MODEL_CALLS_PER_TURN='1';
const vite=spawn(process.execPath,[path.join(web,'node_modules/vite/bin/vite.js'),'--host','127.0.0.1','--port','5194','--strictPort'],{cwd:web,windowsHide:true,env:{...process.env,VITE_API_ORIGIN:`http://127.0.0.1:${api.address().port}`},stdio:'ignore'});
let browser;
try{
 for(let i=0;i<100;i++){if(await fetch(origin).then(r=>r.ok).catch(()=>false))break;await delay(100);}
 browser=await chromium.launch({headless:true,...(process.env.DESIGN_BROWSER_EXECUTABLE?{executablePath:process.env.DESIGN_BROWSER_EXECUTABLE}:{}),args:['--disable-webgpu']});
 const context=await browser.newContext({viewport:{width:1600,height:1000}}),token=`eyJhbGciOiJIUzI1NiJ9.${Buffer.from(JSON.stringify({exp:Math.floor(Date.now()/1000)+3600,id:'qa'})).toString('base64url')}.synthetic`,record={id:'qa',nome:'QA',email:'qa@test.invalid',collectionName:'users_copylot'};
 await context.addInitScript(({token,record})=>{localStorage.setItem('pocketbase_auth',JSON.stringify({token,model:record}));Object.defineProperty(navigator,'gpu',{value:undefined,configurable:true});},{token,record});
 await context.route('**/api/collections/**/auth-refresh',route=>route.fulfill({json:{token,record}}));
 const page=await context.newPage(),errors=[];page.on('pageerror',error=>errors.push(error.message));
 await page.goto(`${origin}/#/design/${id}`);await page.getByLabel('Canvas de design',{exact:true}).waitFor();
 await page.getByLabel('Mensagem para o agente',{exact:true}).fill('Dentro de todos os slides coloque mais vetores de olhos e blefaroplastia.');await page.getByRole('button',{name:'Enviar mensagem',exact:true}).click();
 const report=page.getByRole('region',{name:'Verificação da edição',exact:true});await report.getByRole('heading',{name:'1 de 8 páginas verificadas',exact:true}).waitFor();
 assert.equal(outcomes[0].status,'waiting');assert.equal(modelCalls,1);assert.equal(reviewCalls,1);
 await report.getByText('Conferir capturas e pendências',{exact:true}).click();await report.getByAltText('Prévia da composição: Página 1',{exact:true}).waitFor();await page.screenshot({path:path.join(output,'partial-1-of-8.png'),fullPage:true});
 await page.reload();await report.getByRole('heading',{name:'1 de 8 páginas verificadas',exact:true}).waitFor();assert.equal(modelCalls,1);
 await report.getByRole('button',{name:'Concluir páginas pendentes',exact:true}).click();await report.getByRole('heading',{name:'8 de 8 páginas verificadas',exact:true}).waitFor();assert.equal(outcomes[1].status,'completed');assert.equal(modelCalls,2);assert.equal(reviewCalls,8);assert.equal(mutations,2);
 await report.getByText('Conferir capturas e pendências',{exact:true}).click();await report.getByAltText('Prévia da composição: Página 8',{exact:true}).waitFor();await page.screenshot({path:path.join(output,'verified-8-of-8.png'),fullPage:true});
 await page.setViewportSize({width:390,height:844});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));await page.screenshot({path:path.join(output,'verified-mobile.png'),fullPage:true});
 await page.reload();await report.getByRole('heading',{name:'8 de 8 páginas verificadas',exact:true}).waitFor();assert.equal(modelCalls,2);assert.equal(errors.length,0,errors.join('\n'));
 console.log(JSON.stringify({ok:true,model:'simulated',vision:'simulated',real_captures:16,verified_pages:8,transactions:mutations,output}));
}finally{await browser?.close();vite.kill();await new Promise(resolve=>api.close(resolve));}
