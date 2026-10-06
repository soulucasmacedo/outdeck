const {getClient,closePool}=require('/app/dist/db/index.js');
const jobId='be1b3a56-9bf7-4da8-b1b4-e448323aa9a6';
const presentationId='32acbfab-ac5a-489a-a629-828c36e3833c';
const headers={Authorization:`Bearer ${process.env.OUTDECK_API_TOKEN}`};
async function readJob(){const response=await fetch(`http://127.0.0.1:8084/api/v1/jobs/${jobId}`,{headers,signal:AbortSignal.timeout(10000)});if(!response.ok)throw new Error(`Unable to read generation: HTTP ${response.status}`);return response.json();}
(async()=>{
  const client=await getClient();
  try{
    const result=await client.query('SELECT j.status,j.presentation_id,j.input_payload,p.active_job_id FROM jobs j JOIN presentations p ON p.id=j.presentation_id WHERE j.id=$1',[jobId]);
    const row=result.rows[0];
    if(!row||row.status!=='QUEUED'||row.presentation_id!==presentationId||row.active_job_id!==jobId)throw new Error('Generation is no longer the expected queued request; stopping recovery.');
    if(!/pptx-generate-reference-v4\/?$/.test(process.env.N8N_WEBHOOK_URL||''))throw new Error('Unexpected webhook route');
    const response=await fetch(process.env.N8N_WEBHOOK_URL,{method:'POST',headers:{'Content-Type':'application/json','X-Source':'outdeck-api-recovery'},body:JSON.stringify({jobId,presentationId,payload:row.input_payload}),signal:AbortSignal.timeout(20000)});
    if(!response.ok)throw new Error(`Webhook recovery returned HTTP ${response.status}`);
    await client.query(`INSERT INTO job_events(job_id,event_type,status,step_name,message) VALUES($1,'DISPATCH_RECOVERED','QUEUED','Recuperação','A solicitação original foi reenviada após corrigir o callback da API.')`,[jobId]);
    console.log(JSON.stringify({jobId,presentationId,recovered:true,duplicatePresentation:false}));
  }finally{client.release();await closePool();}
  let last='';
  for(let attempt=0;attempt<120;attempt++){
    const detail=await readJob();
    if(detail.job.status!==last){last=detail.job.status;console.log(JSON.stringify({jobId,status:last,progress:detail.job.progressPercentage}));}
    if(['COMPLETED','FAILED','CANCELLED','TIMED_OUT'].includes(last)){
      console.log(JSON.stringify({jobId,status:last,error:detail.job.errorMessage,files:detail.files.map(file=>({type:file.fileType,index:file.slideIndex,size:file.sizeBytes}))}));
      if(last!=='COMPLETED')process.exitCode=2;
      return;
    }
    await new Promise(resolve=>setTimeout(resolve,5000));
  }
  console.log(JSON.stringify({jobId,status:last,polling:'deadline_reached'}));process.exitCode=3;
})().catch(error=>{console.error(error.message);process.exitCode=1;});
