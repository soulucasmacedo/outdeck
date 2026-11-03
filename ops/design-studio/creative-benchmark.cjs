// Native art-direction specimens authored by hand, not claimed as AI output.
// No network, provider calls or database writes. Render with the shipping engine.
const fs=require('node:fs'),path=require('node:path'),{randomUUID}=require('node:crypto');
const {designCore,designBinary,runDesignProcess}=require('../../api/dist/services/design-core.js');
const {registerDesignFont}=require('../../api/dist/services/design-fonts.js');
const {compileScene}=require('../../api/dist/services/design-scene.js');
const {loadDesignResources}=require('../../api/dist/services/design-resources.js');
const {measureDesignText}=require('../../api/dist/services/design-text-metrics.js');
const {reviewDesign}=require('../../api/dist/services/design-review.js');
const {reviewComposition}=require('../../api/dist/services/design-composition-intent.js');
const output=path.resolve(process.argv[2]||'tmp/creative-quality');
const fonts={display:'gf-anton-400-normal',condensed:'gf-barlowcondensed-700-normal',serif:'gf-dmserifdisplay-400-normal',italic:'gf-lora-400-italic',sans:'gf-dmsans-400-normal',mono:'gf-ibmplexmono-400-normal'};
const ink='#20231F',paper='#F4F0E6',orange='#DD4B19';
const paint=hex=>({type:'solid',color:[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255).concat(1)});
const T=(id,text,x,y,w,h,size,color=ink,font='display',extra={})=>({id,kind:'text',box:[x,y,w,h],text,size,color,font_id:'font:'+fonts[font],role:'body',z_index:30,text_style:{wrap:false,line_height:1.04},...extra});
const R=(id,x,y,w,h,fill,extra={})=>({id,kind:'rect',box:[x,y,w,h],fill,z_index:10,...extra});
const P=(id,x,y,w,h,points,fill,extra={})=>({id,kind:'path',box:[x,y,w,h],fill,z_index:20,commands:points.map((p,i)=>p==='close'?{op:'close'}:{op:i?'line':'move',x:p[0],y:p[1]}),...extra});
const direction=(concept,typography,imagery,rhythm,palette)=>({concept,typography,imagery,rhythm,palette:{paper,ink,accent:orange,muted:'#697066',card:'#DDD7C9',alternate:'#E4AD37',...palette}});
const intent=(thesis,dominant_medium,focal_nodes,reading_order,negative_space,extra={})=>({thesis,dominant_medium,focal_nodes,reading_order,negative_space,overlaps:[],bleed_nodes:[],reference_adaptations:[],...extra});
const specimens=[
 {slug:'01-tipografia-em-escala',title:'Uma ideia fora da caixa',direction:direction('Pensar fora da caixa vira uma composição tipográfica que alterna compressão e expansão.','Anton em escala de cartaz, contraste com microtipografia IBM Plex Mono.','Uma caixa vetorial aberta e uma seta traduzem a ideia de ultrapassar o limite.','Três massas tipográficas próximas e um apoio separado por uma pausa.'),artboards:[{name:'Tipografia em escala',width:1080,height:1350,background:paper,intent:intent('A palavra FORA ganha largura e presença sobre um bloco de cor; a caixa aberta retoma o conceito no detalhe.','typography',['headline','outside'],['headline','outside','box-word','support'],'A pausa inferior separa a mensagem principal da explicação.'),nodes:[
   T('brand','OUTDECK / ESTÚDIO DE IDEIAS',64,52,800,32,17,ink,'mono'),R('top-rule',64,111,952,2,ink),
   T('headline','PENSE',60,145,960,250,242,ink,'display',{role:'title'}),
   R('color-field',64,426,952,363,orange),T('outside','FORA',60,383,952,395,364),T('box-word','DA CAIXA.',64,800,952,240,217),
   P('open-box',70,1110,100,88,[[0,0],[0,88],[100,88],[100,22]],undefined,{style:{stroke:{paint:paint(ink),width:4,cap:'square'},fills:[]}}),
   P('escape-arrow',115,1075,112,110,[[0,108],[104,0],[58,0],[104,0],[104,46]],undefined,{style:{stroke:{paint:paint(orange),width:7,join:'miter'},fills:[]}}),
   T('support','Uma conversa pode mudar\no formato da sua ideia.',285,1106,700,110,30,ink,'sans'),
   R('footer-rule',64,1266,952,1,ink),T('footer','PENSE. EXPERIMENTE. CRIE.',64,1289,900,30,16,ink,'mono'),
 ]}]},
 {slug:'02-editorial-e-objeto',title:'O valor está nos detalhes',direction:direction('O valor dos detalhes: uma ilustração vetorial de lápis acompanha uma composição editorial com espaço para respirar.','DM Serif Display com apoio DM Sans e pequenas legendas monoespaçadas.','Lápis construído com formas e paths editáveis, gradiente no corpo, metal e grafite.','A leitura desce pelos três blocos do título; o lápis contrapõe uma vertical levemente inclinada.'),artboards:[{name:'Editorial e objeto',width:1080,height:1350,background:paper,intent:intent('A frase editorial e o lápis nativo relacionam direção de arte ao cuidado na execução.','illustration',['line-1','pencil'],['line-1','line-2','line-3','support'],'Uma coluna estreita à esquerda e uma pausa inferior mantêm o objeto com presença.'),nodes:[
   T('brand','outdeck',78,65,500,50,37,ink,'sans'),T('edition','ATELIÊ / 002',742,79,260,30,15,ink,'mono',{text_style:{wrap:false,align:'right'}}),R('top-rule',80,157,920,1,ink),
   T('line-1','O valor',74,256,700,160,135,ink,'serif',{role:'title'}),T('line-2','está nos',74,409,700,160,135,ink,'serif'),T('line-3','detalhes.',74,562,700,175,135,orange,'serif'),
   {id:'pencil',kind:'group',box:[811,291,90,720],rotation:10,z_index:20},
   R('pencil-shadow',22,10,63,617,'#000000',{parent:'pencil',style:{opacity:.13,effects:[{type:'blur',radius:12}]},z_index:0}),
   R('eraser',7,0,70,67,'#D98E75',{parent:'pencil',radius:11}),R('ferrule',7,56,70,40,'#C2C3BB',{parent:'pencil',style:{fills:[{type:'linear_gradient',from:[0,0],to:[70,0],stops:[{offset:0,color:paint('#777C75').color},{offset:.42,color:paint('#ECECE5').color},{offset:1,color:paint('#878D83').color}]}]}}),
   R('body',7,96,70,513,'#E6AD2E',{parent:'pencil',style:{fills:[{type:'linear_gradient',from:[0,0],to:[70,0],stops:[{offset:0,color:paint('#B87816').color},{offset:.25,color:paint('#E6AD2E').color},{offset:.52,color:paint('#FFE184').color},{offset:1,color:paint('#CD9222').color}]}]}}),
   ...[66,75,84].map((y,i)=>R('ferrule-line-'+i,7,y,70,1,'#7D8179',{parent:'pencil',z_index:21})),
   R('body-spine',53,96,1.5,513,'#B87B18',{parent:'pencil',z_index:21}),
   P('wood',7,609,70,91,[[0,0],[70,0],[35,91],'close'],'#CFAD80',{parent:'pencil'}),P('wood-light',35,609,42,91,[[0,0],[42,0],[7,91],'close'],'#ECD3AE',{parent:'pencil',z_index:21}),P('graphite',30,668,24,34,[[0,0],[24,0],[12,34],'close'],ink,{parent:'pencil',z_index:22}),
   T('support','Você traz o contexto.\nA conversa encontra a forma.',80,940,645,100,29,ink,'sans'),T('note','FEITO DE IDEIAS. CUIDADO NOS DETALHES.',80,1110,850,32,15,ink,'mono'),
   R('footer-rule',80,1266,920,1,ink),T('footer','DIREÇÃO, TEXTO E OBJETOS EDITÁVEIS',80,1289,920,28,14,ink,'mono'),
 ]}]},
 {slug:'03-sistema-editorial',title:'Uma conversa, novas perspectivas',direction:direction('Perspectiva como linguagem: um eixo tipográfico compacto e um desenho vetorial de planos abertos conectam ideia e forma.','Barlow Condensed em grande escala, IBM Plex Mono para organização e DM Sans para explicação.','Planos vetoriais em perspectiva, com uma dobra visual que deixa a composição aberta.','Contraste entre uma massa escura concentrada à esquerda e uma área gráfica ampla à direita.',{paper:'#19231D',ink:'#F4F0E6',accent:'#D9F267',muted:'#BBC8AC',card:'#33402F',alternate:'#D09D80'}),artboards:[{name:'Sistema editorial horizontal',width:1600,height:900,background:'#19231D',intent:intent('Uma coluna tipográfica densa encontra um desenho de planos abertos, conectando conversa e novas perspectivas.','mixed',['headline','open-planes'],['headline','support','label'],'A área superior direita abre a composição e contrasta com o título concentrado.'),nodes:[
   T('brand','OUTDECK',70,57,500,40,23,paper,'mono'),T('index','DIREÇÃO / 003',1170,61,355,30,17,paper,'mono',{text_style:{align:'right',wrap:false}}),R('top-rule',70,115,1460,1,'#73806F'),
   T('headline','UMA\nCONVERSA.\nNOVAS\nPERSPECTIVAS.',66,180,795,510,123,paper,'condensed',{role:'title',text_style:{line_height:1.02,wrap:false}}),
   {id:'open-planes',kind:'group',box:[985,227,480,480],z_index:10},
   P('plane-back',0,0,480,390,[[70,0],[465,128],[395,385],[0,257],'close'],'#D09D80',{parent:'open-planes',z_index:5}),
   P('plane-dark',0,60,285,385,[[70,0],[280,70],[210,325],[0,255],'close'],'#33402F',{parent:'open-planes',z_index:12}),
   P('plane-bright',170,99,305,385,[[70,0],[305,75],[235,330],[0,255],'close'],'#D9F267',{parent:'open-planes',z_index:15}),
   P('fold-line',239,99,4,330,[[0,0],[0,330]],undefined,{parent:'open-planes',style:{fills:[],stroke:{paint:paint('#19231D'),width:2}},z_index:20}),
   T('support','A ideia muda quando\nvocê muda o ponto de vista.',1000,748,520,75,27,paper,'sans'),
   R('footer-rule',70,832,1460,1,'#73806F'),T('label','CRIAR É DAR OUTRA FORMA AO QUE VOCÊ IMAGINA.',70,853,1400,28,16,paper,'mono'),
 ]}]},
];

(async()=>{
 fs.mkdirSync(output,{recursive:true});const results=[];
 for(const specimen of specimens){
  const {slug,...plan}=structuredClone(specimen);let base=(await designCore({action:'create',id:randomUUID(),title:plan.title})).document;
  const ops=[];for(const variant of Object.values(fonts))ops.push(...(await registerDesignFont(variant)).operations);
  base=(await designCore({action:'apply',document:base,base_version:base.version,transaction_id:randomUUID(),actor:'user',operations:ops})).document;
  const request=randomUUID(),task=randomUUID();
  const apply=async()=>{const parts=compileScene(base,plan,request,task);return (await designCore({action:'apply',document:base,base_version:base.version,transaction_id:randomUUID(),actor:'user',operations:parts.flatMap(p=>p.operations)})).document;};
  let document=await apply();const fitted=[];
  for(const node of Object.values(document.nodes).filter(node=>node.kind==='text')){
   const measurement=await measureDesignText(document,node);if(!measurement.overflow_x&&!measurement.overflow_y)continue;
   const factor=Math.min(node.frame.w/measurement.width,node.frame.h/measurement.height)*.99;
   const target=plan.artboards[0].nodes.find(item=>item.id===node.metadata.scene_node_id);target.size*=factor;fitted.push({id:target.id,size:target.size});
  }
  if(fitted.length)document=await apply();
  const structural=await reviewDesign(document),composition=reviewComposition(document),issues=[...structural.issues,...composition.issues];
  if(structural.errors||issues.some(issue=>['TEXT_OVERFLOW','COMPOSITION_TEXT_COLLISION','OUTSIDE_ARTBOARD'].includes(issue.code)))throw Error(slug+': '+JSON.stringify(issues));
  const png=path.join(output,slug+'.png');await runDesignProcess(designBinary('export'),{document,format:'png',artboard_ids:[document.artboards[0].id],assets:await loadDesignResources(document)},['--output',png],undefined,90000);
  fs.writeFileSync(path.join(output,slug+'.outdeck'),JSON.stringify(document,null,2));fs.writeFileSync(path.join(output,slug+'.scene.json'),JSON.stringify(plan,null,2));
  results.push({slug,png,native_objects:Object.keys(document.nodes).length,fitted,issues});
 }
 const report={authorship:'Manual native art-direction specimens; not AI-generated results',ai_calls:0,results};fs.writeFileSync(path.join(output,'report.json'),JSON.stringify(report,null,2));process.stdout.write(JSON.stringify(report));
})().catch(error=>{console.error(error.message);process.exit(1);});
