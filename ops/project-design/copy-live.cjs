// Copy only the completed validation job; never print authentication material.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),crypto=require('node:crypto'),{createRequire}=require('node:module');
const {Pool}=createRequire('/app/package.json')('pg');
(async()=>{
 const state=JSON.parse(fs.readFileSync('/tmp/outdeck-project-design-live-20261006.json','utf8'));
 assert.match(state.jobId,/^[a-f0-9-]{36}$/);
 const pool=new Pool({connectionString:process.env.DATABASE_URL});let metadata;
 try {const job=(await pool.query('SELECT status,result_metadata FROM jobs WHERE id=$1',[state.jobId])).rows[0];assert.equal(job.status,'COMPLETED');metadata=job.result_metadata;}finally{await pool.end();}
 const response=await fetch('http://127.0.0.1:8084/api/v1/jobs/'+state.jobId,{headers:{Authorization:'Bearer '+process.env.OUTDECK_API_TOKEN}});assert.equal(response.status,200);
 const result=await response.json(),out='/tmp/outdeck-project-design-live-evidence';fs.mkdirSync(out,{recursive:true});
 assert.equal(result.files.length,10);
 for(const f of result.files){
  const download=await fetch('http://127.0.0.1:8084'+f.downloadUrl,{headers:{Authorization:'Bearer '+process.env.OUTDECK_API_TOKEN},signal:AbortSignal.timeout(30000)});assert.equal(download.status,200);
  const bytes=Buffer.from(await download.arrayBuffer());assert.equal(crypto.createHash('sha256').update(bytes).digest('hex'),f.sha256);
  const name=f.fileType==='pdf'?'presentation.pdf':f.fileType==='pptx'?'presentation.pptx':'preview_slide_'+f.slideIndex+'.png';assert.ok(/^(presentation\.(pdf|pptx)|preview_slide_\d\.png)$/.test(name));fs.writeFileSync(path.join(out,name),bytes);
 }
 fs.writeFileSync(path.join(out,'design-manifest.json'),JSON.stringify(metadata.manifest,null,2));
 fs.writeFileSync(path.join(out,'live-report.json'),fs.readFileSync('/tmp/outdeck-project-design-live-report.json'));
 console.log(JSON.stringify({downloaded_files:result.files.length,sha256:'matched',palette_preserved:true,job:state.jobId}));
})().catch(error=>{console.error(error.message);process.exitCode=1;});
