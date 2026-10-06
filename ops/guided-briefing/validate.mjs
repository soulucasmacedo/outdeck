import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import assert from 'node:assert/strict';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createRequire} from 'node:module';
import {chromium} from 'playwright-core';
import AxeBuilder from '@axe-core/playwright';
import {applyPalette,paletteText} from '../../shared/palette.mjs';
import {resolveColorHierarchy} from '../../shared/color-hierarchy.mjs';

const here=path.dirname(fileURLToPath(import.meta.url)),root=path.resolve(here,'../..'),out=path.join(here,'artifacts');
fs.mkdirSync(out,{recursive:true});
const require=createRequire(path.join(root,'pptx-studio/apps/web/package.json')),ts=require('typescript');
for(const file of ['briefing','studio']){const source=fs.readFileSync(path.join(root,'pptx-studio/apps/web/src',file+'.ts'),'utf8');const js=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ES2022}}).outputText.replace("from './briefing'","from './briefing.mjs'");fs.writeFileSync(path.join(out,file+'.mjs'),js);}
const {newBrief,promptFromBrief,generationErrorMessage}=await import(pathToFileURL(path.join(out,'studio.mjs')));
const {validateBrief,purposeChoices}=await import(pathToFileURL(path.join(out,'briefing.mjs')));
const {GeneratePresentationBodySchema}=await import(pathToFileURL(path.join(root,'api/dist/schemas/job.js')));
const config={pipeline:'reference-v5',defaultFamily:'auto',selectionMode:'agent',limits:{minSlides:3,maxSlides:20,maxAssets:8,maxUploadBytes:12582912},media:{pexels:true,textures:true},families:[]};
const palette={background:'F4EDE2',ink:'382824',primary:'7A3444',secondary:'A96D58'},paletteDraft=Object.fromEntries(Object.entries(palette).map(([k,v])=>[k,'#'+v]));
const questionnaire={presentationType:'proposal',audienceKnowledge:'mixed',deliveryContext:'hybrid',contentStatus:'proposal',duration:'De 5 a 10 minutos',audienceQuestions:'Qual o custo e o prazo?',mustInclude:'Escopo e revisão humana',avoid:'Promessas de economia',successCriteria:'Aprovação de um piloto',brandName:'Estúdio Aurora',imageDirection:'Bastidores do estúdio; evitar executivos.'};
const validBrief=newBrief({title:'Um piloto para criar com clareza',objective:'Apresentar a proposta de um piloto.',audience:'Gestores de uma equipe criativa.',keyMessage:'Começar pequeno e validar o processo.',callToAction:'Aprovar o piloto.',questionnaire,sourceMaterial:'A proposta prevê briefing, produção e revisão humana.',themeConfig:{brand_palette:palette}});
let checks=0;const record=(label,fn)=>{fn();checks++;};
record('brief válido',()=>assert.equal(validateBrief(validBrief,config,'new','Validação guiada',paletteDraft).length,0));
for(const field of ['title','objective','audience','keyMessage','callToAction'])record('espaços '+field,()=>assert.ok(validateBrief({...validBrief,[field]:'   '},config,'new','Teste',paletteDraft).some(i=>i.field===field)));
for(const slideCount of [NaN,0,2,21,4.5])record('slides '+slideCount,()=>assert.ok(validateBrief({...validBrief,slideCount},config,'new','Teste',paletteDraft).some(i=>i.field==='slideCount')));
record('cor inválida',()=>assert.ok(validateBrief(validBrief,config,'new','Teste',{...paletteDraft,primary:'#ABC'}).some(i=>i.field==='color-primary')));
record('projeto vazio',()=>assert.ok(validateBrief(validBrief,config,'new',' ',paletteDraft).some(i=>i.field==='projectName')));
record('projeto existente',()=>assert.equal(validateBrief(validBrief,config,'existing','',paletteDraft).length,0));
record('roteiro inclui quiz',()=>{const prompt=promptFromBrief(validBrief);for(const value of ['Escopo e revisão humana','Qual o custo e o prazo?','Bastidores do estúdio','Aprovação de um piloto','Estúdio Aurora','não fontes verificadas'])assert.ok(prompt.includes(value),value);});
record('formato live',()=>assert.ok(promptFromBrief({...validBrief,questionnaire:{...questionnaire,deliveryContext:'live'}}).includes('leitura rápida')));
record('formato leitura',()=>assert.ok(promptFromBrief({...validBrief,questionnaire:{...questionnaire,deliveryContext:'self_read'}}).includes('sem uma fala de apoio')));
record('schema aceita quiz',()=>assert.equal(GeneratePresentationBodySchema.parse({...validBrief,prompt:promptFromBrief(validBrief)}).questionnaire.brandName,'Estúdio Aurora'));
record('schema legado',()=>assert.ok(GeneratePresentationBodySchema.safeParse({prompt:'Briefing antigo',slideCount:8}).success));
record('schema enum inválido',()=>assert.ok(!GeneratePresentationBodySchema.safeParse({...validBrief,questionnaire:{...questionnaire,presentationType:'inventado'}}).success));
record('schema limite do quiz',()=>assert.ok(!GeneratePresentationBodySchema.safeParse({...validBrief,questionnaire:{...questionnaire,avoid:'x'.repeat(1501)}}).success));
for(const purpose of purposeChoices)record('tipo '+purpose.value,()=>assert.ok(GeneratePresentationBodySchema.safeParse({...validBrief,questionnaire:{...questionnaire,presentationType:purpose.value}}).success));
const legacy=newBrief({themeConfig:{brand_palette:{...palette,primary:'#7a3444'}},slideCount:0});record('normalização legada',()=>{assert.equal(legacy.themeConfig.brand_palette.primary,'7A3444');assert.equal(legacy.slideCount,0);assert.equal(legacy.questionnaire.presentationType,'');});

const {briefDto}=await import(pathToFileURL(path.join(root,'api/dist/services/studio.js')));
record('API retorna quiz para nova versão',()=>assert.deepEqual(briefDto(validBrief).questionnaire,questionnaire));
record('erro de limite compreensível',()=>assert.ok(generationErrorMessage("Reference Studio v5: Try spacing your requests out using the batching settings under 'Options'").includes('Seu briefing está salvo')));
record('preserva outros erros',()=>assert.equal(generationErrorMessage('Falha de renderização'),'Falha de renderização'));
if(process.argv.includes('--unit-only')){fs.writeFileSync(path.join(out,'unit-results.json'),JSON.stringify({checks,status:'passed',scope:'validation, prompt, real compiled API schema and DTO'},null,2));console.log(JSON.stringify({checks,status:'passed',scope:'unit-and-contract'}));process.exit(0);}

const web=path.join(root,'pptx-studio/apps/web/dist'),mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.png':'image/png'};
const server=http.createServer((req,res)=>{const relative=new URL(req.url,'http://localhost').pathname;const target=path.resolve(web,'.'+(relative==='/'?'/index.html':relative));if(!target.startsWith(web+path.sep)){res.writeHead(403);return res.end();}if(!fs.existsSync(target)){res.writeHead(404);return res.end();}res.setHeader('Content-Type',mime[path.extname(target)]||'application/octet-stream');res.end(fs.readFileSync(target));});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const base='http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch({channel:process.env.TEST_BROWSER||'chrome',headless:true});
const results=[],pageErrors=[];
const projectId='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',presentationId='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',jobId='cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6rVsAAAAASUVORK5CYII=','base64');
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function scenario(name,viewport,callback){
 const context=await browser.newContext({viewport,locale:'pt-BR',reducedMotion:'reduce'}),page=await context.newPage();page.setDefaultTimeout(10000);
 const state={posts:[],generateError:0,imports:0,uploads:0,searches:0,deleted:[],brief:validBrief,legacy:false};
 const project={id:projectId,name:'Projeto existente',description:'',settings:{},presentationCount:1,updatedAt:new Date().toISOString()};
 const presentation={id:presentationId,projectId,title:state.brief.title,status:'ready',themeConfig:state.brief.themeConfig,slideCount:8,updatedAt:new Date().toISOString(),activeJobId:null};
 const job={id:jobId,presentationId,projectId,projectName:project.name,presentationTitle:presentation.title,jobType:'generate_full_deck',status:'QUEUED',progressPercentage:0,currentStep:'Na fila',createdAt:new Date().toISOString(),updatedAt:new Date().toISOString()};
 page.on('pageerror',e=>pageErrors.push({scenario:name,message:e.message}));
 await page.addInitScript(()=>sessionStorage.setItem('outdeck-api-token','fixture-only-not-a-real-secret'));
 await page.route('**/api/v1/**',async route=>{
  const request=route.request(),url=new URL(request.url()),p=url.pathname.replace('/api/v1',''),method=request.method();
  const reply=(data,status=200)=>route.fulfill({status,contentType:'application/json',body:JSON.stringify(data)});
  if(method==='GET'){
   if(p==='/overview')return reply({totals:{projects:1,presentations:0,activeJobs:0,completedJobs:0,failedJobs:0,storageBytes:0},recentJobs:[],statusCounts:{}});
   if(p==='/studio/config')return reply(config);
   if(p==='/projects')return reply({items:[project],meta:{limit:100,offset:0,total:1}});
   if(p==='/presentations'||p==='/jobs')return reply({items:[],meta:{limit:24,offset:0,total:0}});
   if(p==='/jobs/'+jobId)return reply({job:{...job,status:state.jobStatus||job.status,errorMessage:state.jobError||null},events:[],files:[],brief:state.brief});
   if(p==='/presentations/'+presentationId)return reply({presentation,files:[],jobs:[],brief:state.legacy?{...validBrief,questionnaire:undefined}:state.brief});
   if(p.startsWith('/media/pexels/search')){state.searches++;return reply({photos:url.searchParams.get('q')==='nenhuma'?[]:[{id:123,width:100,height:100,alt:'Bastidores',photographer:'Fotógrafo de teste',photographer_url:'https://www.pexels.com',pexels_url:'https://www.pexels.com/photo/123/',preview_url:'data:image/png;base64,'+png.toString('base64'),image_url:'https://images.pexels.com/photos/123/photo.jpeg'}],attribution:{label:'Pexels',url:'https://www.pexels.com'}});}
  }
  if(method==='POST'){
   if(p==='/media/uploads'){state.uploads++;await wait(400);return reply({asset_id:'dddddddd-dddd-4ddd-8ddd-dddddddddddd',storage_key:'assets/dddddddd-dddd-4ddd-8ddd-dddddddddddd.png',source:'upload',alt_text:'Foto de teste'});}
   if(p==='/media/pexels/import'){state.imports++;await wait(350);return reply({asset_id:'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',storage_key:'assets/eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee.jpg',source:'pexels',alt_text:'Bastidores',photographer:'Fotógrafo de teste',photographer_url:'https://www.pexels.com/@fotografo/',source_url:'https://www.pexels.com/photo/123/'});}
   const data=request.postDataJSON();state.posts.push({path:p,data});
   if(p==='/projects')return reply({...project,name:data.name,presentationCount:0},201);
   if(p==='/projects/'+projectId+'/presentations')return reply({...presentation,title:data.title},201);
   if(p==='/presentations/'+presentationId+'/generate'){
    const parsed=GeneratePresentationBodySchema.safeParse(data);if(!parsed.success)return reply({message:'Schema inválido',issues:parsed.error.issues},400);
    if(state.generateError){const code=state.generateError;state.generateError=0;return reply(code===409?{message:'Geração já iniciada',jobId}:{message:'Falha simulada de geração'},code);}
    await wait(450);state.brief=parsed.data;return reply({jobId,presentationId,status:'QUEUED'},202);
   }
  }
  if(method==='DELETE'&&p.startsWith('/media/assets/')){state.deleted.push(p);return reply({deleted:true});}
  throw new Error('Unmocked API '+method+' '+p);
 });
 try{await page.goto(base);await page.getByRole('button',{name:'Nova apresentação',exact:true}).first().click();await callback(page,state);results.push({name,status:'passed'});}
 catch(error){await page.screenshot({path:path.join(out,name+'-failure.png'),fullPage:true}).catch(()=>{});results.push({name,status:'failed',message:error.message});throw error;}
 finally{await context.close();}
}
async function screenshot(page,name){
 const dialog=page.getByRole('dialog'),position=await dialog.evaluate(e=>e.scrollTop);
 await dialog.evaluate(e=>e.scrollTo({top:0}));
 const check=async suffix=>{
  await page.screenshot({path:path.join(out,name+suffix+'.png'),fullPage:true});
  const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>window.innerWidth+1);
  if(overflow)console.log(JSON.stringify(await page.evaluate(()=>Array.from(document.querySelectorAll('body *')).map(e=>({tag:e.tagName,cls:e.className,left:e.getBoundingClientRect().left,right:e.getBoundingClientRect().right,width:e.getBoundingClientRect().width})).filter(e=>e.right>window.innerWidth+1||e.left< -1))));
  assert.equal(overflow,false,'Horizontal overflow '+name+suffix);
  const violations=(await new AxeBuilder({page}).include('[role="dialog"]').withTags(['wcag2a','wcag2aa','wcag21aa']).analyze()).violations;
  assert.deepEqual(violations.map(v=>({id:v.id,nodes:v.nodes.map(n=>n.target)})),[],'Acessibilidade '+name+suffix);
 };
 await check('');if(await dialog.evaluate(e=>e.scrollHeight>e.clientHeight+1)){await dialog.evaluate(e=>e.scrollTo({top:e.scrollHeight}));await check('-bottom');}
 await dialog.evaluate((e,top)=>e.scrollTo({top}),position);checks++;
}
async function fill(page,field,value){await page.locator('#brief-'+field).fill(value);}
async function next(page,label){await page.getByRole('button',{name:'Ir para '+label,exact:true}).click();}
async function ready(page,{projectNew=true,rich=false,screenshots=''}={}){
 await page.getByRole('radio',{name:/Propor um projeto/}).check();await fill(page,'title',validBrief.title);await fill(page,'objective',validBrief.objective);
 if(projectNew)await fill(page,'projectName','Validação guiada');else if(await page.locator('#brief-projectId').count())await page.locator('#brief-projectId').selectOption(projectId);
 if(screenshots)await screenshot(page,screenshots+'-01-objetivo');await next(page,'Público');
 await fill(page,'audience',validBrief.audience);await page.getByRole('radio',{name:/Tem conhecimentos variados/}).check();await page.getByRole('radio',{name:/As duas situações/}).check();
 if(rich){await page.locator('#brief-duration').selectOption(questionnaire.duration);await fill(page,'audienceQuestions',questionnaire.audienceQuestions);}
 if(screenshots)await screenshot(page,screenshots+'-02-publico');await next(page,'Mensagem');
 await fill(page,'keyMessage',validBrief.keyMessage);await fill(page,'callToAction',validBrief.callToAction);
 if(rich){await fill(page,'mustInclude',questionnaire.mustInclude);await fill(page,'avoid',questionnaire.avoid);await fill(page,'successCriteria',questionnaire.successCriteria);}
 if(screenshots)await screenshot(page,screenshots+'-03-mensagem');await next(page,'Conteúdo');
 await page.getByRole('radio',{name:/Ideias ou proposta/}).check();if(rich)await fill(page,'sourceMaterial',validBrief.sourceMaterial);
 if(screenshots)await screenshot(page,screenshots+'-04-conteudo');await next(page,'Visual');
 if(rich){await fill(page,'brandName',questionnaire.brandName);await fill(page,'imageDirection',questionnaire.imageDirection);}
 if(screenshots)await screenshot(page,screenshots+'-05-visual');
}
try{
 await scenario('palette-adaptation',{width:390,height:844},async(page,state)=>{
  await ready(page,{projectNew:false});
  const cases=[{background:'F4EDE2',ink:'382824',primary:'7A3444',secondary:'A96D58'},{background:'FFFFFF',ink:'EEEEEE',primary:'111122',secondary:'DDDDDD'},{background:'131927',ink:'F2EDE3',primary:'B798ED',secondary:'6CD5C0'},{background:'F0EFEA',ink:'E3E2DA',primary:'D8D9D2',secondary:'EAE9E2'}];
  for(const [index,palette]of cases.entries()){
   for(const [key,value]of Object.entries(palette))await fill(page,'color-'+key,'#'+value.toLowerCase());
   const preview=page.locator('.palette-preview');
   const style=await preview.evaluate(e=>({background:e.style.background,color:e.style.color}));
   const rgb=hex=>'rgb('+[0,2,4].map(i=>parseInt(hex.slice(i,i+2),16)).join(', ')+')';
   assert.equal(style.background,rgb(palette.background));assert.equal(style.color,rgb(paletteText(palette.background,palette)));
   const panels=await preview.locator('.palette-preview-panels>div').evaluateAll(nodes=>nodes.map(e=>({fill:e.style.background,color:e.style.color})));
   const hierarchy=resolveColorHierarchy(palette);
   assert.deepEqual(panels,[hierarchy.primary_panels?palette.primary:palette.background,hierarchy.support_panels?palette.secondary:palette.background,applyPalette({},palette).dark].map(fill=>({fill:rgb(fill),color:rgb(paletteText(fill,palette))})));
   await screenshot(page,'palette-'+index);checks+=3;
  }
  assert.ok((await page.locator('.palette-feedback').innerText()).includes('preto ou branco'));
  await next(page,'Revisão');await page.getByRole('button',{name:'Gerar apresentação',exact:true}).click();await page.waitForURL('**/#/jobs/'+jobId);
  const sent=state.posts.find(p=>p.path.endsWith('/generate')).data;assert.deepEqual(sent.themeConfig.brand_palette,cases.at(-1));assert.equal(sent.themeConfig.design_family,'auto');checks+=3;
 });
 await scenario('desktop',{width:1440,height:1000},async(page,state)=>{
  await next(page,'Público');await page.waitForFunction(()=>document.activeElement===document.querySelector('input[name="presentationType"]'));assert.equal(state.posts.length,0);
  await ready(page,{rich:true,screenshots:'desktop'});
  await fill(page,'color-primary','#ABC');await next(page,'Revisão');assert.ok(await page.getByText('Use uma cor hexadecimal com seis dígitos.',{exact:false}).isVisible());assert.equal(state.posts.length,0);
  await fill(page,'color-primary','#6b2a40');await fill(page,'slideCount','4.5');await next(page,'Revisão');assert.ok(await page.getByText('Escolha um número inteiro',{exact:false}).isVisible());await fill(page,'slideCount','8');
  await page.getByLabel('Anexar imagens',{exact:true}).setInputFiles({name:'invalido.txt',mimeType:'text/plain',buffer:Buffer.from('não é uma imagem')});assert.equal(state.uploads,0);
  await page.getByLabel('Anexar imagens',{exact:true}).setInputFiles({name:'foto.png',mimeType:'image/png',buffer:png});await page.getByRole('button',{name:'Ir para Revisão'}).waitFor();await page.getByText('Imagens disponíveis (1/8)').waitFor();
  const search=page.getByLabel('Buscar fotos no Pexels');await search.fill('nenhuma');await search.press('Enter');await page.getByText('Nenhuma foto encontrada.',{exact:false}).waitFor();assert.ok(await page.getByRole('heading',{name:'Que identidade a apresentação deve ter?'}).isVisible());
  await search.fill('estúdio');await page.getByRole('button',{name:'Buscar no Pexels'}).click();await page.getByRole('button',{name:'Usar foto'}).click();await page.getByText('Imagens disponíveis (2/8)').waitFor();assert.equal(state.imports,1);
  await next(page,'Revisão');await screenshot(page,'desktop-06-revisao');assert.ok((await page.locator('[role="dialog"]').innerText()).includes(questionnaire.audienceQuestions));
  await page.getByRole('button',{name:'Editar mensagem',exact:true}).click();await fill(page,'callToAction','   ');await page.getByRole('button',{name:'Etapa 6: Revisão'}).click();assert.ok(await page.getByText('Indique o que o público deve fazer',{exact:false}).isVisible());await fill(page,'callToAction',validBrief.callToAction);await page.getByRole('button',{name:'Etapa 6: Revisão'}).click();
  await page.keyboard.press('Escape');await page.getByRole('button',{name:'Continuar preenchendo'}).click();assert.ok((await page.locator('[role="dialog"]').innerText()).includes(validBrief.title));
  state.generateError=500;await page.getByRole('button',{name:'Gerar apresentação',exact:true}).click();await page.getByText('Falha simulada de geração').waitFor();assert.ok((await page.locator('[role="dialog"]').innerText()).includes(validBrief.title));
  await page.getByRole('button',{name:'Gerar apresentação',exact:true}).click({clickCount:2});await page.waitForURL('**/#/jobs/'+jobId);
  assert.equal(state.posts.filter(p=>p.path==='/projects').length,1);assert.equal(state.posts.filter(p=>p.path.endsWith('/presentations')).length,1);assert.equal(state.posts.filter(p=>p.path.endsWith('/generate')).length,2);
  const sent=state.posts.filter(p=>p.path.endsWith('/generate')).at(-1).data;assert.equal(sent.themeConfig.brand_palette.primary,'6B2A40');assert.deepEqual(sent.questionnaire,questionnaire);assert.ok(sent.prompt.includes(questionnaire.imageDirection));assert.equal(sent.assets.length,2);checks+=8;
 });
 await scenario('mobile',{width:390,height:844},async(page,state)=>{await ready(page,{projectNew:false,screenshots:'mobile'});const advance=page.getByRole('button',{name:'Ir para Revisão'});await advance.focus();await page.keyboard.press('Tab');assert.ok(await page.getByRole('button',{name:'Fechar criação'}).evaluate(e=>e===document.activeElement));await page.keyboard.press('Shift+Tab');assert.ok(await advance.evaluate(e=>e===document.activeElement));await next(page,'Revisão');await screenshot(page,'mobile-06-revisao');assert.ok(await page.getByText('Você não incluiu fontes.',{exact:false}).isVisible());await page.getByRole('button',{name:'Gerar apresentação',exact:true}).click();await page.waitForURL('**/#/jobs/'+jobId);assert.equal(state.posts.length,2);checks+=3;});
 await scenario('small-screen-exit',{width:320,height:740},async(page,state)=>{await ready(page,{projectNew:false,screenshots:'small-screen'});await next(page,'Revisão');await screenshot(page,'small-screen-06-revisao');await page.getByRole('button',{name:'Fechar criação'}).click();await page.getByRole('button',{name:'Descartar e sair'}).click();assert.equal(await page.getByRole('dialog').count(),0);assert.equal(state.posts.length,0);checks++;});
 await scenario('existing-generation',{width:1280,height:900},async(page,state)=>{await ready(page,{projectNew:false});await next(page,'Revisão');state.generateError=409;await page.getByRole('button',{name:'Gerar apresentação',exact:true}).click();await page.waitForURL('**/#/jobs/'+jobId);assert.equal(state.posts.filter(p=>p.path.endsWith('/generate')).length,1);checks++;});
 await scenario('legacy-new-version',{width:1280,height:900},async(page,state)=>{await page.getByRole('button',{name:'Fechar criação'}).click();state.legacy=true;await page.goto(base+'/#/presentations/'+presentationId);await page.getByRole('button',{name:'Nova versão',exact:true}).click();assert.equal(await page.locator('#brief-title').inputValue(),validBrief.title);await ready(page,{projectNew:false});await next(page,'Revisão');await page.getByRole('button',{name:'Gerar nova versão',exact:true}).click();await page.waitForURL('**/#/jobs/'+jobId);assert.equal(state.posts.length,1);assert.equal(state.posts[0].path,'/presentations/'+presentationId+'/generate');checks+=3;});
 await scenario('provider-limit-recovery',{width:390,height:844},async(page,state)=>{await page.getByRole('button',{name:'Fechar criação'}).click();state.jobStatus='FAILED';state.jobError="Reference Studio v5: Try spacing your requests out using the batching settings under 'Options'";await page.goto(base+'/#/jobs/'+jobId);await page.getByText('Seu briefing está salvo.',{exact:false}).waitFor();assert.equal(await page.getByText('Try spacing',{exact:false}).count(),0);await page.getByRole('button',{name:'Revisar e tentar novamente'}).click();assert.equal(await page.locator('#brief-title').inputValue(),validBrief.title);assert.ok(await page.getByRole('radio',{name:/Propor um projeto/}).isChecked());await page.getByRole('button',{name:'Ir para Público'}).click();assert.equal(await page.locator('#brief-audienceQuestions').inputValue(),questionnaire.audienceQuestions);assert.equal(state.posts.length,0);checks+=3;});
 assert.deepEqual(pageErrors,[]);
 fs.writeFileSync(path.join(out,'results.json'),JSON.stringify({checks,scenarios:results,pageErrors,ui:'isolated Chromium',api:'mock validated against compiled real schema'},null,2));console.log(JSON.stringify({checks,scenarios:results,pageErrors}));
}finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
