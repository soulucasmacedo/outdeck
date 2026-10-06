const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {RenderRequestSchema}=require('/app/dist/schemas/render.schema.js');
const {storageService}=require('/app/dist/services/storage.service.js');
const assets=JSON.parse(fs.readFileSync('/tmp/outdeck-probe-assets.json','utf8'));
const folder='/tmp/outdeck-renderer-audit';fs.mkdirSync(folder,{recursive:true,mode:0o700});
const manifestFile=path.join(folder,'manifest.json');
const jobId=fs.existsSync(manifestFile)?JSON.parse(fs.readFileSync(manifestFile,'utf8')).job_id:crypto.randomUUID();
if(!/^[0-9a-f-]{36}$/.test(jobId))throw new Error('Invalid owned renderer fixture ID');
const dataRoot=path.resolve(storageService.getDataRoot());
const colors=['542A35','8D4352','A96D58','28221E'];
const frame=(x,y,width,height)=>({x,y,width,height});
const text=(id,value,box,size=20)=>({id,type:'text',text:value,frame:box,font_face:'Manrope',font_size:size,color:'28221E'});
const slides=[];
const add=(title,elements)=>slides.push({slide_index:slides.length,layout_type:'freeform',title,background_color:'F6EFE4',speaker_notes:'Amostra técnica de validação. Dados fictícios quando presentes; não representam resultados de clientes.',elements:[text('title',title,frame(.055,.045,.89,.09),30),...elements]});
for(const chartType of ['bar','line','doughnut'])add('Gráfico nativo: '+chartType,[text('data-note','Dados fictícios usados apenas para validar o renderizador.',frame(.055,.15,.89,.05),16),{id:'chart',type:'chart',chart_type:chartType,title:'',frame:frame(.09,.25,.82,.65),categories:['Briefing','Revisão','Aprovação'],series:[{name:'Exemplo',values:[12,8,5]}],colors,show_values:true,show_legend:false}]);
const nodes=[{id:'brief',label:'Briefing',visual_weight:'focal'},{id:'draft',label:'Rascunho',visual_weight:'secondary'},{id:'review',label:'Revisão',visual_weight:'secondary'},{id:'approval',label:'Aprovação',visual_weight:'supporting'}];
const links=[{source:'brief',target:'draft',visual_weight:'strong'},{source:'draft',target:'review',visual_weight:'regular'},{source:'review',target:'approval',visual_weight:'regular'}];
for(const type of ['network','flow','radial','area'])add('Visualização D3: '+type,[{id:'d3',type:'d3_visual',visual_type:type,title:'Etapas e relações ilustrativas',alt_text:'Diagrama vetorial produzido pelo D3 para teste técnico',frame:frame(.055,.19,.89,.73),colors,...(type==='area'?{categories:['A','B','C'],series:[{name:'Dados fictícios',values:[3,6,4]}]}:{nodes,links})}]);
for(const type of ['orbital_system','layered_process'])add('Cena Three.js: '+type,[{id:'three',type:'three_scene',scene_type:type,title:'Cena para validação',alt_text:'Projeção vetorial de cena 3D, sem animação',frame:frame(.055,.19,.89,.73),colors,nodes}]);
add('Catálogo SVG: Phosphor e Flowbite',[{id:'icon',type:'svg_asset',asset_id:'phosphor:arrows-clockwise',variant:'duotone',color:colors[0],secondary_color:colors[2],frame:frame(.08,.26,.28,.5)},{id:'illustration',type:'svg_asset',asset_id:'flowbite:404-not-found-shopping',variant:'light',frame:frame(.48,.22,.42,.58)},text('icon-label','Ícone vetorial',frame(.08,.8,.28,.05),16),text('illustration-label','Ilustração do catálogo',frame(.48,.8,.42,.05),16)]);
if(assets.photo)add('Foto: contain e cover',[{...assets.photo,id:'photo-contain',fit:'contain',frame:frame(.055,.25,.42,.6),style:{z_index:1}},{...assets.photo,id:'photo-cover',fit:'cover',frame:frame(.525,.25,.42,.6),style:{z_index:1}},text('contain-label','Contain preserva toda a imagem',frame(.055,.17,.42,.05),16),text('cover-label','Cover recorta sem esticar',frame(.525,.17,.42,.05),16)]);
if(assets.texture)add('Pattern em tile de 0,65 polegada',[{...assets.texture,id:'texture',type:'texture',frame:frame(0,0,1,1),fit:'tile',tile_width_in:.65,style:{z_index:-1000,opacity:.22}},text('pattern-note','O mesmo módulo se repete na escala definida, mantendo sua proporção.',frame(.09,.38,.82,.2),24)]);
const request={job_id:jobId,presentation_title:'OutDeck - validação dos recursos de renderização',theme_config:{primary_color:colors[0],secondary_color:colors[1],accent_color:colors[2],background_color:'F6EFE4',font_display:'Barlow Condensed',font_header:'Manrope',font_body:'Manrope'},slides};
(async()=>{
 const parsed=RenderRequestSchema.parse(request);
 const invalid={...request,slides:[{...slides[0],elements:[{...slides[0].elements[0],frame:frame(.9,.1,.5,.1)}]}]};
 if(RenderRequestSchema.safeParse(invalid).success)throw new Error('Schema accepted an out-of-bounds frame');
 const unauth=await fetch('http://127.0.0.1:5000/api/v1/render',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(parsed)});
 if(unauth.status!==401)throw new Error('Renderer accepted unauthenticated request');
 const response=await fetch('http://127.0.0.1:5000/api/v1/render',{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${process.env.INTERNAL_API_TOKEN||process.env.PROCESSOR_INTERNAL_API_TOKEN}`},body:JSON.stringify(parsed),signal:AbortSignal.timeout(300000)});
 const result=await response.json();fs.writeFileSync(`${folder}/manifest.json`,JSON.stringify(result),{mode:0o600});
 if(!response.ok)throw new Error(`Renderer HTTP ${response.status}: ${result.error?.message??'error'}`);
 if(result.artifacts?.thumbnails?.length!==slides.length||!result.validation?.pptx_zip_valid||!result.validation?.pdf_generated)throw new Error('Incomplete exports from renderer resource probe');
 for(const artifact of [result.artifacts.pptx,result.artifacts.pdf,...result.artifacts.thumbnails]){
  const file=path.resolve(dataRoot,artifact.storage_key);
  const expected=path.resolve(dataRoot,'generated',jobId);
  if(!file.startsWith(expected+path.sep))throw new Error('Unexpected artifact path');
  const bytes=fs.readFileSync(file);if(crypto.createHash('sha256').update(bytes).digest('hex')!==artifact.sha256)throw new Error('Resource probe checksum mismatch');
  fs.writeFileSync(path.join(folder,path.basename(file)),bytes,{mode:0o600});
 }
 fs.writeFileSync(`${folder}/request.json`,JSON.stringify(parsed),{mode:0o600});
 const summary={jobId,slides:slides.length,features:slides.map(slide=>slide.title),validation:result.validation,rendererAuth:401,invalidBoundsRejected:true,dataRoot};
 fs.writeFileSync(`${folder}/summary.json`,JSON.stringify(summary,null,2),{mode:0o600});
 console.log(JSON.stringify(summary));
 for(const segment of ['generated','scratch']){
  const target=path.resolve(dataRoot,segment,jobId);
  if(!/^[0-9a-f-]{36}$/.test(jobId)||path.dirname(target)!==path.resolve(dataRoot,segment))throw new Error('Unsafe fixture cleanup path');
  fs.rmSync(target,{recursive:true,force:true});
 }
 console.log('renderer_fixture_storage=removed');
})().catch(error=>{console.error(error.message);process.exitCode=1;});
