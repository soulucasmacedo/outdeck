// Real controller, Rust core and WASM renderer; only authentication/model IO is mocked.
// Regression for the explicitly selected legacy recipe adapter.
process.env.DESIGN_FREE_COMPOSITION='0';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {spawn,spawnSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {mkdirSync,writeFileSync,readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';
const web=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),root=path.resolve(web,'../../..');
const require=createRequire(import.meta.url),{runDesignAgentTurn}=require(path.join(root,'api/dist/services/design-agent.js'));
const {mockEditReview}=require(path.join(root,'api/tests/helpers/edit-review.cjs'));
const approval=process.env.DESIGN_SMOKE_APPROVAL==='1';
if(approval)process.env.DESIGN_ART_DIRECTION_APPROVAL='1';
const {referenceSchema}=require(path.join(root,'api/dist/services/reference-contract.js'));
const referenceExample=JSON.parse(readFileSync(path.join(root,'docs/references/reference.example.json'),'utf8'));
const references=[],briefingImages=[];let modelCalls=0,visionCalls=0,uploadCalls=0;
const binary=process.env.DESIGN_CORE_BIN??path.join(root,'design-core/target/debug',`design-core${process.platform==='win32'?'.exe':''}`);
process.env.DESIGN_CORE_BIN=binary;
const moduleName=process.env.DESIGN_PLAYWRIGHT_MODULE??'playwright';
const {chromium}=await import(path.isAbsolute(moduleName)?pathToFileURL(moduleName).href:moduleName);
const output=path.resolve(root,approval?'tmp/design-reference-qa':'tmp/design-conversation-qa');mkdirSync(output,{recursive:true});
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
  if(url.pathname.endsWith('/studio/config'))return send({designStudioEnabled:true,designReferencesEnabled:approval,families:[],media:{pexels:false}});
  if(url.pathname.endsWith('/me'))return send({id:principal.id,role:'admin',kind:'user'});
  if(url.pathname==='/api/v1/references/config')return send({ai:{configured:true,enabled:false,licenseAccepted:false,model:'vision-test',dailyCallLimit:10}});
  if(url.pathname==='/api/v1/references'){
   if(req.method==='POST'){const content=referenceSchema.parse(input.reference),ref={id:randomUUID(),title:content.title,revision:1,status:'draft',original:structuredClone(content),content,thumbnail_asset_id:null};references.push(ref);return send({reference:ref,duplicate:false});}
   return send({items:references.filter(r=>!url.searchParams.get('search')||JSON.stringify(r.content).toLowerCase().includes(url.searchParams.get('search').toLowerCase()))});
  }
  if(url.pathname.startsWith('/api/v1/references/')){const ref=references.find(r=>url.pathname.endsWith('/'+r.id));assert.ok(ref);if(req.method==='PUT'){assert.equal(input.revision,ref.revision);ref.content=referenceSchema.parse(input.content);ref.title=ref.content.title;ref.revision++;ref.status=input.status;return send({reference:ref});}return send({reference:ref,jobs:[]});}
  if(url.pathname.endsWith('/overview'))return send({totals:{},recentJobs:[],recentPresentations:[]});
  if(/\/(projects|presentations)$/.test(url.pathname))return send({items:[],meta:{total:0}});
  if(url.pathname===`/api/v1/designs/${id}`)return send(state());
  if(url.pathname.endsWith('/agent/tasks'))return send({tasks:history.length?[task]:[],messages:history,attachments:briefingImages.map(({data,...metadata})=>metadata),vision:{enabled:approval,licenseAccepted:approval}});
  if(url.pathname.endsWith('/agent/attachments')&&req.method==='POST'){
   uploadCalls++;const image={id:randomUUID(),name:input.name,mime:'image/png',size:68,data:Buffer.from(input.data_url.split(',')[1],'base64')};briefingImages.push(image);const {data,...metadata}=image;return send({attachment:metadata});
  }
  if(url.pathname.includes('/agent/attachments/')){const image=briefingImages.find(image=>url.pathname.endsWith('/'+image.id));assert.ok(image);res.writeHead(200,{'Content-Type':image.mime});res.end(image.data);return;}
  if(url.pathname.endsWith('/agent/messages')){
   res.writeHead(200,{'Content-Type':'text/event-stream','X-Accel-Buffering':'no'});
   const outcome=await runDesignAgentTurn({input,principal,state:state(),task,history,emit:(event,value)=>res.write(`event: ${event}\ndata: ${JSON.stringify(value)}\n\n`)},{
    checkpoint:async()=>{},
    visualReference:async imageId=>{visionCalls++;assert.ok(briefingImages.some(image=>image.id===imageId));return{id:imageId,name:'moodboard.png',summary:'Contraste editorial com acento azul.',palette:['#1144AA'],typography:'Títulos amplos.',layout:'Assimetria e respiro.',imagery:'Formas e recortes.',adaptation:'Adaptar o ritmo ao briefing.',uncertainties:[]};},
    references:async()=>approval?[{id:randomUUID(),revision:1,title:'Editorial autoral',concept:'Uma narrativa com hierarquia e respiro.'}]:[],
    verifyEdit:mockEditReview,
    mutate:async c=>{const r=core({action:'apply',document,base_version:c.base_version,transaction_id:c.operation_id,actor:c.actor,operations:c.operations,editable_node_ids:c.editable_node_ids});document=r.document;return state(r.receipt);},
    model:async(messages,kind)=>{
     modelCalls++;
     if(approval)assert.equal(JSON.parse(messages.findLast(m=>m.role==='user').content).visual_references[0].summary,'Contraste editorial com acento azul.');
     if(kind==='generation')return{tools:[{name:'compose_deck',title:'Conheça o OutDeck',theme:'citrus',direction:{concept:'Da conversa ao design com objetos editáveis.',typography:'Títulos amplos e apoio legível.',imagery:'Grafismos vetoriais com sobreposição de cartões.',rhythm:'Alternar destaque, conteúdo e fechamento.',palette:{paper:'#F4F4EC',ink:'#19302B',accent:'#D5F470',muted:'#728077',card:'#E6E9DE',alternate:'#C7D6F3'}},slides:titles.map((title,i)=>({layout:layouts[i],title,subtitle:'Converse, experimente e transforme ideias em apresentações e peças editáveis.',items:[{title:'Uma conversa com contexto',body:'Sua ideia orienta o conteúdo e a direção visual.'},{title:'Objetos de verdade',body:'Ajuste textos, formas e efeitos no canvas.'},{title:'Do seu jeito',body:'Exporte para apresentação, imagem ou documento.'}]}))}],done:true};
     const context=JSON.parse(messages.findLast(m=>m.role==='user').content);assert.equal(context.explicit_text_role,'title');
     return{tools:[{name:'edit_text',role:'title',text:'OutDeck: sua ideia merece um design à altura'}],done:true};
    },
   });
   outcomes.push(outcome);history.push({id:input.message_id,message:input.message,reply:outcome.reply,attachment_ids:input.attachment_ids??[]});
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
 if(approval){
  const file={name:'moodboard.png',mimeType:'image/png',buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l9sAAAAASUVORK5CYII=','base64')};
  await page.getByRole('button',{name:'Anexar referência visual',exact:true}).waitFor();
  const referenceInput=page.getByLabel('Imagens de referência',{exact:true});assert.equal(await referenceInput.evaluate(input=>input.multiple),true);
  await referenceInput.setInputFiles(file);await page.getByAltText('Referência pronta para enviar',{exact:true}).waitFor();assert.equal(visionCalls,0);assert.equal(uploadCalls,0);
  await page.getByRole('button',{name:'Remover referência moodboard.png',exact:true}).click();assert.equal(await page.getByAltText('Referência pronta para enviar',{exact:true}).count(),0);
  await referenceInput.setInputFiles(file);await page.getByAltText('Referência pronta para enviar',{exact:true}).waitFor();
  await page.screenshot({path:path.join(output,'chat-reference-attached.png'),fullPage:true});
  await page.setViewportSize({width:390,height:844});const attachmentSend=await page.getByRole('button',{name:'Enviar mensagem',exact:true}).boundingBox();assert.ok(attachmentSend.y>=0&&attachmentSend.y+attachmentSend.height<=844,'Attachment send button must remain visible on mobile');assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));await page.screenshot({path:path.join(output,'chat-reference-mobile.png'),fullPage:true});await page.setViewportSize({width:1600,height:1000});
 }
 await page.getByLabel('Mensagem para o agente',{exact:true}).fill('preciso criar uma apresentação moderna com a proposta de apresentar o outdeck');
 await page.getByRole('button',{name:'Enviar mensagem',exact:true}).click();
 if(approval){
  await page.getByRole('button',{name:'Aprovar e criar',exact:true}).waitFor();assert.equal(Object.keys(document.nodes).length,0);assert.equal(modelCalls,1);
  assert.equal(visionCalls,1);assert.equal(uploadCalls,1);await page.getByAltText('Referência: moodboard.png',{exact:true}).waitFor();
  const approveBox=await page.getByRole('button',{name:'Aprovar e criar',exact:true}).boundingBox();assert.ok(approveBox.y+approveBox.height<=1000,'Approval must be visible without scrolling the chat');
  await page.screenshot({path:path.join(output,'proposal.png'),fullPage:true});
  await page.setViewportSize({width:390,height:844});const mobileApprove=await page.getByRole('button',{name:'Aprovar e criar',exact:true}).boundingBox();assert.ok(mobileApprove.y+mobileApprove.height<=844,'Approval must be visible on mobile');await page.screenshot({path:path.join(output,'proposal-mobile.png'),fullPage:true});await page.setViewportSize({width:1600,height:1000});
  await page.reload();await page.getByRole('button',{name:'Aprovar e criar',exact:true}).waitFor();assert.equal(Object.keys(document.nodes).length,0);await page.getByAltText('Referência: moodboard.png',{exact:true}).waitFor();assert.equal(visionCalls,1);
  await page.getByRole('button',{name:'Aprovar e criar',exact:true}).click();
 }
 await page.getByText(/Criei 6 slides/).waitFor();assert.equal(document.artboards.length,6);
 assert.equal(modelCalls,1,'Approval must not call a model again');
 if(!forceCpu)await page.locator('.design-canvas-status').getByText('WebGPU',{exact:true}).waitFor();
 assert.equal(await page.locator('.design-render-error').count(),0);
 await page.getByRole('button',{name:`Slide 1: ${titles[0]}`,exact:true}).waitFor();
 assert.equal(await page.getByRole('button',{name:`Slide 1: ${titles[0]}`,exact:true}).getAttribute('aria-current'),'page');
 assert.equal(await page.getByLabel('Título do design',{exact:true}).inputValue(),'Conheça o OutDeck');
 await page.screenshot({path:path.join(output,'composed-deck.png'),fullPage:true});
 await page.getByRole('button',{name:'Camadas',exact:true}).click();await page.getByRole('button',{name:'visual-main',exact:true}).click();
 await page.getByRole('button',{name:'Agente',exact:true}).click();
 await page.getByLabel('Mensagem para o agente',{exact:true}).fill('mude o titulo não faz sentido');await page.getByRole('button',{name:'Enviar mensagem',exact:true}).click();
 await page.getByText(/O título agora é/).waitFor();
 const heading=Object.values(document.nodes).find(n=>n.artboard_id===document.artboards[0].id&&n.metadata.semantic_role==='title');
 assert.equal(heading.text.runs[0].text,'OutDeck: sua ideia merece um design à altura');
 const chat=await page.locator('.design-agent-panel').boundingBox(),canvas=await page.getByLabel('Canvas de design',{exact:true}).boundingBox();assert.ok(chat.x+chat.width<=canvas.x+1,'Chat must not cover the artboard');
 assert.ok(outcomes.every(o=>o.status==='completed'||(approval&&o.status==='waiting')));assert.deepEqual(errors,[]);
 await page.screenshot({path:path.join(output,'edited-title.png'),fullPage:true});
 await page.setViewportSize({width:390,height:844});await page.locator('.design-inspector-shell').waitFor({state:'detached'});
 assert.ok(await page.getByLabel('Mensagem para o agente',{exact:true}).isVisible());
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Mobile layout must not overflow horizontally');
 await page.screenshot({path:path.join(output,'mobile.png'),fullPage:true});
 if(approval){
  await page.setViewportSize({width:1600,height:1000});await page.goto(`${origin}/#/references`);await page.getByRole('button',{name:'Nova referência',exact:true}).waitFor();
  await page.getByRole('button',{name:'Nova referência',exact:true}).click();await page.getByLabel('JSON da referência',{exact:true}).fill(JSON.stringify(referenceExample));
  await page.getByRole('button',{name:'Salvar rascunho',exact:true}).click();await page.getByText('Referência salva.',{exact:true}).waitFor();
  await page.getByRole('button',{name:'Aprovar para o acervo',exact:true}).click();await page.getByText('Referência aprovada e disponível para o agente.',{exact:true}).waitFor();
  assert.equal(references.length,1);assert.equal(references[0].status,'published');assert.deepEqual(references[0].original,referenceExample);assert.equal(await page.getByRole('button',{name:'Analisar imagem',exact:true}).isDisabled(),true);
  await page.evaluate(()=>{for(const selector of ['.main','.content']){const e=document.querySelector(selector);if(e)e.scrollTop=0;}});
  await page.screenshot({path:path.join(output,'reference-library.png'),fullPage:true});
  await page.setViewportSize({width:390,height:844});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Reference dashboard must fit mobile');await page.screenshot({path:path.join(output,'reference-library-mobile.png'),fullPage:true});
  assert.equal(modelCalls,2,'The manual library must consume no model calls');assert.equal(visionCalls,1,'Follow-up edits must reuse visual context');assert.deepEqual(errors,[]);
 }
 writeFileSync(path.join(output,'document.json'),JSON.stringify(document));
 console.log(JSON.stringify({status:'passed',slides:6,title_edit:true,chat_docked:true,focus_on_cover:true,approval,manual_reference_library:approval,provider_calls:0,output}));
}catch(error){if(page)await page.screenshot({path:path.join(output,'failure.png'),fullPage:true}).catch(()=>{});throw error;}
finally{await browser?.close();vite.kill();await new Promise(r=>api.close(r));}
