// Visual/interaction acceptance with synthetic API, identity, files and chart data only.
// Run after building the web app. OUTDECK_WEB_DIST can select an exact CI artifact.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { readFile, writeFile, mkdir, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { resolve, join, sep, extname, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

const app = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const repo = resolve(app, '../../..'), web = resolve(process.env.OUTDECK_WEB_DIST || join(app, 'dist'));
const out = join(repo, 'tmp/redesign-qa'), profile = join(out, `profile-${Date.now()}`);
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const ids = ['11111111-2222-4333-8444-555555555551','11111111-2222-4333-8444-555555555552','11111111-2222-4333-8444-555555555553','11111111-2222-4333-8444-555555555554'];
const projectIds = ['22222222-2222-4333-8444-555555555551','22222222-2222-4333-8444-555555555552','22222222-2222-4333-8444-555555555553'];
const jobIds = ['33333333-2222-4333-8444-555555555551','33333333-2222-4333-8444-555555555552','33333333-2222-4333-8444-555555555553'];
const createdAt = '2026-10-31T14:40:00Z', updatedAt = '2026-10-31T17:18:00Z';
const palette = { background:'F3EFE3', ink:'293129', primary:'596642', secondary:'B3BD94' };
const projects = [
  {id:projectIds[0],name:'Nexora · estratégia',description:'Narrativas de negócio, resultados e próximos movimentos.',presentationCount:6,updatedAt},
  {id:projectIds[1],name:'Estúdio de marca',description:'Ideias e apresentações para marcas com intenção.',presentationCount:4,updatedAt},
  {id:projectIds[2],name:'Novos caminhos',description:'Propostas, descobertas e projetos em construção.',presentationCount:3,updatedAt},
];
const presentations = [
  {id:ids[0],projectId:projectIds[0],projectName:projects[0].name,title:'Resultados que abrem novos caminhos',status:'ready',slideCount:8,revisionNumber:3,thumbnailUrl:'/api/v1/qa/cover/0.svg',themeConfig:{design_family:'brand_mono'},storageBytes:5_840_000,currentRevisionId:'revision-3',activeJobId:null,updatedAt},
  {id:ids[1],projectId:projectIds[1],projectName:projects[1].name,title:'Uma nova perspectiva para a marca',status:'ready',slideCount:12,revisionNumber:2,thumbnailUrl:'/api/v1/qa/cover/1.svg',themeConfig:{design_family:'rounded_brand'},storageBytes:8_320_000,currentRevisionId:'revision-2',activeJobId:null,updatedAt},
  {id:ids[2],projectId:projectIds[2],projectName:projects[2].name,title:'O próximo capítulo começa aqui',status:'draft',slideCount:6,revisionNumber:1,thumbnailUrl:'/api/v1/qa/cover/2.svg',themeConfig:{design_family:'editorial_minimal'},storageBytes:3_120_000,currentRevisionId:'revision-1',activeJobId:null,updatedAt},
  {id:ids[3],projectId:projectIds[0],projectName:projects[0].name,title:'Plano comercial para o próximo trimestre',status:'generating',slideCount:10,revisionNumber:1,thumbnailUrl:'/api/v1/qa/cover/3.svg',themeConfig:{design_family:'brand_mono'},storageBytes:0,currentRevisionId:null,activeJobId:jobIds[2],updatedAt},
];
const jobs = [
  {id:jobIds[0],presentationId:ids[0],presentationTitle:presentations[0].title,projectId:projectIds[0],projectName:projects[0].name,jobType:'generate',status:'COMPLETED',progressPercentage:100,currentStep:'Arquivos prontos',createdAt,updatedAt,revisionNumber:3},
  {id:jobIds[1],presentationId:ids[1],presentationTitle:presentations[1].title,projectId:projectIds[1],projectName:projects[1].name,jobType:'rerender',status:'COMPLETED',progressPercentage:100,currentStep:'Exportação concluída',createdAt,updatedAt,revisionNumber:2},
  {id:jobIds[2],presentationId:ids[3],presentationTitle:presentations[3].title,projectId:projectIds[0],projectName:projects[0].name,jobType:'generate',status:'EXPANDING_SLIDES',progressPercentage:48,currentStep:'Construindo a narrativa',createdAt,updatedAt,revisionNumber:1},
];
const config = {selectionMode:'agent',pipeline:'outdeck-synthetic',defaultFamily:'brand_mono',defaultPalette:palette,limits:{minSlides:3,maxSlides:20,maxAssets:12,maxUploadBytes:20_000_000},media:{pexels:false,textures:false},families:[
  {id:'brand_mono',name:'Brand Mono',description:'Clareza, estrutura e identidade.',colors:['F3EFE3','293129','596642'],fonts:['Manrope'],condensed:false,grid:'editorial'},
  {id:'rounded_brand',name:'Rounded Brand',description:'Uma linguagem expressiva para negócios.',colors:['E8D8C0','54392E'],fonts:['Poppins'],condensed:false,grid:'rounded'},
  {id:'editorial_minimal',name:'Editorial Minimal',description:'Respiro e narrativa.',colors:['E8E2F1','342C43'],fonts:['Manrope'],condensed:false,grid:'minimal'},
]};
const brief = {title:presentations[0].title,objective:'Apresentar os resultados do trimestre e apoiar a decisão sobre um novo piloto.',audience:'Diretoria e lideranças',keyMessage:'Crescimento com foco e direção.',sourceMaterial:'Receita mensal: julho R$ 100 mil, agosto R$ 120 mil, setembro R$ 150 mil.',tone:'Claro e confiante',slideCount:8,assets:[],themeConfig:{brand_palette:palette,design_family:'brand_mono'}};
const files = [{id:'file-pptx',fileType:'pptx',sizeBytes:3_200_000,downloadUrl:'/api/v1/qa/deck.pptx',createdAt},{id:'file-pdf',fileType:'pdf',sizeBytes:1_840_000,downloadUrl:'/api/v1/qa/deck.pdf',createdAt},...[0,1,2].map(i=>({id:`preview-${i}`,fileType:'slide_thumbnail',slideIndex:i,sizeBytes:94_000,downloadUrl:`/api/v1/qa/cover/${i}.svg`,createdAt}))];
const text = (id,value,x,y,w,h,size=28,role='heading') => ({id,type:'text',text:value,font_role:role,font_size:size,color:'293129',bold:false,italic:false,align:'left',valign:'top',margin:0,frame:{x,y,w,h},style:{z_index:2,rotation:0,opacity:1}});
const deck = {schema:'outdeck.deck/2',title:presentations[0].title,size:{w:12192000,h:6858000},theme:{font_display:'Barlow Condensed',font_header:'Poppins',font_body:'Manrope',background_color:'F3EFE3',primary_color:'596642',secondary_color:'B3BD94',design_family:'brand_mono'},slides:[
  {id:'slide-1',title:'Uma trajetória de crescimento',layout_type:'freeform',background_color:'F3EFE3',speaker_notes:'Conectar os resultados à próxima decisão.',elements:[text('eyebrow','NEXORA / RESULTADOS DO TRIMESTRE',650000,400000,10000000,500000,11,'caption'),text('title','Uma trajetória\nde crescimento.',650000,1250000,10000000,1800000,38,'heading'),text('intro','Receita mensal · julho a setembro de 2026',680000,2950000,10000000,500000,14,'body'),{id:'revenue',type:'chart',chart_type:'bar',categories:['Jul','Ago','Set'],series:[{name:'Receita',values:[100000,120000,150000]}],show_values:true,design:'minimal',frame:{x:1000000,y:3550000,w:10000000,h:2500000},style:{z_index:1,rotation:0,opacity:1}},text('footer','01 / 08',10500000,6380000,1100000,300000,10,'caption')]},
  {id:'slide-2',title:'O que os resultados mostram',layout_type:'freeform',background_color:'F3EFE3',speaker_notes:'',elements:[text('title-2','O que os resultados mostram',700000,700000,10000000,1200000,36),text('body-2','Mais consistência.\nMais espaço para o próximo movimento.',700000,2500000,10000000,1800000,25,'body')]},
  {id:'slide-3',title:'Uma decisão para avançar',layout_type:'freeform',background_color:'596642',speaker_notes:'',elements:[{...text('title-3','Uma decisão\npara avançar.',700000,1400000,10000000,2600000,44),color:'FFFDF7'}]},
]};

function cover(index) {
  const designs = [
    {bg:'#f1ecdd',ink:'#2c3429',accent:'#5e6b43',title:['Resultados que abrem','novos caminhos.'],label:'NEXORA / RESULTADOS 2026'},
    {bg:'#d9b99b',ink:'#3b3029',accent:'#8d5f44',title:['Uma nova perspectiva','para a marca.'],label:'ESTÚDIO DE MARCA / DIREÇÃO'},
    {bg:'#dcd8e6',ink:'#343140',accent:'#8d819e',title:['O próximo capítulo','começa aqui.'],label:'NOVOS CAMINHOS / PROPOSTA'},
    {bg:'#dde3cf',ink:'#2f392a',accent:'#8c9b71',title:['O próximo trimestre,','com direção.'],label:'NEXORA / PLANO COMERCIAL'},
  ];
  const d=designs[index%designs.length];
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="675" viewBox="0 0 1200 675"><rect width="1200" height="675" fill="${d.bg}"/><path d="M760 0h440v675H760z" fill="${d.accent}" opacity=".13"/><circle cx="1100" cy="110" r="230" fill="none" stroke="${d.accent}" stroke-width="1" opacity=".4"/><circle cx="1100" cy="110" r="150" fill="${d.accent}" opacity=".18"/><text x="66" y="80" font-family="Arial,sans-serif" font-size="18" letter-spacing="3" fill="${d.ink}">${d.label}</text><text x="66" y="290" font-family="Arial,sans-serif" font-size="66" font-weight="600" letter-spacing="-2" fill="${d.ink}">${d.title[0]}<tspan x="66" dy="82">${d.title[1]}</tspan></text><path d="M66 555h1068" stroke="${d.accent}" opacity=".55"/><text x="66" y="604" font-family="Arial,sans-serif" font-size="18" fill="${d.ink}">Ideias com intenção.</text><text x="1110" y="604" text-anchor="end" font-family="Arial,sans-serif" font-size="18" fill="${d.ink}">outdeck</text></svg>`;
}
function chartPng() {
  const w=1000,h=250,stride=w*4+1,pixels=Buffer.alloc(stride*h);
  for(let y=0;y<h;y++){pixels[y*stride]=0;for(let x=0;x<w;x++){const p=y*stride+1+x*4;pixels[p]=243;pixels[p+1]=239;pixels[p+2]=227;pixels[p+3]=255;}}
  const rect=(x,y,rw,rh,c)=>{for(let yy=Math.max(0,y);yy<Math.min(h,y+rh);yy++)for(let xx=Math.max(0,x);xx<Math.min(w,x+rw);xx++){const p=yy*stride+1+xx*4;pixels[p]=c[0];pixels[p+1]=c[1];pixels[p+2]=c[2];}};
  [20,70,120,170,220].forEach(y=>rect(0,y,w,1,[216,213,198]));
  [[140,115,[179,189,148]],[400,145,[140,154,105]],[660,190,[89,102,66]]].forEach(([x,bh,c])=>rect(x,220-bh,150,bh,c));
  const crc32=(data)=>{let c=0xffffffff;for(const byte of data){c^=byte;for(let i=0;i<8;i++)c=c&1?0xedb88320^(c>>>1):c>>>1;}return(c^0xffffffff)>>>0;};
  const part=(kind,data)=>{const name=Buffer.from(kind),length=Buffer.alloc(4),crc=Buffer.alloc(4);length.writeUInt32BE(data.length);crc.writeUInt32BE(crc32(Buffer.concat([name,data])));return Buffer.concat([length,name,data,crc]);};
  const header=Buffer.alloc(13);header.writeUInt32BE(w,0);header.writeUInt32BE(h,4);header[8]=8;header[9]=6;
  return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),part('IHDR',header),part('IDAT',deflateSync(pixels)),part('IEND',Buffer.alloc(0))]);
}
const chart=chartPng(),errors=[],requests=[];
const page=(items,url)=>{const offset=Number(url.searchParams.get('offset')||0),limit=Number(url.searchParams.get('limit')||24);return{items:items.slice(offset,offset+limit),meta:{offset,limit,total:items.length}};};
const server=createServer(async(req,res)=>{
  try {
    const url=new URL(req.url,'http://localhost'),path=url.pathname;
    const json=(value,status=200)=>{res.writeHead(status,{'content-type':'application/json'});res.end(JSON.stringify(value));};
    if(path==='/favicon.ico'){res.writeHead(204);res.end();return;}
    if(path==='/health')return json({status:'ok',db:'ok'});
    if(path.startsWith('/api/')){
      requests.push({path,search:url.search});
      if(path.startsWith('/api/v1/qa/cover/')){res.writeHead(200,{'content-type':'image/svg+xml'});res.end(cover(Number(path.split('/').pop().split('.')[0])));return;}
      if(path==='/api/v1/design/chart'){res.writeHead(200,{'content-type':'image/png'});res.end(chart);return;}
      if(path==='/api/v1/overview')return json({totals:{projects:3,presentations:13,activeJobs:1,completedJobs:28,failedJobs:1,storageBytes:48_200_000},statusCounts:{ready:10,draft:2,generating:1},recentJobs:jobs});
      if(path==='/api/v1/studio/config')return json(config);
      if(path.endsWith('/document'))return json({status:'ready',deck,version:7,canUndo:true,canRedo:false});
      if(path.endsWith('/chat'))return json({sessionId:'44444444-2222-4333-8444-555555555551',messages:[{id:'message-1',role:'user',content:'Como podemos deixar os resultados mais claros para a diretoria?',turnId:null},{id:'message-2',role:'assistant',content:'O crescimento já conta uma boa história. Eu começaria pela decisão que queremos apoiar.\n\n**Minha sugestão**\n- Abrir com a evolução da receita.\n- Destacar o crescimento de 50% no trimestre.\n- Encerrar com o próximo movimento.\n\nQuer explorar uma direção mais editorial?',turnId:null,metadata:{activities:[{id:'context',label:'Contexto da apresentação revisado',status:'complete'},{id:'direction',label:'Direção visual preparada',status:'complete'}]}}]});
      if(path==='/api/v1/projects')return json(page(projects.filter(p=>p.name.toLowerCase().includes((url.searchParams.get('search')||'').toLowerCase())),url));
      if(path.startsWith('/api/v1/projects/'))return json(projects.find(p=>p.id===path.split('/')[4])||projects[0]);
      if(path==='/api/v1/presentations'){
        let items=presentations.filter(p=>!url.searchParams.get('projectId')||p.projectId===url.searchParams.get('projectId'));
        if(url.searchParams.get('search'))items=items.filter(p=>(p.title+' '+p.projectName).toLowerCase().includes(url.searchParams.get('search').toLowerCase()));
        if(url.searchParams.get('status'))items=items.filter(p=>p.status===url.searchParams.get('status'));
        return json(page(items,url));
      }
      if(path.startsWith('/api/v1/presentations/'))return json({presentation:presentations.find(p=>p.id===path.split('/')[4])||presentations[0],files,jobs:jobs.slice(0,2),brief});
      if(path==='/api/v1/jobs')return json(page(jobs,url));
      if(path.startsWith('/api/v1/jobs/'))return json({job:jobs.find(j=>j.id===path.split('/')[4])||jobs[0],events:[{id:'event-1',eventType:'finished',status:'COMPLETED',stepName:'Entrega',message:'Apresentação concluída e arquivos disponíveis.',createdAt}],files,brief});
      if(path.includes('/media/'))return json({items:[]});
      return json({message:'Unmapped synthetic request'},404);
    }
    const file=resolve(web,`.${decodeURIComponent(path==='/'?'/index.html':path)}`);
    assert.ok(file.startsWith(web+sep),'Invalid static path');
    const types={'.js':'text/javascript','.css':'text/css','.html':'text/html','.wasm':'application/wasm','.ttf':'font/ttf'};
    const data=await readFile(file);res.writeHead(200,{'content-type':types[extname(file)]||'application/octet-stream'});res.end(data);
  } catch(error){if(res.headersSent)res.destroy();else{res.writeHead(error.code==='ENOENT'?404:500);res.end('Synthetic test fixture unavailable');}errors.push(error.message);}
});

let browser,ws;
try {
  await mkdir(profile,{recursive:true});
  await new Promise(done=>server.listen(0,'127.0.0.1',done));const port=server.address().port;
  const executable=[process.env.OUTDECK_BROWSER,'C:/Program Files/Google/Chrome/Application/chrome.exe','C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe','/usr/bin/chromium','/usr/bin/google-chrome'].filter(Boolean).find(existsSync);
  assert.ok(executable,'Set OUTDECK_BROWSER to a Chromium executable');
  browser=spawn(executable,['--headless=new','--remote-debugging-port=0',`--user-data-dir=${profile}`,'--no-first-run','--no-default-browser-check','about:blank'],{windowsHide:true,stdio:'ignore'});
  let targets;
  for(let n=0;n<100;n++){try{const debug=Number((await readFile(join(profile,'DevToolsActivePort'),'utf8')).split('\n')[0]);targets=await(await fetch(`http://127.0.0.1:${debug}/json/list`)).json();if(targets.some(t=>t.type==='page'))break;}catch{}await sleep(100);}
  assert.ok(targets?.some(t=>t.type==='page'),'Browser startup failed');
  ws=new WebSocket(targets.find(t=>t.type==='page').webSocketDebuggerUrl);await new Promise((done,reject)=>{ws.onopen=done;ws.onerror=reject;});
  let sequence=0;const pending=new Map();
  ws.onmessage=(event)=>{const msg=JSON.parse(event.data);if(msg.id){const task=pending.get(msg.id);if(task){pending.delete(msg.id);msg.error?task.reject(Error(msg.error.message)):task.resolve(msg.result);}}else if(msg.method==='Runtime.exceptionThrown')errors.push(msg.params.exceptionDetails.text);};
  const cdp=(method,params={})=>new Promise((done,reject)=>{const id=++sequence;pending.set(id,{resolve:done,reject});ws.send(JSON.stringify({id,method,params}));});
  const evaluate=async(expression)=>{const v=await cdp('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(v.exceptionDetails)throw Error(v.exceptionDetails.text);return v.result?.value;};
  const wait=async(expression,timeout=20000)=>{const started=Date.now();while(Date.now()-started<timeout){if(await evaluate(`Boolean(${expression})`))return;await sleep(80);}throw Error(`UI timeout: ${expression}`);};
  const snap=async(name)=>{await sleep(150);await writeFile(join(out,name+'.png'),Buffer.from((await cdp('Page.captureScreenshot',{format:'png'})).data,'base64'));};
  const route=async(hash,selector)=>{await evaluate(`location.hash=${JSON.stringify(hash)}`);await wait(selector);await sleep(120);};
  const clickText=async(selector,value)=>evaluate(`[...document.querySelectorAll(${JSON.stringify(selector)})].find(e=>e.textContent.includes(${JSON.stringify(value)}))?.click()`);
  const noOverflow=async(label)=>{const dims=await evaluate('({scroll:document.documentElement.scrollWidth,width:innerWidth})');assert.ok(dims.scroll<=dims.width+1,`${label}: width overflow ${dims.scroll}/${dims.width}`);};
  const nav=async(view)=>{const labels=view==='Gerações'?['Gerações','Atividade']:[view];const expr=`[...document.querySelectorAll('.sidebar nav button')].find(b=>${JSON.stringify(labels)}.some(label=>b.title===label||b.textContent.trim()===label))`;await wait(expr);await evaluate(`(${expr}).click()`);};
  await cdp('Runtime.enable');await cdp('Page.enable');
  await cdp('Emulation.setDeviceMetricsOverride',{width:1600,height:1000,deviceScaleFactor:1,mobile:false});
  const record={id:'synthetic-design-user',email:'lucas@local.test',nome:'Lucas Macedo',verified:true,status:'ativo',collectionName:'users_copylot'};
  const token=`e30.${Buffer.from(JSON.stringify({id:record.id,type:'auth',exp:Math.floor(Date.now()/1000)+3600})).toString('base64url')}.synthetic`;
  await cdp('Page.addScriptToEvaluateOnNewDocument',{source:`if(!sessionStorage.getItem('qa-login-view'))localStorage.setItem('pocketbase_auth',JSON.stringify({token:${JSON.stringify(token)},record:${JSON.stringify(record)}}));else localStorage.removeItem('pocketbase_auth');const original=window.fetch;window.fetch=(url,init)=>String(url).includes('pocketbase.figueira.cloud')?Promise.resolve(new Response(JSON.stringify({token:${JSON.stringify(token)},record:${JSON.stringify(record)}}),{headers:{'content-type':'application/json'}})):original(url,init);`});
  await cdp('Page.navigate',{url:`http://127.0.0.1:${port}/#/overview`});
  await wait("document.querySelectorAll('.presentation-card').length>=2 && !document.querySelector('.loading-state')");
  await wait("[...document.querySelectorAll('.presentation-cover img')].every(img=>img.complete)");
  await noOverflow('overview desktop');await snap('overview-expanded');
  await wait("document.querySelector('[aria-label=\"Recolher navegação\"]')");
  await evaluate("document.querySelector('[aria-label=\"Recolher navegação\"]').click()");
  await wait("document.querySelector('.sidebar').getBoundingClientRect().width<120");await snap('overview-collapsed');
  await cdp('Page.reload');await wait("document.querySelectorAll('.presentation-card').length>=2 && document.querySelector('.sidebar').getBoundingClientRect().width<120");
  await evaluate("document.querySelector('[aria-label=\"Expandir navegação\"]').click()");await wait("document.querySelector('.sidebar').getBoundingClientRect().width>180");
  await evaluate(`(()=>{const select=document.querySelector('[aria-label="Filtrar apresentações recentes por projeto"]');select.value=${JSON.stringify(projectIds[1])};select.dispatchEvent(new Event('change',{bubbles:true}));})()`);
  await wait("document.querySelectorAll('.presentation-card').length===1 && document.querySelector('.presentation-card').textContent.includes('perspectiva')");
  await evaluate("(()=>{const select=document.querySelector('[aria-label=\"Filtrar apresentações recentes por projeto\"]');select.value='';select.dispatchEvent(new Event('change',{bubbles:true}));})()");
  await wait("document.querySelectorAll('.presentation-card').length===2");
  await nav('Apresentações');await wait("document.querySelector('[aria-label=\"Buscar apresentações\"]') && document.querySelectorAll('.presentation-card').length===4");
  await snap('library');await evaluate("document.querySelector('[aria-label=\"Buscar apresentações\"]').focus()");await cdp('Input.insertText',{text:'perspectiva'});
  await wait("document.querySelectorAll('.presentation-card').length===1 && document.querySelector('.presentation-card').textContent.includes('perspectiva')");
  assert.ok(await evaluate("document.activeElement===document.querySelector('[aria-label=\"Buscar apresentações\"]')"),'Searching must preserve keyboard focus');
  assert.ok(requests.some(r=>r.path==='/api/v1/presentations'&&r.search.includes('search=perspectiva')));
  await route('/overview',"document.querySelectorAll('.presentation-card').length===2");
  await route('/presentations',"document.querySelectorAll('.presentation-card').length===4");
  await evaluate("document.querySelector('.presentation-card .card-title').click()");await wait("document.querySelector('.exports') && document.querySelector('.main-preview')");
  await snap('presentation-detail');
  await evaluate("document.querySelector('[aria-label=\"Excluir apresentação\"]').click()");await wait("document.querySelector('#delete-title')");await snap('delete-confirm');
  await clickText('.confirm-actions button','Cancelar');await wait("!document.querySelector('#delete-title')");
  await clickText('.page-actions button','Nova versão');await wait("document.querySelector('[role=\"dialog\"]')");await snap('wizard');
  await evaluate("document.querySelector('[aria-label=\"Fechar criação\"]').click()");await wait("!document.querySelector('[role=\"dialog\"]')");
  await nav('Projetos');await wait("document.querySelectorAll('.folder-card').length===3");await snap('projects');
  await evaluate("document.querySelector('.folder-card').click()");await wait("document.querySelectorAll('.presentation-card').length===2");await snap('project-detail');
  await nav('Gerações');await wait("document.querySelectorAll('.generation-row').length===3");await snap('activity');
  await route(`/studio/${ids[0]}`,"document.querySelector('canvas') && document.querySelector('.studio-chat-content')");
  await wait("Number(document.querySelector('canvas')?.dataset.loadedTextures)>0",30000);await noOverflow('studio desktop');await snap('studio');
  const stageWidth=await evaluate("document.querySelector('.studio-stage').getBoundingClientRect().width");
  await evaluate("document.querySelector('[aria-label=\"Mostrar propriedades\"]').click()");
  await wait("getComputedStyle(document.querySelector('.studio-inspector')).visibility==='hidden'");
  await cdp('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
  await wait("document.querySelector('.studio-stage').getBoundingClientRect().height>300 && getComputedStyle(document.querySelector('.studio-inspector')).display==='none'");
  await cdp('Emulation.setDeviceMetricsOverride',{width:1600,height:1000,deviceScaleFactor:1,mobile:false});
  await evaluate("document.querySelector('[aria-label=\"Mostrar propriedades\"]').click()");
  await wait("document.querySelector('.studio-inspector').getBoundingClientRect().width>200");
  await evaluate("document.querySelector('[aria-label=\"Recolher conversa\"]').click()");
  await wait(`document.querySelector('.studio-stage').getBoundingClientRect().width>${stageWidth+100}`);await snap('studio-focus');
  await evaluate("document.querySelector('[aria-label=\"Expandir conversa\"]').click()");
  await wait("document.querySelector('.studio-chat').getBoundingClientRect().width>200");
  await cdp('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});await sleep(250);
  await clickText('.studio-mobile-tabs button','Canvas');await wait("document.querySelector('.studio-stage').getBoundingClientRect().height>300");await noOverflow('studio mobile');await snap('studio-mobile');
  await clickText('.studio-mobile-tabs button','Agente');await wait("document.querySelector('.studio-chat').getBoundingClientRect().height>300");await noOverflow('studio mobile agent');await snap('studio-mobile-agent');
  await clickText('.studio-mobile-tabs button','Ajustes');await wait("document.querySelector('.studio-inspector').getBoundingClientRect().height>300");await noOverflow('studio mobile inspector');await snap('studio-mobile-properties');
  await route('/overview',"document.querySelectorAll('.presentation-card').length>=2");await noOverflow('overview mobile');await snap('overview-mobile');
  await route('/presentations',"document.querySelector('[aria-label=\"Buscar apresentações\"]') && document.querySelectorAll('.presentation-card').length===4");await noOverflow('library mobile');await snap('library-mobile');
  await evaluate("sessionStorage.setItem('qa-login-view','1');localStorage.removeItem('pocketbase_auth')");await cdp('Page.reload');await wait("document.querySelector('.login-shell')");await noOverflow('login mobile');await snap('login-mobile');
  await cdp('Emulation.setDeviceMetricsOverride',{width:1600,height:1000,deviceScaleFactor:1,mobile:false});await sleep(150);await snap('login');
  assert.deepEqual(errors,[]);
  const result={status:'passed',syntheticOnly:true,sidebarCollapse:true,collapsePersisted:true,navigation:true,search:true,projectDetail:true,presentationDetail:true,deleteConfirmation:true,wizard:true,realWasmChart:true,responsive:true,loginLayout:true,screenshots:out};
  await writeFile(join(out,'result.json'),JSON.stringify(result,null,2));console.log(JSON.stringify(result));
} finally {
  ws?.close();browser?.kill();await new Promise(done=>server.close(done));await sleep(500);
  if(profile.startsWith(out+sep)&&out.startsWith(join(repo,'tmp')+sep))await rm(profile,{recursive:true,force:true,maxRetries:3,retryDelay:200}).catch(()=>{});
}
