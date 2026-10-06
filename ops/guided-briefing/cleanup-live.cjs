const fs=require('node:fs'),assert=require('node:assert/strict');
const {createRequire}=require('node:module'),{Pool}=createRequire('/app/package.json')('pg');
const state=JSON.parse(fs.readFileSync('/tmp/outdeck-guided-briefing-test-state.json','utf8'));
const captured=JSON.parse(fs.readFileSync('/tmp/outdeck-guided-briefing-artifacts/validation.json','utf8'));
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const headers={Authorization:'Bearer '+process.env.OUTDECK_API_TOKEN};
async function call(route,method='GET'){const res=await fetch('http://127.0.0.1:8084/api/v1'+route,{method,headers,signal:AbortSignal.timeout(30000)});const data=await res.json();if(!res.ok)throw new Error(route+' HTTP '+res.status);return data;}
(async()=>{
 assert.ok(['COMPLETED','FAILED'].includes(captured.status));assert.equal(captured.jobId,state.jobId);assert.ok(state.captured);for(const key of ['jobId','projectId','presentationId'])assert.ok(uuid.test(state[key]));
 const [project,pres]=await Promise.all([call('/projects/'+state.projectId),call('/presentations/'+state.presentationId)]);
 assert.equal(project.name,'Validação própria — briefing guiado 20261005');assert.equal(project.presentationCount,1);assert.equal(pres.presentation.title,'Um piloto para criar com clareza');const ownJobs=new Set([state.jobId,...(state.previousJobs??[])]);assert.equal(pres.jobs.length,ownJobs.size);assert.ok(pres.jobs.every(j=>ownJobs.has(j.id)&&['COMPLETED','FAILED'].includes(j.status)));
 const assets=new Set(),pool=new Pool({connectionString:process.env.DATABASE_URL});
 try{
  const row=await pool.query('SELECT j.input_payload,j.result_metadata,r.snapshot_spec FROM jobs j LEFT JOIN revisions r ON r.id=j.revision_id WHERE j.id=$1 AND j.presentation_id=$2',[state.jobId,state.presentationId]);assert.equal(row.rows.length,1);assert.equal(row.rows[0].input_payload.assets.length,0);
  for(const match of JSON.stringify({result:row.rows[0].result_metadata,snapshot:row.rows[0].snapshot_spec}).matchAll(/assets\/([0-9a-f-]{36})\.(?:png|jpg|webp)/gi))if(uuid.test(match[1]))assets.add(match[1]);
  const deleted=await call('/presentations/'+state.presentationId,'DELETE');assert.ok(deleted.deleted);assert.equal(deleted.cleanupPending,false);
  const projectDeleted=await pool.query('DELETE FROM projects WHERE id=$1 AND name=$2 AND NOT EXISTS (SELECT 1 FROM presentations WHERE project_id=$1) RETURNING id',[state.projectId,project.name]);assert.equal(projectDeleted.rowCount,1);
  let deletedAssets=0,retainedAssets=0;
  for(const id of assets){const res=await fetch('http://127.0.0.1:8084/api/v1/media/assets/'+id,{method:'DELETE',headers});if(res.ok)deletedAssets++;else if(res.status===409)retainedAssets++;else if(res.status!==404)throw new Error('Asset cleanup HTTP '+res.status);}
  const remaining=await pool.query('SELECT (SELECT COUNT(*) FROM jobs WHERE presentation_id=$1)::int AS jobs,(SELECT COUNT(*) FROM generated_files WHERE presentation_id=$1)::int AS files,(SELECT COUNT(*) FROM presentations WHERE id=$1)::int AS presentations',[state.presentationId]);
  for(const value of Object.values(remaining.rows[0]))assert.equal(value,0);
  const result={ownedPresentationDeleted:true,ownedProjectDeleted:true,ownedJobs:ownJobs.size,deletedFiles:deleted.deletedFiles,deletedBytes:deleted.deletedBytes,deletedAssets,retainedAssets,remaining:remaining.rows[0]};
  fs.writeFileSync('/tmp/outdeck-guided-briefing-artifacts/cleanup.json',JSON.stringify(result,null,2));console.log(JSON.stringify(result));
 }finally{await pool.end();}
})().catch(e=>{console.error(e.message);process.exitCode=1});
