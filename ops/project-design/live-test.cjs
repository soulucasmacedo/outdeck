// Run only inside the API container: the existing token never leaves it.
const fs=require('node:fs'),assert=require('node:assert/strict'),{createRequire}=require('node:module');
const {Pool}=createRequire('/app/package.json')('pg');
const file='/tmp/outdeck-project-design-live-20261006.json';
const call=async(route,method='GET',body)=>{
 const r=await fetch('http://127.0.0.1:8084/api/v1'+route,{method,headers:{Authorization:'Bearer '+process.env.OUTDECK_API_TOKEN,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(30000)});
 const data=await r.json();if(!r.ok)throw new Error('API HTTP '+r.status+' '+String(data.message??data.error??''));return data;
};
(async()=>{
 let state=fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')):null;
 if(process.argv.includes('--start')){
  assert.equal(state,null,'A prova já foi iniciada.');
  const config=await call('/studio/config');assert.equal(config.pipeline,'reference-v5');
  const palette={background:'F4EDE2',ink:'382824',primary:'7A3444',secondary:'A96D58'};
  const theme={design_family:'auto',style_selection:'agent',brand_palette:palette};
  const project=await call('/projects','POST',{name:'Validação visual - direção por projeto',description:'Prova de produção de 6 de outubro: fontes contextuais, hierarquia de cores e composição.',settings:{themeConfig:theme}});
  const presentation=await call('/projects/'+project.id+'/presentations','POST',{title:'Linha Clara: estratégia e criação',themeConfig:theme});
  state={projectId:project.id,presentationId:presentation.id,palette,startedAt:new Date().toISOString()};fs.writeFileSync(file,JSON.stringify(state),{mode:0o600});
  const source='Esta é uma proposta de piloto, sem resultados já alcançados. Escopo: uma campanha de lançamento com três frentes de trabalho: estratégia de mensagem, fotografia de produto e conteúdo editorial. Sequência proposta: descoberta → planejamento → produção → revisão humana. A equipe do cliente aprova as entregas antes de publicar. O piloto será avaliado pela clareza da mensagem, coerência da marca e quantidade de revisões. Não há dados históricos, depoimentos, orçamento ou prazos definidos. Benefícios são hipóteses a validar.';
  const brief={title:'Linha Clara: estratégia e criação',objective:'Apresentar uma proposta de piloto para organizar a comunicação de uma marca de produtos artesanais.',audience:'Fundadores de marcas de produtos artesanais e gestores de marketing.',keyMessage:'Uma direção clara conecta mensagem, fotografia e conteúdo. O piloto deve validar essa coerência com revisão humana.',sourceMaterial:source,callToAction:'Aprovar o piloto e definir a campanha, os responsáveis e os critérios de revisão.',tone:'Elegante, acolhedor e editorial',visualDirection:'Identidade sofisticada com tipografia display elegante e texto legível. Avalie uma fonte serifada para os títulos se a geometria da referência comportar. Fotografia de materiais, produtos e bastidores criativos. O processo deve ser fácil de percorrer; combine um módulo complementar somente se ajudar a explicar a sequência. Preserve a identidade principal e o respiro.',slideCount:8,themeConfig:theme,assets:[]};
  brief.prompt=['Título: '+brief.title,'Objetivo: '+brief.objective,'Público: '+brief.audience,'Mensagem: '+brief.keyMessage,'Referências: '+source,'Ação: '+brief.callToAction,'Direção visual: '+brief.visualDirection].join('\n\n');
  const result=await call('/presentations/'+presentation.id+'/generate','POST',brief);state.jobId=result.jobId;fs.writeFileSync(file,JSON.stringify(state),{mode:0o600});
 }
 assert.ok(state?.jobId,'Prova não iniciada.');
 const result=await call('/jobs/'+state.jobId);
 const report={jobId:state.jobId,presentationId:state.presentationId,status:result.job.status,progress:result.job.progressPercentage,currentStep:result.job.currentStep,error:result.job.errorMessage};
 if(result.job.status==='COMPLETED'){
  const pool=new Pool({connectionString:process.env.DATABASE_URL});let metadata;
  try{metadata=(await pool.query('SELECT result_metadata FROM jobs WHERE id=$1',[state.jobId])).rows[0].result_metadata;}finally{await pool.end();}
  const manifest=metadata.manifest;assert.deepEqual(manifest.theme_config.brand_palette,state.palette);assert.equal(manifest.presentation_spec.slides.length,8);
  assert.ok(manifest.design_direction.typography.font_ids.length>=2&&manifest.design_direction.typography.font_ids.length<=3);
  assert.equal(manifest.design_audit.canvas.text_overlap,'passed');
  if(state.mediaRetryJobId)assert.ok(manifest.design_audit.canvas.distinct_photos>=2,'O reteste precisa incluir fotos selecionadas pelo fluxo real.');
  const renderedText=manifest.presentation_spec.slides.flatMap(s=>[...s.elements.filter(e=>e.type==='text').map(e=>e.text),s.speaker_notes??'']).join(' ');
  assert.ok(!/email@exemplo\.com|example\.com|Metadado interno/i.test(renderedText),'O deck contém placeholder ou metadado interno.');
  if(state.finalRetryJobId)assert.ok(!/[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+/i.test(renderedText),'O briefing de teste não contém contato.');
  report.direction=manifest.design_direction;report.canvas=manifest.design_audit.canvas;report.validation=metadata.validation;
  const p=await call('/presentations/'+state.presentationId);report.files=p.files.filter(f=>f.downloadUrl.includes('/'+state.jobId+'/')).length;assert.equal(report.files,10);
 }
 fs.writeFileSync('/tmp/outdeck-project-design-live-report.json',JSON.stringify(report,null,2),{mode:0o600});console.log(JSON.stringify(report));
})().catch(e=>{console.error(e.message);process.exitCode=1;});
