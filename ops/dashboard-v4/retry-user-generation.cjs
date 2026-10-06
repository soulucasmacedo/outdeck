const fs = require('node:fs');
const {getClient,closePool} = require('/app/dist/db/index.js');
const originalJobId = 'be1b3a56-9bf7-4da8-b1b4-e448323aa9a6';
const previousJobId = 'ad6f20fb-9295-4b25-b090-42625a0b9937';
const presentationId = '32acbfab-ac5a-489a-a629-828c36e3833c';
const headers = {Authorization:`Bearer ${process.env.OUTDECK_API_TOKEN}`,'Content-Type':'application/json'};
const base = 'http://127.0.0.1:8084/api/v1';
async function request(path,options={}) {
  const response = await fetch(base+path,{headers,signal:AbortSignal.timeout(20000),...options});
  if(!response.ok) throw new Error(`API request failed: HTTP ${response.status}`);
  return response.json();
}
(async()=>{
  const client = await getClient();
  let payload;
  try {
    const {rows} = await client.query(`SELECT j.status,j.presentation_id,j.input_payload,p.active_job_id,
      (SELECT id FROM jobs latest WHERE latest.presentation_id=p.id ORDER BY created_at DESC LIMIT 1) latest_job_id,
      (SELECT status FROM jobs latest WHERE latest.presentation_id=p.id ORDER BY created_at DESC LIMIT 1) latest_job_status
      FROM jobs j JOIN presentations p ON p.id=j.presentation_id WHERE j.id=$1`,[originalJobId]);
    const row = rows[0];
    if(!row || row.status!=='FAILED' || row.presentation_id!==presentationId || row.active_job_id || row.latest_job_id!==previousJobId || row.latest_job_status!=='FAILED') throw new Error('The presentation changed since the incident; stopping the recovery retry.');
    if(!/pptx-generate-reference-v4\/?$/.test(process.env.N8N_WEBHOOK_URL||'')) throw new Error('Unexpected webhook route');
    payload = row.input_payload;
  } finally { client.release(); await closePool(); }
  const queued = await request(`/presentations/${presentationId}/generate`,{method:'POST',body:JSON.stringify(payload)});
  const jobId = queued.jobId;
  fs.writeFileSync('/tmp/outdeck-callback-fix-retry.json',JSON.stringify({jobId,presentationId,originalJobId}),{mode:0o600});
  console.log(JSON.stringify({jobId,presentationId,originalJobId,duplicatePresentation:false}));
  let last = '';
  for(let attempt=0;attempt<120;attempt++) {
    const detail = await request(`/jobs/${jobId}`);
    if(detail.job.status!==last) {
      last = detail.job.status;
      console.log(JSON.stringify({jobId,status:last,progress:detail.job.progressPercentage}));
    }
    if(['COMPLETED','FAILED','CANCELLED','TIMED_OUT'].includes(last)) {
      console.log(JSON.stringify({jobId,status:last,error:detail.job.errorMessage,files:detail.files.map(file=>({type:file.fileType,index:file.slideIndex,size:file.sizeBytes}))}));
      if(last!=='COMPLETED') process.exitCode = 2;
      return;
    }
    await new Promise(resolve=>setTimeout(resolve,5000));
  }
  console.log(JSON.stringify({jobId,status:last,polling:'deadline_reached'}));
  process.exitCode = 3;
})().catch(error=>{console.error(error.message);process.exitCode=1;});
