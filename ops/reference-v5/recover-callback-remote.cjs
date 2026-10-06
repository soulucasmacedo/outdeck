const fs=require('node:fs');
(async()=>{
const state=JSON.parse(fs.readFileSync('/tmp/outdeck-reference-v5-live-generation.json','utf8'));
const body=JSON.parse(fs.readFileSync('/tmp/outdeck-v5-recovered-callback.json','utf8'));
if(state.jobId!==body.jobId||state.status!=='PERSISTING_RESULTS')throw new Error('Recovery requires the owned pending generation');
const res=await fetch('http://127.0.0.1:8084/internal/processor/callbacks',{method:'POST',headers:{'X-Internal-Token':process.env.INTERNAL_API_TOKEN,'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(30000)});
const data=await res.json();if(!res.ok)throw new Error('Callback HTTP '+res.status+' '+JSON.stringify(data));
console.log(JSON.stringify({job:body.jobId,callbackRecovered:true,status:data.status}));
})().catch(e=>{console.error(e.message);process.exitCode=1});
