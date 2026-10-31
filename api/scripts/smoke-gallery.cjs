// Candidate API smoke test. Creates only an explicitly named synthetic validation deck.
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs');
const { query,closePool } = require('../dist/db/index.js');
const { CHART_TYPES } = require('@outdeck/deck-model');
const origin = process.env.SMOKE_API_ORIGIN || 'http://127.0.0.1:8084';
const headers = { Authorization:`Bearer ${process.env.OUTDECK_API_TOKEN}`,'Content-Type':'application/json' };
async function api(path,body,method=body ? 'POST' : 'GET') {
  const r=await fetch(`${origin}/api/v1${path}`,{method,headers,...(body ? {body:JSON.stringify(body)} : {})});
  const value=await r.json();
  if(!r.ok) throw new Error(`Smoke HTTP ${r.status}: ${JSON.stringify(value).slice(0,300)}`);
  return value;
}
function chartData(type) {
  if (type==='gauge') return {value:76,max:100};
  if (['scatter','bubble'].includes(type)) return {points:[{x:10,y:20,size:5,label:'A'},{x:25,y:35,size:9,label:'B'},{x:40,y:28,size:7,label:'C'}],x_label:'Investimento',y_label:'Retorno'};
  if (['treemap','sunburst'].includes(type)) return {tree:[{name:'Produto',children:[{name:'Plano A',value:60},{name:'Plano B',value:40}]},{name:'Serviços',value:45}]};
  if (type==='sankey') return {nodes:[{name:'Entrada'},{name:'Produto'},{name:'Serviços'},{name:'Receita'}],links:[{source:'Entrada',target:'Produto',value:60},{source:'Entrada',target:'Serviços',value:40},{source:'Produto',target:'Receita',value:50},{source:'Serviços',target:'Receita',value:35}]};
  if (type==='waterfall') return {categories:['Inicial','Ganhos','Perdas'],series:[{name:'Receita',values:[100,40,-15]}],waterfall_total:true};
  if (type==='progress') return {categories:['Receita','Clientes','Satisfação'],series:[{name:'Meta atingida',values:[78,92,85]}],max:100,value_suffix:'%'};
  if (type==='combo') return {categories:['Jan','Fev','Mar'],series:[{name:'Receita',values:[80,110,125],kind:'bar'},{name:'Margem',values:[25,30,28],kind:'line',axis:'right'}],show_legend:true};
  const one=['pie','doughnut','rose','funnel'].includes(type);
  return {categories:['Janeiro','Fevereiro','Março'],series:[{name:'Realizado',values:[80,110,125]},...(!one ? [{name:'Meta',values:[100,115,130]}] : [])],show_legend:!one,highlight:2};
}
(async()=>{
  const project=await api('/projects',{name:'Validação técnica · confiabilidade',description:'Dados sintéticos. Galeria de regressão de gráficos.'});
  const presentation=await api(`/projects/${project.id}/presentations`,{title:'Galeria · 21 gráficos × 3 acabamentos'});
  const slides=[];
  for(const design of ['editorial','bold','minimal']) for(const type of CHART_TYPES) {
    const id=randomUUID();
    slides.push({id,title:`${type} · ${design}`,layout_type:'freeform',speaker_notes:'Dados sintéticos de validação.',background_color:design==='bold'?'151B2A':'F4EDE2',elements:[
      {id:`title-${id}`,type:'text',text:`${type.toUpperCase()} · ${design}`,font_role:'heading',font_size:24,font_face:'Poppins',color:design==='bold'?'F4EDE2':'382824',bold:true,italic:false,align:'left',valign:'top',margin:0,frame:{x:400000,y:250000,w:11000000,h:600000},style:{z_index:2,rotation:0,opacity:1}},
      {id:`chart-${id}`,type:'chart',chart_type:type,design,title:'Resultados de referência',show_values:true,frame:{x:500000,y:1100000,w:11000000,h:5100000},style:{z_index:1,rotation:0,opacity:1},...chartData(type)}
    ]});
  }
  const deck={schema:'outdeck.deck/2',title:presentation.title,size:{w:12192000,h:6858000},theme:{aspect_ratio:'16:9',design_family:'rounded_brand',font_display:'Barlow Condensed',font_header:'Poppins',font_body:'Manrope',primary_color:'7A3444',secondary_color:'A96D58',background_color:'F4EDE2',brand_palette:{primary:'7A3444',secondary:'A96D58',background:'F4EDE2',ink:'382824'}},slides};
  await query('INSERT INTO documents(presentation_id,doc) VALUES ($1,$2)',[presentation.id,JSON.stringify(deck)]);
  const result=await api(`/presentations/${presentation.id}/document/export`,{base_version:0});
  const meta={projectId:project.id,presentationId:presentation.id,jobId:result.jobId,slides:slides.length};
  fs.writeFileSync('/tmp/outdeck-reliability-gallery.json',JSON.stringify(meta));
  console.log(JSON.stringify(meta));
  let completed=false;
  for(let i=0;i<150;i++) {
    const state=await api(`/jobs/${result.jobId}`);
    const job=state.job;
    if (job.status==='COMPLETED') { assert.ok(state.files?.length>0); console.log(JSON.stringify({status:job.status,files:state.files.length}));completed=true;break; }
    if (['FAILED','TIMED_OUT','CANCELLED'].includes(job.status)) throw new Error(`Gallery export ${job.status}: ${job.errorMessage}`);
    await new Promise(resolve=>setTimeout(resolve,2000));
  }
  assert.ok(completed,'Export did not finish within five minutes');
})().catch(e=>{console.error(e.message);process.exitCode=1;}).finally(()=>closePool());
