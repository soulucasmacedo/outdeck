const fs=require('node:fs'),assert=require('node:assert/strict'),{createRequire}=require('node:module');
const {Pool}=createRequire('/app/package.json')('pg');
const original='827c96f1-007c-44a2-9f84-b716649e7d96',stateFile='/tmp/outdeck-recovery-827c96f1-20261006.json';
const headers={Authorization:'Bearer '+process.env.OUTDECK_API_TOKEN,'Content-Type':'application/json'};
const call=async(route,method='GET',body)=>{
 const response=await fetch('http://127.0.0.1:8084/api/v1'+route,{method,headers,...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(30000)});
 const data=await response.json();if(!response.ok)throw new Error('OutDeck API HTTP '+response.status+' '+String(data.message??data.error??'falha'));
 return data;
};
(async()=>{
 let state=fs.existsSync(stateFile)?JSON.parse(fs.readFileSync(stateFile,'utf8')):null;
 if(process.argv.includes('--start')){
  assert.equal(state,null,'Recovery was already started');
  const pool=new Pool({connectionString:process.env.DATABASE_URL});let row;
  try{row=(await pool.query('SELECT presentation_id,status,input_payload FROM jobs WHERE id=$1',[original])).rows[0];}finally{await pool.end();}
  assert.ok(row,'Original job not found');assert.equal(row.status,'FAILED');
  const result=await call('/presentations/'+row.presentation_id+'/generate','POST',row.input_payload);
  state={originalJobId:original,presentationId:row.presentation_id,jobId:result.jobId,startedAt:new Date().toISOString()};
  fs.writeFileSync(stateFile,JSON.stringify(state),{mode:0o600});
 }
 assert.ok(state?.jobId,'Recovery not started');
 const result=await call('/jobs/'+state.jobId);
 const report={originalJobId:original,jobId:state.jobId,status:result.job.status,progress:result.job.progressPercentage,currentStep:result.job.currentStep,error:result.job.errorMessage};
 if(result.job.status==='COMPLETED'){
  const presentation=await call('/presentations/'+state.presentationId);
  const files=presentation.files.filter(file=>file.downloadUrl.includes('/'+state.jobId+'/'));
  report.files=files.length;report.downloads=files.map(file=>({type:file.fileType??file.type,size:file.sizeBytes??file.size_bytes}));
 }
 console.log(JSON.stringify(report));
})().catch(error=>{console.error(error.message);process.exitCode=1;});
