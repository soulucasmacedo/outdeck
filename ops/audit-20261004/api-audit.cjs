const fs=require('node:fs'),crypto=require('node:crypto');
const {getClient,closePool}=require('/app/dist/db/index.js');
const base='https://outdeck.figueira.cloud';
const directory='/tmp/outdeck-audit';fs.mkdirSync(directory,{recursive:true,mode:0o700});
const headers={Authorization:`Bearer ${process.env.OUTDECK_API_TOKEN}`};
const internalHeaders={'X-Internal-Token':process.env.INTERNAL_API_TOKEN};
const results=[];const owned={};
const record=(id,passed,detail)=>{results.push({id,passed,detail});console.log(JSON.stringify({id,passed,detail}));};
const assert=(condition,message)=>{if(!condition)throw new Error(message);};
async function request(path,{status=200,auth=true,internal=false,json,method='GET',...options}={}){
 const reqHeaders={...(auth?(internal?internalHeaders:headers):{}),...(json?{'Content-Type':'application/json'}:{}),...options.headers};
 const response=await fetch(new URL(path,path.startsWith('/internal/')?'http://127.0.0.1:8084':base),{method,headers:reqHeaders,body:json?JSON.stringify(json):options.body,redirect:'error',signal:AbortSignal.timeout(30000)});
 assert(response.status===status,`${method} ${path} expected HTTP ${status}, received ${response.status}`);
 return response;
}
async function data(path,options){return (await request(path,options)).json();}
async function check(id,fn){try{const detail=await fn();record(id,true,detail??null);}catch(error){record(id,false,error.message.replace(/Bearer\s+\S+/g,'[redacted]'));}}
async function downloadJob(jobId,label){
 const detail=await data(`/api/v1/jobs/${jobId}`);assert(detail.job.status==='COMPLETED','Job is not completed');
 const folder=`${directory}/${label}`;fs.mkdirSync(folder,{recursive:true,mode:0o700});
 assert(detail.files.length===10,'Expected 10 artifacts');
 for(const file of detail.files){
  const url=new URL(file.downloadUrl,base);assert(url.origin===base,'Unexpected file origin');
  const buffer=Buffer.from(await (await request(url.pathname)).arrayBuffer());
  assert(buffer.length===Number(file.sizeBytes),'Artifact size mismatch');
  assert(crypto.createHash('sha256').update(buffer).digest('hex')===file.sha256,'Artifact checksum mismatch');
  const name=file.fileType==='slide_thumbnail'?`slide_${file.slideIndex}.png`:file.fileType==='pdf'?'deck.pdf':'deck.pptx';
  fs.writeFileSync(`${folder}/${name}`,buffer,{mode:0o600});
 }
 fs.writeFileSync(`${folder}/job.json`,JSON.stringify(detail),{mode:0o600});
 return {jobId,files:detail.files.length,previews:detail.files.filter(f=>f.fileType==='slide_thumbnail').length,bytes:detail.files.reduce((sum,f)=>sum+Number(f.sizeBytes),0),allChecksumsMatch:true};
}
async function cleanup(){
 if(owned.jobId){
  const detail=await data(`/api/v1/jobs/${owned.jobId}`);
  if(['COMPLETED','FAILED','TIMED_OUT','CANCELLED'].includes(detail.job.status)){
   const deleted=await data(`/api/v1/jobs/${owned.jobId}`,{method:'DELETE'});
   assert(!fs.existsSync(`/app/storage/generated/${owned.jobId}`),'Generated directory survived deletion');
   assert(!fs.existsSync(`/app/storage/scratch/${owned.jobId}`),'Scratch directory survived deletion');
   record('delete_job_and_storage',true,{...deleted,directoryRemoved:true});
  }else throw new Error('Audit generation is still active; preserving it for inspection');
 }
 if(owned.presentationId){await data(`/api/v1/presentations/${owned.presentationId}`,{method:'DELETE'});await request(`/api/v1/presentations/${owned.presentationId}`,{status:404});record('delete_presentation',true,{presentationId:owned.presentationId,notFoundAfterDelete:true});}
 if(owned.assetId){await data(`/api/v1/media/assets/${owned.assetId}`,{method:'DELETE'});record('delete_uploaded_asset',true,{assetId:owned.assetId});}
 if(owned.projectId){
  const client=await getClient();try{const r=await client.query("DELETE FROM projects WHERE id=$1 AND name=$2 AND NOT EXISTS(SELECT 1 FROM presentations WHERE project_id=$1) RETURNING id",[owned.projectId,owned.projectName]);assert(r.rowCount===1,'Audit project cleanup did not delete exactly one owned fixture');record('cleanup_audit_project',true,{projectId:owned.projectId});}finally{client.release();}
 }
}
(async()=>{
 await check('public_health',async()=>{const health=await data('/health',{auth:false});return {status:health.status??health.ok??'ok'};});
 for(const [id,path,options] of [
 ['auth_library','/api/v1/presentations',{auth:false,status:401}],
 ['auth_download','/api/v1/download/5c2d1f8c-21f1-4b04-aaea-befd5a051d32/deck.pdf',{auth:false,status:401}],
 ['auth_internal','/internal/n8n/callbacks',{auth:false,method:'POST',json:{},status:401}],
 ['invalid_job_id','/api/v1/jobs/not-a-uuid',{status:400}],
 ['invalid_presentation_id','/api/v1/presentations/not-a-uuid',{status:400}],
 ['invalid_pexels_query','/api/v1/media/pexels/search?q=x',{status:400}],
 ['invalid_internal_callback','/internal/n8n/callbacks',{internal:true,method:'POST',json:{jobId:'not-a-uuid',status:'WRONG'},status:400}],
 ['invalid_access_token','/api/v1/presentations',{headers:{Authorization:'Bearer invalid-audit-token'},status:401}]
 ])await check(id,async()=>{await request(path,options);return {expectedStatus:options.status};});
 await check('studio_config',async()=>{const c=await data('/api/v1/studio/config');fs.writeFileSync(`${directory}/config.json`,JSON.stringify(c),{mode:0o600});assert(c.families?.length===7,'Expected seven design families');return {families:c.families.map(f=>f.id),pipeline:c.pipeline,media:c.media,limits:c.limits};});
 await check('database_overview',async()=>{const overview=await data('/api/v1/overview');fs.writeFileSync(`${directory}/overview.before.json`,JSON.stringify(overview),{mode:0o600});return {totals:overview.totals,statusCounts:overview.statusCounts};});
 await check('library_pagination',async()=>{const p=await data('/api/v1/presentations?limit=2&offset=0');const q=await data('/api/v1/presentations?limit=2&offset=2');assert(p.items.length<=2&&q.items.length<=2,'Pagination ignored');assert(p.meta.total===q.meta.total&&!p.items.some(a=>q.items.some(b=>a.id===b.id)),'Pagination duplicates');return {total:p.meta.total,first:p.items.length,second:q.items.length};});
 await check('job_filters',async()=>{const p=await data('/api/v1/jobs?status=COMPLETED&limit=3');assert(p.items.every(j=>j.status==='COMPLETED'),'Status filter ignored');return {returned:p.items.length,total:p.meta.total};});
 await check('presentation_revision_and_history',async()=>{const p=await data('/api/v1/presentations/32acbfab-ac5a-489a-a629-828c36e3833c');assert(p.presentation.status==='ready'&&p.presentation.slideCount===8&&p.files.length===10,'Current presentation is inconsistent');assert(p.jobs.some(j=>j.id==='5c2d1f8c-21f1-4b04-aaea-befd5a051d32'&&j.status==='COMPLETED'),'Completed generation missing');return {status:p.presentation.status,slides:p.presentation.slideCount,files:p.files.length,attempts:p.jobs.length};});
 await check('late_callback_ignored',async()=>{const r=await data('/internal/n8n/callbacks',{internal:true,method:'POST',json:{jobId:'5c2d1f8c-21f1-4b04-aaea-befd5a051d32',status:'DISPATCHED',progress:10,message:'Auditoria de idempotencia'}});assert(r.ignored&&r.status==='COMPLETED','Terminal job was changed');return {ignored:r.ignored,status:r.status};});
 await check('recovered_generation_artifacts',()=>downloadJob('5c2d1f8c-21f1-4b04-aaea-befd5a051d32','recovered'));
 await check('pexels_search',async()=>{const p=await data('/api/v1/media/pexels/search?q=marketing%20team%20office&per_page=3');assert(p.photos?.length>0,'Pexels did not return photos');return {photos:p.photos.length,credits:p.photos.every(p=>Boolean(p.photographer))};});
 await check('cloudinary_catalog',async()=>{const c=await data('/api/v1/media/cloudinary/textures');const items=c.textures??c.resources??c.items??[];return {keys:Object.keys(c),textures:items.length};});
 await check('svg_catalog',async()=>{const c=await data('/internal/design/svg/search?q=automation&limit=3',{internal:true});return {keys:Object.keys(c),candidates:(c.assets??c.items??c.results??c.svgs??[]).length};});
 try{
  await check('upload_image',async()=>{const image=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+yQ10AAAAASUVORK5CYII=','base64');const asset=await data('/api/v1/media/uploads',{method:'POST',status:201,body:image,headers:{'Content-Type':'application/octet-stream'}});owned.assetId=asset.asset_id;assert(asset.source==='upload'&&asset.storage_key?.startsWith('assets/'),'Upload reference is incomplete');const bytes=Buffer.from(await (await request(`/api/v1/media/assets/${asset.asset_id}`)).arrayBuffer());assert(bytes.equals(image),'Uploaded image changed');return {assetId:asset.asset_id,bytes:bytes.length};});
  owned.projectName='Auditoria temporaria OutDeck 20261004';
  const project=await data('/api/v1/projects',{method:'POST',status:201,json:{name:owned.projectName,description:'Fixture temporaria criada e removida pela validacao autorizada.'}});owned.projectId=project.id;
  const presentation=await data(`/api/v1/projects/${project.id}/presentations`,{method:'POST',status:201,json:{title:'Um piloto para recuperar tempo de criacao',themeConfig:{design_family:'campaign_cream'}}});owned.presentationId=presentation.id;
  record('create_project_presentation',true,{projectId:project.id,presentationId:presentation.id});
  const payload={title:'Um piloto para recuperar tempo de criação',objective:'Apresentar uma proposta de piloto de automação da produção de conteúdo, com revisão humana e critérios claros para decidir se vale ampliar o projeto.',audience:'Gestores de marketing e equipes de criação',keyMessage:'Automatizar tarefas repetitivas é uma hipótese para liberar tempo criativo. O piloto precisa avaliar tempo, retrabalho e qualidade antes de qualquer expansão.',sourceMaterial:'1. Contexto: A proposta considera testar tarefas repetitivas do briefing à aprovação. Não existem resultados comprovados nem dados históricos fornecidos. Nenhum ganho deve ser tratado como garantia.\n\n2. Escopo: O teste começa com uma campanha e materiais definidos pela equipe. O objetivo é observar o funcionamento de um fluxo enxuto antes de ampliar a automação para outras campanhas.\n\n3. Fluxo: recebimento do briefing → organização das informações → geração de rascunhos com IA → revisão humana → aprovação → encaminhamento para publicação.\n\n4. Responsabilidades: A equipe deve indicar quem revisa cada rascunho, quem aprova o material e quem encaminha o conteúdo aprovado. Não há nomes, cargos individuais ou prazos definidos.\n\n5. Indicadores: Registrar tempo entre briefing e aprovação, quantidade de revisões, volume de materiais aprovados e avaliação de qualidade pela equipe. Esses indicadores servem para discutir o teste, sem inventar metas numéricas.\n\n6. Revisão humana: A revisão precisa conferir coerência com o briefing, adequação ao público e consistência da mensagem. A aprovação continua sob responsabilidade humana durante o piloto.\n\n7. Decisão: A equipe deve discutir os indicadores observados e os problemas encontrados. A ampliação depende dessa discussão e não está aprovada automaticamente.\n\n8. Ação final: Aprovar o piloto, escolher uma campanha de teste, designar responsáveis e acordar critérios de sucesso. Não inventar percentuais, preços, cronogramas, fontes externas, depoimentos ou cases.',callToAction:'Aprovar o piloto, escolher a campanha, indicar responsáveis e definir critérios de sucesso.',tone:'Direto e provocador, com benefícios descritos como hipóteses.',slideCount:8,themeConfig:{design_family:'campaign_cream'}};
  await check('invalid_family_no_job',async()=>{await request(`/api/v1/presentations/${presentation.id}/generate`,{method:'POST',json:{...payload,themeConfig:{design_family:'unknown-family'}},status:400});return {status:400};});
  const queued=await data(`/api/v1/presentations/${presentation.id}/generate`,{method:'POST',json:payload,status:202});owned.jobId=queued.jobId;
  fs.writeFileSync(`${directory}/fixture.json`,JSON.stringify(owned),{mode:0o600});
  record('enqueue_generation',true,{jobId:owned.jobId,family:'campaign_cream'});
  await check('concurrent_generation_blocked',async()=>{const r=await data(`/api/v1/presentations/${presentation.id}/generate`,{method:'POST',json:payload,status:409});assert(r.jobId===owned.jobId,'Concurrent request did not return active job');return {status:409,sameActiveJob:true};});
  await check('delete_active_presentation_blocked',async()=>{await request(`/api/v1/presentations/${presentation.id}`,{method:'DELETE',status:409});return {status:409};});
  await check('delete_active_job_blocked',async()=>{await request(`/api/v1/jobs/${owned.jobId}`,{method:'DELETE',status:409});return {status:409};});
  let last='';let detail;
  for(let attempt=0;attempt<90;attempt++){
   detail=await data(`/api/v1/jobs/${owned.jobId}`);
   if(detail.job.status!==last){last=detail.job.status;console.log(JSON.stringify({generationStatus:last,progress:detail.job.progressPercentage}));}
   if(['COMPLETED','FAILED','TIMED_OUT','CANCELLED'].includes(last))break;
   await new Promise(resolve=>setTimeout(resolve,5000));
  }
  await check('generation_end_to_end',async()=>{assert(detail.job.status==='COMPLETED',`Generation ended ${detail.job.status}: ${detail.job.errorMessage??''}`);const p=await data(`/api/v1/presentations/${presentation.id}`);assert(p.presentation.status==='ready'&&p.presentation.slideCount===8&&p.presentation.currentRevisionId===detail.job.revisionId,'Presentation did not point to completed revision');return {jobId:owned.jobId,status:detail.job.status,events:detail.events.length,family:detail.job.designFamily};});
  if(detail.job.status==='COMPLETED')await check('new_generation_artifacts',()=>downloadJob(owned.jobId,'new-generation'));
 }catch(error){record('fixture_test',false,error.message);}
 finally{try{await cleanup();}catch(error){record('fixture_cleanup',false,error.message);}}
 const overview=await data('/api/v1/overview');fs.writeFileSync(`${directory}/overview.after.json`,JSON.stringify(overview),{mode:0o600});
 fs.writeFileSync(`${directory}/results.json`,JSON.stringify({time:new Date().toISOString(),passed:results.filter(r=>r.passed).length,failed:results.filter(r=>!r.passed).length,results,ownedFixture:owned,overview:overview.totals},null,2),{mode:0o600});
 console.log(JSON.stringify({passed:results.filter(r=>r.passed).length,failed:results.filter(r=>!r.passed).length,finalTotals:overview.totals}));
 await closePool();
})().catch(async error=>{console.error(error.message);await closePool();process.exitCode=1;});
