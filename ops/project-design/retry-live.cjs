// Create a new revision of our existing test presentation through the normal API.
const fs=require('node:fs'),assert=require('node:assert/strict');
(async()=>{
 const state=JSON.parse(fs.readFileSync('/tmp/outdeck-project-design-live-20261006.json','utf8'));
 const checkpoint=process.argv.includes('--final')?'finalRetryJobId':'mediaRetryJobId';
 assert.ok(!state[checkpoint],'Retest already started: '+checkpoint);
 const headers={Authorization:'Bearer '+process.env.OUTDECK_API_TOKEN,'Content-Type':'application/json'};
 const previous=await fetch('http://127.0.0.1:8084/api/v1/jobs/'+state.jobId,{headers});assert.equal(previous.status,200);const result=await previous.json();assert.equal(result.job.status,'COMPLETED');
 const next=await fetch('http://127.0.0.1:8084/api/v1/presentations/'+state.presentationId+'/generate',{method:'POST',headers,body:JSON.stringify({...result.brief,slideCount:8}),signal:AbortSignal.timeout(30000)});assert.equal(next.status,202);const generated=await next.json();
 state.originalJobId??=state.jobId;state[checkpoint]=generated.jobId;state.jobId=generated.jobId;fs.writeFileSync('/tmp/outdeck-project-design-live-20261006.json',JSON.stringify(state),{mode:0o600});
 console.log(JSON.stringify({jobId:state.jobId,presentationId:state.presentationId,status:'QUEUED',original_retained:state.originalJobId}));
})().catch(e=>{console.error(e.message);process.exitCode=1;});
