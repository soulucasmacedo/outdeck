// Real controller, fonts, SVG/Chart.js assets, Rust core/exporter and WASM renderer.
// Only model responses, identity and database persistence are replaced by local fixtures.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {spawn} from 'node:child_process';
import {randomUUID,createHash} from 'node:crypto';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';
const web=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),root=path.resolve(web,'../../..'),require=createRequire(path.join(root,'api/package.json'));
const Fastify=require('fastify'),{designCore}=require(path.join(root,'api/dist/services/design-core.js'));
const {runDesignAgentTurn}=require(path.join(root,'api/dist/services/design-agent.js'));
const {createDesignExportRoutes}=require(path.join(root,'api/dist/routes/design-exports.js'));
const {designLibraryRoutes}=require(path.join(root,'api/dist/routes/design-library.js'));
const {readDesignArtifact}=require(path.join(root,'api/dist/services/design-delivery.js'));
const {createProposalPreviews}=require(path.join(root,'api/dist/services/design-proposal-preview.js'));
const {searchDesignFonts}=require(path.join(root,'api/dist/services/design-fonts.js'));
const {chromium}=await import(pathToFileURL(process.env.DESIGN_PLAYWRIGHT_MODULE??path.join(root,'tmp/free-design-browser/node_modules/playwright/index.mjs')).href);
const output=path.join(root,'tmp/free-design-qa');await mkdir(output,{recursive:true});
Object.assign(process.env,{DESIGN_STUDIO_ENABLED:'1',DESIGN_FREE_COMPOSITION:'1',DESIGN_ART_DIRECTION_APPROVAL:'1',OUTDECK_STORAGE_ROOT:path.join(output,'storage')});
const id=randomUUID(),principal={id:randomUUID(),kind:'user',role:'member',name:'QA',email:'offline@example.invalid'};
let document=(await designCore({action:'create',id,title:'Livre'})).document;
document=(await designCore({action:'apply',document,base_version:0,transaction_id:randomUUID(),actor:'user',operations:[{op:'artboard.add',artboard:{id:'blank',name:'Nova arte',frame:{x:0,y:0,w:900,h:1200}}}]})).document;
const task={id:randomUUID(),status:'running',context:{}},history=[],events=[];let modelCalls=0;
const state=()=>({document,canUndo:document.version>1,canRedo:false});
const family=searchDesignFonts('Space Grotesk')[0],variant=family.variants.find(v=>v.weight===700&&v.style==='normal'),font='font:'+variant.id;
const palette={paper:'#F5F0E4',ink:'#17392D',accent:'#C8FF64',muted:'#607166',card:'#E2E9D8',alternate:'#CEC5FF'};
const direction={concept:'Uma ideia ganha espaço: tipografia editorial, órbitas e contrastes.',typography:'Space Grotesk em peso real, com hierarquia ampla e apoio curto.',imagery:'Formas nativas e uma órbita SVG com gradiente; dados em Chart.js.',rhythm:'Cartaz vertical expressivo e uma peça horizontal dedicada aos dados.',palette,font_id:font};
function scene(){
 const svg=Object.values(document.assets).find(a=>a.media_type==='image/svg+xml'),chart=Object.values(document.assets).find(a=>a.metadata?.chartjs_spec);
 assert.ok(svg&&chart,'Registered resources must exist before planning');
 return {name:'compose_scene',title:'Ideias fora da caixa',direction,artboards:[
  {name:'Dê forma à próxima ideia',width:900,height:1200,background:palette.paper,nodes:[
   {id:'orbit',kind:'ellipse',box:[510,100,270,270],fill:palette.alternate},
   {id:'orbital-svg',kind:'image',box:[500,80,300,300],asset_id:svg.id,fit:'contain'},
   {id:'brand',kind:'text',box:[64,62,360,45],text:'OUTDECK / SEM LIMITES',size:20,color:palette.ink},
   {id:'title',kind:'text',box:[64,220,760,370],text:'Dê forma\nà próxima\nideia.',size:98,color:palette.ink,role:'title',text_style:{line_height:1}},
   {id:'tag',kind:'rect',box:[64,662,590,82],fill:palette.accent,radius:41,rotation:-3},
   {id:'tag-text',kind:'text',box:[90,682,540,50],text:'Uma conversa. Muitas possibilidades.',size:25,color:palette.ink},
   {id:'wave',kind:'path',box:[64,800,760,110],fill:palette.ink,commands:[{op:'move',x:0,y:80},{op:'cubic',x1:220,y1:-70,x2:500,y2:190,x:760,y:20},{op:'line',x:760,y:65},{op:'cubic',x1:500,y1:240,x2:220,y2:-20,x:0,y:125},{op:'close'}]},
   {id:'footer',kind:'text',box:[64,990,700,110],text:'Do cartaz à apresentação.\nObjetos editáveis, no seu formato.',size:28,color:palette.ink,role:'body'},
  ]},
  {name:'Possibilidades em números',width:1200,height:675,background:palette.ink,nodes:[
   {id:'heading',kind:'text',box:[48,42,1080,80],text:'Sua ideia pode ir além.',size:55,color:palette.paper,role:'title'},
   {id:'chart-bg',kind:'rect',box:[48,152,720,440],fill:palette.paper,radius:28},
   {id:'chart',kind:'image',box:[72,170,672,404],asset_id:chart.id,fit:'contain'},
   {id:'number',kind:'text',box:[825,180,320,130],text:'300',size:112,color:palette.accent},
   {id:'description',kind:'text',box:[825,330,300,170],text:'combinações\npara começar.\nCores livres para ir além.',size:28,color:palette.paper},
  ]},
 ]};
}
const api=Fastify();api.addHook('preHandler',async request=>{request.principal=principal;});
await api.register(createDesignExportRoutes({read:async()=>state()}),{prefix:'/api/v1'});
await api.register(designLibraryRoutes,{prefix:'/api/v1'});
api.get('/api/v1/studio/config',async()=>({designStudioEnabled:true,families:[],media:{pexels:false}}));
api.get('/api/v1/me',async()=>principal);
api.get('/api/v1/designs/:id',async()=>state());
api.get('/api/v1/designs/:id/agent/tasks',async()=>({tasks:history.length?[task]:[],messages:history}));
api.get('/api/v1/media/assets/:id',async(request,reply)=>{
 const asset=Object.values(document.assets).find(a=>a.uri===`/api/v1/media/assets/${request.params.id}`);assert.ok(asset);
 const extension=asset.media_type==='image/svg+xml'?'svg':'png';return reply.type(asset.media_type).send(await readFile(path.join(process.env.OUTDECK_STORAGE_ROOT,'assets',request.params.id+'.'+extension)));
});
api.get('/api/v1/designs/:id/exports/:artifactId',async(request,reply)=>{const {item,data}=await readDesignArtifact(id,principal.id,request.params.artifactId);return reply.type(item.mime).header('Content-Disposition',`attachment; filename="${item.filename}"`).send(data);});
api.post('/api/v1/designs/:id/agent/messages',async(request,reply)=>{
 reply.hijack();reply.raw.writeHead(200,{'Content-Type':'text/event-stream'});
 const emit=(event,value)=>{events.push({event,value});reply.raw.write(`event: ${event}\ndata: ${JSON.stringify(value)}\n\n`);};
 const result=await runDesignAgentTurn({input:request.body,principal,state:state(),task,history,emit},{
  checkpoint:async()=>{},
  previewProposal:(preview,boards,signal)=>createProposalPreviews(preview,principal.id,request.body.message_id,boards,signal),
  mutate:async change=>{const applied=await designCore({action:'apply',document,base_version:change.base_version,transaction_id:change.operation_id,actor:'agent',operations:change.operations,editable_node_ids:change.editable_node_ids});document=applied.document;return {...state(),receipt:applied.receipt};},
  exportDesign:async body=>{const response=await api.inject({method:'POST',url:`/api/v1/designs/${id}/export`,payload:body});assert.equal(response.statusCode,200,response.body);return {data:response.rawPayload,receipt:response.headers['x-outdeck-export-receipt']};},
  model:async()=>{
   modelCalls++;if(modelCalls===1)return {done:false,tools:[
    {name:'register_font',variant_id:variant.id},
    {name:'use_svg',svg:'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 240"><defs><linearGradient id="a"><stop stop-color="#A2F15E"/><stop offset="1" stop-color="#8564E8"/></linearGradient></defs><circle cx="120" cy="120" r="92" fill="none" stroke="url(#a)" stroke-width="18"/><circle cx="205" cy="85" r="24" fill="#17392D"/></svg>'},
    {name:'create_chartjs',synthetic:true,spec:{type:'bar',title:'Ideias em movimento',labels:['Explorar','Criar','Transformar'],series:[{label:'Possibilidades',values:[32,68,95],color:'#17392D'}],font_id:font,width:1000,height:600,border_radius:18,background:palette.paper}},
   ]};
   assert.equal(modelCalls,2,'Approval, literal edit and exports must not use another model request');return {done:true,tools:[scene()]};
  },
 });
 task.status=result.status;history.push({id:request.body.message_id,message:request.body.message,reply:result.reply});emit('done',{task_id:task.id,status:result.status});reply.raw.end();
});
await api.listen({host:'127.0.0.1',port:0});
const origin='http://127.0.0.1:5193',vite=spawn(process.execPath,[path.join(web,'node_modules/vite/bin/vite.js'),'--host','127.0.0.1','--port','5193','--strictPort'],{cwd:web,windowsHide:true,env:{...process.env,VITE_API_ORIGIN:`http://127.0.0.1:${api.server.address().port}`},stdio:'ignore'});
let browser,page;
try{
 for(let i=0;i<100;i++){if(await fetch(origin).then(r=>r.ok).catch(()=>false))break;await delay(100);}
 browser=await chromium.launch({headless:true,...(process.env.DESIGN_BROWSER_EXECUTABLE?{executablePath:process.env.DESIGN_BROWSER_EXECUTABLE}:{}),args:['--disable-webgpu']});
 const context=await browser.newContext({viewport:{width:1600,height:1000}}),token=`eyJhbGciOiJIUzI1NiJ9.${Buffer.from(JSON.stringify({exp:Math.floor(Date.now()/1000)+3600,id:'qa'})).toString('base64url')}.synthetic`,record={id:'qa',nome:'QA',collectionName:'users_copylot'};
 await context.addInitScript(({token,record})=>{localStorage.setItem('pocketbase_auth',JSON.stringify({token,model:record}));Object.defineProperty(navigator,'gpu',{value:undefined,configurable:true});},{token,record});
 await context.route('**/api/collections/**/auth-refresh',r=>r.fulfill({json:{token,record}}));
 page=await context.newPage();const errors=[],resourceFailures=[];page.on('pageerror',e=>errors.push(e.message));page.on('response',r=>{if(r.url().includes('/api/v1/design/fonts/')&&r.status()!==200)resourceFailures.push(r.url());});
 await page.goto(`${origin}/#/design/${id}`);await page.getByLabel('Canvas de design',{exact:true}).waitFor();
 const send=async text=>{await page.getByLabel('Mensagem para o agente',{exact:true}).fill(text);await page.getByRole('button',{name:'Enviar mensagem',exact:true}).click();};
 await send('Crie 2 artes sobre OutDeck: 900x1200 px e 1200x675 px. Invente valores fictícios apenas para exemplificar o gráfico.');
 await page.getByRole('button',{name:'Aprovar e criar',exact:true}).waitFor();assert.equal(Object.keys(document.nodes).length,0);assert.equal(modelCalls,2);
 await page.getByRole('region',{name:'Revisar composições propostas'}).waitFor();
 const proposalImages=structuredClone(task.context.proposal.previews);
 const proof=page.getByRole('button',{name:'Ampliar prévia: Dê forma à próxima ideia',exact:true});await proof.waitFor();await proof.click();await page.getByRole('dialog',{name:'Prévia: Dê forma à próxima ideia',exact:true}).waitFor();await page.screenshot({path:path.join(output,'proposal-proof.png'),fullPage:true});await page.getByRole('button',{name:'Fechar',exact:true}).click();
 await page.reload();await page.getByRole('button',{name:'Ampliar prévia: Dê forma à próxima ideia',exact:true}).waitFor();assert.equal(modelCalls,2);
 await page.setViewportSize({width:390,height:844});await page.getByRole('button',{name:'Ampliar prévia: Dê forma à próxima ideia',exact:true}).click();await page.getByRole('dialog',{name:'Prévia: Dê forma à próxima ideia',exact:true}).waitFor();assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));await page.screenshot({path:path.join(output,'proposal-proof-mobile.png'),fullPage:true});await page.getByRole('button',{name:'Fechar',exact:true}).click();await page.setViewportSize({width:1600,height:1000});await page.getByRole('button',{name:'Aprovar e criar',exact:true}).click();
 await page.getByText(/Criei 2 arte/).waitFor();assert.equal(document.artboards.length,2);assert.ok(document.artboards.every(b=>b.metadata.generation_complete));assert.equal(modelCalls,2);
 await delay(500);assert.equal(await page.locator('.design-render-error').count(),0);assert.deepEqual(resourceFailures,[]);
 await page.screenshot({path:path.join(output,'free-poster.png'),fullPage:true});
 await send('mude o título para "Dê espaço à sua ideia."');await page.getByText(/O título agora é/).waitFor();assert.equal(modelCalls,2);
 await send('Exporte a apresentação inteira em PDF');await page.getByRole('button',{name:'Baixar PDF',exact:true}).waitFor();
 const downloaded=page.waitForEvent('download');await page.getByRole('button',{name:'Baixar PDF',exact:true}).click();const pdf=await downloaded;await pdf.saveAs(path.join(output,'chat.pdf'));
 assert.equal((await readFile(path.join(output,'chat.pdf'))).subarray(0,4).toString(),'%PDF');
 await page.reload();await page.getByRole('button',{name:'Baixar PDF',exact:true}).waitFor();
 await send('Exporte todas as páginas em PNG');await page.getByRole('button',{name:'Baixar ZIP',exact:true}).waitFor();assert.equal(modelCalls,2);
 await page.screenshot({path:path.join(output,'chat-downloads.png'),fullPage:true});
 const exports=[];
 for(const format of ['png','jpeg','webp','svg','pdf','pptx','outdeck']){
  const response=await api.inject({method:'POST',url:`/api/v1/designs/${id}/export`,payload:{format,source_version:document.version,...(format==='outdeck'?{}:{artboard_ids:['blank']})}});assert.equal(response.statusCode,200,`${format}: ${response.body.slice(0,200)}`);
  const receipt=JSON.parse(Buffer.from(response.headers['x-outdeck-export-receipt'],'base64url'));assert.equal(receipt.sha256,createHash('sha256').update(response.rawPayload).digest('hex'));await writeFile(path.join(output,'native.'+format),response.rawPayload);exports.push({format,bytes:response.rawPayload.length,fidelity:receipt.fidelity,warnings:receipt.warning_count});
 }
 task.context.proposal.status='discarded';task.context.creative_draft={title:'Rascunho para explorar',previews:proposalImages,issues:[{code:'COMPOSITION_VISIBLE_OVERLAP_MISSING',message:'A relação visual ainda precisa de ajuste.'}]};
 await page.reload();await page.getByRole('region',{name:'Rascunho em revisão'}).waitFor();assert.equal(await page.getByRole('button',{name:'Aprovar e criar',exact:true}).count(),0);await page.getByText('A imagem e o título ainda não se cruzam como a direção propõe.').waitFor();assert.equal(modelCalls,2);
 assert.deepEqual(errors,[]);assert.ok(events.some(e=>e.event==='activity'&&e.value.phase==='review'));
 await page.setViewportSize({width:390,height:844});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));await page.screenshot({path:path.join(output,'mobile.png'),fullPage:true});
 const report={status:'passed',provider_calls:0,mocked_model_responses:modelCalls,artboards:document.artboards.map(b=>({width:b.frame.w,height:b.frame.h})),objects:Object.keys(document.nodes).length,font:family.family,verified_exports:exports,chat_downloads:task.context.artifacts.length,output};await writeFile(path.join(output,'report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));
}catch(error){await writeFile(path.join(output,'failure.json'),JSON.stringify({error:String(error),history,document,events},null,2));if(page)await page.screenshot({path:path.join(output,'failure.png'),fullPage:true}).catch(()=>{});throw error;}
finally{await browser?.close();vite.kill();await api.close();}
