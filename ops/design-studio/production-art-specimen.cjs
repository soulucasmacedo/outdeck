// Manual visual integration specimen. Real photographs, segmentation, fonts,
// masks and exports; the model proposal is deterministic, not an AI result.
const fs=require('node:fs'),path=require('node:path'),{randomUUID,createHash}=require('node:crypto');
const {designCore,designBinary,runDesignProcess}=require('../../api/dist/services/design-core.js');
const {runDesignAgentTurn}=require('../../api/dist/services/design-agent.js');
const {saveDesignAsset}=require('../../api/dist/services/design-assets.js');
const {loadDesignResources}=require('../../api/dist/services/design-resources.js');
const output=path.resolve(process.argv[2]||'tmp/production-art-'+Date.now());
const inputs=path.resolve(process.argv[3]||'tmp/creative-production-media'),architecture=path.resolve(process.argv[4]||'tmp/creative-production-architecture');
if(fs.existsSync(output))throw Error('Use a new output directory; existing artwork is preserved.');fs.mkdirSync(output,{recursive:true});
process.env.OUTDECK_STORAGE_ROOT=path.join(output,'storage');process.env.DESIGN_FREE_COMPOSITION='1';process.env.DESIGN_ART_DIRECTION_APPROVAL='1';
const p={paper:'#EFE5C9',ink:'#273127',accent:'#9F4934',muted:'#818D76',card:'#D4C8AA',alternate:'#E7B751'};
const font={display:'font:gf-anton-400-normal',body:'font:gf-dmsans-400-normal',mono:'font:gf-ibmplexmono-400-normal'};
const text=(id,value,box,size,color=p.ink,face=font.body,extra={})=>({id,kind:'text',box,text:value,size,color,font_id:face,text_style:{wrap:false,line_height:1.08},z_index:50,...extra});
const rect=(id,box,fill,z_index=0,extra={})=>({id,kind:'rect',box,fill,z_index,...extra});
const photo=(id,box,asset_ref,extra={})=>({id,kind:'image',box,asset_ref,fit:'cover',z_index:10,...extra});
function details(index,color){return[text('brand','OUTDECK / DESIGN POR CONVERSA',[80,57,850,30],16,color,font.mono),text('page',String(index).padStart(2,'0'),[1420,57,100,32],18,color,font.mono,{text_style:{wrap:false,align:'right'}}),rect('index-rule',[1300,57,90,1],color,5),text('footer','IMAGEM. PALAVRA. INTENÇÃO.',[80,935,800,28],14,color,font.mono)];}
(async()=>{
 let document=(await designCore({action:'create',id:randomUUID(),title:'OutDeck — presença e matéria'})).document;
 const portrait=JSON.parse(fs.readFileSync(path.join(inputs,'pexels-search.json'))).find(row=>row.id===17849411),buildings=JSON.parse(fs.readFileSync(path.join(architecture,'pexels-search.json')));
 const importPhoto=async(row,folder)=>saveDesignAsset(fs.readFileSync(path.join(folder,'pexels-'+row.id+'.jpg')),'jpg','image/jpeg',{source:'pexels',source_id:String(row.id),photographer:row.photographer,photographer_url:row.photographer_url,source_url:row.url});
 const person=await importPhoto(portrait,inputs),stairs=await importPhoto(buildings.find(row=>row.id===16130244),architecture),museum=await importPhoto(buildings.find(row=>row.id===17550471),architecture);
 document=(await designCore({action:'apply',document,base_version:document.version,transaction_id:randomUUID(),actor:'user',operations:[person,stairs,museum].map(asset=>({op:'asset.put',asset}))})).document;
 const titleBox=[80,215,1440,355];
 const board1={name:'Presença',width:1600,height:1000,background:p.ink,nodes:[
  ...details(1,p.paper),text('headline','EXPRESSE',titleBox,48,p.paper,font.display,{z_index:10,role:'title',text_fit:'fill',text_style:{wrap:false,line_height:1}}),
  photo('hero',[670,30,820,1230],'person',{z_index:20,fit:'contain'}),
  text('outline','EXPRESSE',titleBox,48,p.paper,font.display,{z_index:30,role:'title',text_fit:'fill',text_style:{wrap:false,line_height:1},text_rendering:{mode:'outlines',fill:'none',stroke:{color:p.paper,width:1.3}}}),
  text('support','Sua ideia tem voz.\nAgora tem forma.',[83,700,590,110],38,p.paper,font.body,{role:'body',text_style:{wrap:false,line_height:1.14}}),
  text('credit','FOTOGRAFIA / ORHAN PERGEL',[80,893,560,26],12,p.paper,font.mono),
 ],intent:{thesis:'A expressão humana atravessa a palavra, com preenchimento atrás e contorno à frente.',dominant_medium:'photography',focal_nodes:['headline','hero'],reading_order:['headline','support','brand'],negative_space:'Coluna inferior esquerda preserva a voz da mensagem e a distância do retrato.',bleed_nodes:['hero'],overlaps:[{front:'hero',back:'headline',purpose:'O retrato cruza a tipografia sem substituir os glifos.'},{front:'outline',back:'hero',purpose:'O contorno fino preserva a leitura sobre o sujeito.'},{front:'outline',back:'headline',purpose:'A mesma palavra ocupa planos diferentes da composição.'}]}};
 const wordBox=[80,190,1440,340];
 const board2={name:'Matéria',width:1600,height:1000,background:p.paper,nodes:[
  ...details(2,p.ink),{id:'word',kind:'group',box:wordBox,z_index:10,mask:{node_id:'letter-mask',mode:'alpha'},style:{blend_mode:'multiply'}},
  photo('material',[0,0,1440,340],'stairs',{parent:'word',z_index:0}),
  text('letter-mask','MATÉRIA',[0,0,1440,340],48,'#000000',font.display,{parent:'word',z_index:1,text_fit:'fill',role:'title',text_style:{wrap:false,line_height:1}}),
  text('word-edge','MATÉRIA',wordBox,48,p.ink,font.display,{z_index:20,text_fit:'fill',role:'title',text_style:{wrap:false,line_height:1},text_rendering:{mode:'outlines',fill:'none',stroke:{color:p.ink,width:.8}}}),
  rect('rule',[80,610,1440,1],p.ink,5),
  text('support','Imagem, palavra\ne intenção.',[80,663,650,140],48,p.ink,font.body,{role:'body',text_style:{wrap:false,line_height:1.12}}),
  text('explanation','Um bom projeto faz cada camada\ntrabalhar pela mesma ideia.',[900,674,610,110],28,p.ink,font.body,{role:'body',text_style:{wrap:false,line_height:1.25}}),
  text('caption','ARQUITETURA / JOAO GUERREIRO',[900,833,600,26],12,p.ink,font.mono),
 ],intent:{thesis:'Arquitetura dentro de tipografia editável mostra a imagem como matéria da palavra.',dominant_medium:'mixed',focal_nodes:['word','word-edge'],reading_order:['letter-mask','support','explanation'],negative_space:'A faixa abaixo da massa tipográfica separa observação e explicação.',overlaps:[{front:'word-edge',back:'word',purpose:'A borda real dos glifos mantém a palavra definida nas áreas claras da fotografia.'}]}};
 const board3={name:'Processo',width:1600,height:1000,background:p.accent,nodes:[
  ...details(3,p.paper),text('headline','DO PAPO\nAO PROJETO',[80,170,650,340],48,p.paper,font.display,{role:'title',text_fit:'fill',text_style:{wrap:false,line_height:1.03}}),
  photo('architecture',[800,155,720,400],'museum',{style:{blend_mode:'multiply',effects:[{type:'blend_if',channel:'luminance',source:[0,0,.9,1],backdrop:[0,0,1,1]}]}}),
  rect('rule',[80,622,1440,1],p.paper,5),
  ...[['DIREÇÃO','Ideia, público e mensagem.\nO projeto começa com intenção.'],['COMPOSIÇÃO','Imagem e tipo em camadas.\nCada elemento tem uma função.'],['REFINO','Comparar, ajustar e conferir.\nA entrega vem depois da revisão.']].flatMap(([heading,body],index)=>{const x=80+index*510;return[text('step-'+index,'0'+(index+1),[x,667,400,30],16,p.paper,font.mono),text('step-title-'+index,heading,[x,716,460,62],42,p.paper,font.display),text('step-copy-'+index,body,[x,806,460,85],22,p.paper,font.body,{text_style:{wrap:false,line_height:1.23}})];}),
 ],intent:{thesis:'Um processo editorial transforma a conversa em direção, composição e refinamento.',dominant_medium:'mixed',focal_nodes:['headline','architecture'],reading_order:['headline','step-title-0','step-title-1','step-title-2'],negative_space:'A imagem e o título ocupam o topo; os três passos têm uma faixa própria, sem caixas repetidas.'}};
 const scene={name:'compose_scene',title:document.title,direction:{concept:'Presença humana, matéria visual e processo compõem a identidade do OutDeck.',typography:'Anton como voz de exposição, DM Sans para conteúdo e IBM Plex Mono para organização.',imagery:'Retrato real recortado, arquitetura dentro de glifos e fotografia integrada por composição tonal.',rhythm:'Três páginas com massas distintas, margens e paleta coerentes.',palette:p,font_id:font.display},resources:{fonts:['gf-anton-400-normal','gf-dmsans-400-normal','gf-ibmplexmono-400-normal'],images:[{id:'person',source:'existing',source_id:person.id,remove_background:true},{id:'stairs',source:'existing',source_id:stairs.id},{id:'museum',source:'existing',source_id:museum.id}]},artboards:[board1,board2,board3]};
 let state={document,canUndo:false,canRedo:false},calls=0;const task={id:randomUUID(),status:'running',context:{}},principal={kind:'user',role:'member',id:randomUUID()},events=[];
 const run=message=>runDesignAgentTurn({input:{message_id:randomUUID(),message},state,task,principal,emit:(event,value)=>events.push({event,value})},{core:designCore,model:async()=>{if(calls++)throw Error('The fixture must not generate another response');return{tools:[structuredClone(scene)],done:true};},checkpoint:async()=>{},mutate:async input=>{const result=await designCore({action:'apply',document:state.document,base_version:input.base_version,transaction_id:input.operation_id,actor:'agent',editable_node_ids:input.editable_node_ids,operations:input.operations});state={document:result.document,receipt:result.receipt,canUndo:true,canRedo:false};return state;}});
 const proposed=await run('Crie 3 artes de 1600x1000 px sobre o OutDeck, com fotografia recortada, texto em contorno e imagem dentro de tipografia.');
 if(!task.context.proposal)throw Error(JSON.stringify({reply:proposed.reply,last_failure:task.context.last_failure}));
 fs.writeFileSync(path.join(output,'proposal.json'),JSON.stringify(task.context.proposal,null,2));
 if((await run('aprovo')).status!=='completed'||calls!==1)throw Error('Exact native approval failed');
 const assets=await loadDesignResources(state.document),files=[],receipts=[];
 for(const[index,board]of state.document.artboards.entries()){
  const file=path.join(output,'art-'+(index+1)+'.png'),result=await runDesignProcess(designBinary('export'),{document:state.document,format:'png',artboard_ids:[board.id],assets},['--output',file],undefined,90000),bytes=fs.readFileSync(file);
  if(createHash('sha256').update(bytes).digest('hex')!==result.receipt.sha256)throw Error('Receipt mismatch');files.push(file);receipts.push({file,...result.receipt});
 }
 for(const format of ['jpeg','webp','svg','pdf','pptx','outdeck']){
  const file=path.join(output,'document.'+format),result=await runDesignProcess(designBinary('export'),{document:state.document,format,artboard_ids:['pdf','pptx','outdeck'].includes(format)?[]:[state.document.artboards[1].id],assets},['--output',file],undefined,180000),bytes=fs.readFileSync(file);
  if(createHash('sha256').update(bytes).digest('hex')!==result.receipt.sha256)throw Error('Receipt mismatch');files.push(file);receipts.push({file,...result.receipt});
 }
 fs.writeFileSync(path.join(output,'events.json'),JSON.stringify(events,null,2));
 const report={authorship:'Manual native integration specimen; not an autonomous generated result',new_paid_ai_calls:0,real_segmentation:true,model:'birefnet-general-lite',photos:[portrait,...buildings.filter(p=>[16130244,17550471].includes(p.id))],artistic_acceptance:false,files,receipts,native_objects:Object.keys(state.document.nodes).length,quality:task.context.quality_review,composition:task.context.composition_review};fs.writeFileSync(path.join(output,'report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify({output,files,native_objects:report.native_objects,quality:report.quality,new_paid_ai_calls:0}));
})().catch(error=>{console.error(error.message);process.exitCode=1;});
