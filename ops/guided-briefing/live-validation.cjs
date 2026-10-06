const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const {createRequire}=require('node:module'),{Pool}=createRequire('/app/package.json')('pg');
const base='http://127.0.0.1:8084',headers={Authorization:'Bearer '+process.env.OUTDECK_API_TOKEN,'Content-Type':'application/json'};
const stateFile='/tmp/outdeck-guided-briefing-test-state.json',out='/tmp/outdeck-guided-briefing-artifacts';
const projectName='Validação própria — briefing guiado 20261005',fixture=JSON.parse(fs.readFileSync('/tmp/outdeck-guided-briefing-fixture.json','utf8'));
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
async function call(route,method='GET',data){const res=await fetch(base+'/api/v1'+route,{method,headers,...(data?{body:JSON.stringify(data)}:{}),signal:AbortSignal.timeout(30000)});const json=await res.json();if(!res.ok)throw new Error(route+' HTTP '+res.status+' '+JSON.stringify(json));return json;}
const save=state=>fs.writeFileSync(stateFile,JSON.stringify(state,null,2));
(async()=>{
 fs.mkdirSync(out,{recursive:true});let state=fs.existsSync(stateFile)?JSON.parse(fs.readFileSync(stateFile,'utf8')):{};
 if(process.argv.includes('--start')||process.argv.includes('--retry')){
  if(process.argv.includes('--retry')){assert.ok(uuid.test(state.jobId));const previous=await call('/jobs/'+state.jobId);assert.equal(previous.job.status,'FAILED');state.previousJobs=[...(state.previousJobs??[]),state.jobId];state.previousErrors=[...(state.previousErrors??[]),previous.job.errorMessage];save(state);}
  else assert.ok(!state.jobId,'Fixture already started');
  if(!state.projectId){const project=await call('/projects','POST',{name:projectName,description:'Fixture criada para validar o quiz, a persistência e a geração. Será removida após a conferência.'});state.projectId=project.id;save(state);}
  if(!state.presentationId){const pres=await call('/projects/'+state.projectId+'/presentations','POST',{title:fixture.title,themeConfig:fixture.themeConfig});state.presentationId=pres.id;save(state);}
  const invalid=await fetch(base+'/api/v1/presentations/'+state.presentationId+'/generate',{method:'POST',headers,body:JSON.stringify({...fixture,questionnaire:{...fixture.questionnaire,presentationType:'invalid'}})});assert.equal(invalid.status,400);state.invalidQuizRejected=true;save(state);
  const job=await call('/presentations/'+state.presentationId+'/generate','POST',fixture);state.jobId=job.jobId;state.startedAt=new Date().toISOString();save(state);
 }
 for(const key of ['jobId','projectId','presentationId'])assert.ok(uuid.test(state[key]),'Invalid owned '+key);
 const [job,pres,project,config]=await Promise.all([call('/jobs/'+state.jobId),call('/presentations/'+state.presentationId),call('/projects/'+state.projectId),call('/studio/config')]);
 assert.equal(project.name,projectName);assert.equal(project.presentationCount,1);assert.equal(pres.presentation.title,fixture.title);assert.equal(config.pipeline,'reference-v5');
 assert.deepEqual(job.brief.questionnaire,fixture.questionnaire);assert.deepEqual(pres.brief.questionnaire,fixture.questionnaire);assert.equal(job.brief.prompt,fixture.prompt);
 assert.deepEqual(pres.presentation.themeConfig.brand_palette,fixture.themeConfig.brand_palette);assert.equal(pres.presentation.themeConfig.style_selection,'agent');
 const pool=new Pool({connectionString:process.env.DATABASE_URL});let row;
 try{const data=await pool.query('SELECT j.input_payload,j.result_metadata,r.snapshot_spec FROM jobs j LEFT JOIN revisions r ON r.id=j.revision_id WHERE j.id=$1 AND j.presentation_id=$2',[state.jobId,state.presentationId]);row=data.rows[0];assert.deepEqual(row.input_payload.questionnaire,fixture.questionnaire);assert.equal(row.input_payload.prompt,fixture.prompt);}
 finally{await pool.end();}
 state.status=job.job.status;state.progress=job.job.progressPercentage;state.error=job.job.errorMessage;state.questionnairePersisted=true;state.promptRetained=true;state.family=pres.presentation.themeConfig.resolved_design_family;save(state);
 const result={jobId:state.jobId,presentationId:state.presentationId,status:state.status,progress:state.progress,invalidQuizRejected:state.invalidQuizRejected,questionnairePersisted:true,promptRetained:true,paletteRetained:true,family:state.family,files:pres.files.length,error:state.error,previousJobs:state.previousJobs??[],previousErrors:state.previousErrors??[]};
 if(process.argv.includes('--capture')){
  assert.equal(state.status,'COMPLETED');assert.equal(pres.files.length,fixture.slideCount+2);
  const canvas=row.snapshot_spec?.presentation_spec;assert.equal(canvas?.slides?.length,fixture.slideCount);
  const files=[];
  for(const file of pres.files){
   const prefix='/api/v1/download/'+state.jobId+'/';assert.ok(file.downloadUrl.startsWith(prefix));const name=path.basename(file.downloadUrl);assert.ok(/^(deck\.(pdf|pptx)|slide_[0-7]\.png)$/.test(name),name);
   const res=await fetch(base+file.downloadUrl,{headers,signal:AbortSignal.timeout(30000)});assert.ok(res.ok);const bytes=Buffer.from(await res.arrayBuffer());assert.equal(bytes.length,file.sizeBytes);
   if(name.endsWith('.pdf'))assert.ok(bytes.subarray(0,5).toString()==='%PDF-');if(name.endsWith('.pptx'))assert.equal(bytes.subarray(0,2).toString(),'PK');
   fs.writeFileSync(path.join(out,name),bytes);files.push({name,bytes:bytes.length,sha256:crypto.createHash('sha256').update(bytes).digest('hex')});
  }
  fs.writeFileSync(path.join(out,'canvas.json'),JSON.stringify(canvas,null,2));
  const manifest=path.join('/app/storage/generated',state.jobId,'manifest.json');if(fs.existsSync(manifest))fs.copyFileSync(manifest,path.join(out,'manifest.json'));
  result.downloaded=files;result.slideCount=canvas.slides.length;result.questionnaireFields=Object.keys(fixture.questionnaire).length;state.captured=true;save(state);
 }
 if(process.argv.includes('--capture-failure')){assert.equal(state.status,'FAILED');assert.equal(pres.files.length,0);result.questionnaireFields=Object.keys(fixture.questionnaire).length;result.renderingReached=false;state.captured=true;save(state);}
 fs.writeFileSync(path.join(out,'validation.json'),JSON.stringify(result,null,2));console.log(JSON.stringify(result));
})().catch(e=>{console.error(e.message);process.exitCode=1});
