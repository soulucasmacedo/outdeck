const fs=require('node:fs'),path=require('node:path');
const {createRequire}=require('node:module'),{Pool}=createRequire('/app/package.json')('pg');
const state=JSON.parse(fs.readFileSync('/tmp/outdeck-reference-v5-live-generation.json','utf8'));
const captured=JSON.parse(fs.readFileSync('/tmp/outdeck-v5-live-artifacts/validation.json','utf8'));
const media=JSON.parse(fs.readFileSync('/tmp/outdeck-v5-preview-media.json','utf8'));
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const headers={Authorization:'Bearer '+process.env.OUTDECK_API_TOKEN};
async function call(route,method='GET'){const res=await fetch('http://127.0.0.1:8084/api/v1'+route,{method,headers,signal:AbortSignal.timeout(30000)});const data=await res.json();if(!res.ok)throw new Error('Cleanup HTTP '+res.status+' '+route);return data;}
function removeOwnDirectory(parent,id){
 if(!uuid.test(id))throw new Error('Invalid owned directory');
 const target=path.resolve(parent,id);if(path.dirname(target)!==parent)throw new Error('Invalid target parent');
 if(!fs.existsSync(target))return false;
 const stat=fs.lstatSync(target);if(!stat.isDirectory()||stat.isSymbolicLink()||path.dirname(fs.realpathSync(target))!==fs.realpathSync(parent))throw new Error('Unsafe owned directory');
 fs.rmSync(target,{recursive:true,force:true});return true;
}
(async()=>{
 if(captured.status!=='COMPLETED'||captured.jobId!==state.jobId||!uuid.test(state.presentationId)||!uuid.test(state.projectId))throw new Error('Artifacts must be captured before cleanup');
 const project=await call('/projects/'+state.projectId),pres=await call('/presentations/'+state.presentationId);
 if(project.name!=='Validação própria — três referências v5'||project.presentationCount!==1||pres.presentation.title!=='Estratégia com clareza e personalidade')throw new Error('Fixture ownership mismatch');
 const photoIds=new Set(media.map(entry=>entry.asset.asset_id));
 if(fs.existsSync('/tmp/outdeck-v5-previous-imported-assets.json'))for(const id of JSON.parse(fs.readFileSync('/tmp/outdeck-v5-previous-imported-assets.json','utf8'))){if(!uuid.test(id))throw new Error('Invalid previous owned asset');photoIds.add(id);}
 const readPool=new Pool({connectionString:process.env.DATABASE_URL});
 try{
  const owned=await readPool.query('SELECT input_payload,result_metadata FROM jobs WHERE presentation_id=$1',[state.presentationId]);
  for(const row of owned.rows){
   if((row.input_payload?.assets??[]).length)throw new Error('Fixture unexpectedly includes an attached asset');
   for(const match of JSON.stringify(row.result_metadata??{}).matchAll(/assets\/([0-9a-f-]{36})\.(?:png|jpg|webp)/gi))if(uuid.test(match[1]))photoIds.add(match[1]);
  }
 }finally{await readPool.end();}
 const result=await call('/presentations/'+state.presentationId,'DELETE');if(!result.deleted||result.cleanupPending)throw new Error('Presentation cleanup incomplete');
 const pool=new Pool({connectionString:process.env.DATABASE_URL});
 let deletedProject=0;try{const deleted=await pool.query("DELETE FROM projects WHERE id=$1 AND name=$2 AND NOT EXISTS (SELECT 1 FROM presentations WHERE project_id=$1) RETURNING id",[state.projectId,project.name]);deletedProject=deleted.rowCount;}finally{await pool.end();}
 const previewIds=['0199e14f-30da-489c-a9d9-a28c88c38296','da4e464d-0f28-416e-92b0-1f510e9c4240','61e6e769-6107-4b46-a15a-c30fd5498a5c','14f7ab34-eb75-4a4d-ad31-a49e37494020','3c4f7c6d-6295-49f5-984e-d61bc7513e48','e209d580-c977-4fc3-a94f-e332afa21db7','b8a5e329-ec33-461b-ae71-8f95de401690','2b7a3afb-eae1-4ad7-a0a6-6a0ffd835b4d','7b72aeab-ad64-4b68-aa71-011bfc77ff58'];
 let previewDirectories=0;for(const id of previewIds)for(const folder of ['generated','scratch'])if(removeOwnDirectory(path.resolve('/app/storage',folder),id))previewDirectories++;
 let deletedAssets=0,retainedAssets=0,alreadyAbsentAssets=0;for(const id of photoIds){if(!uuid.test(id))throw new Error('Invalid preview asset');const res=await fetch('http://127.0.0.1:8084/api/v1/media/assets/'+id,{method:'DELETE',headers});if(res.ok)deletedAssets++;else if(res.status===404)alreadyAbsentAssets++;else if(res.status===409)retainedAssets++;else throw new Error('Asset cleanup HTTP '+res.status);}
 const summary={ownedPresentationDeleted:true,ownedJobs:pres.jobs.length,deletedProject,deletedFiles:result.deletedFiles,deletedBytes:Number(result.deletedBytes),previewDirectories,deletedAssets,retainedAssets,alreadyAbsentAssets};
 fs.writeFileSync('/tmp/outdeck-v5-cleanup-summary.json',JSON.stringify(summary,null,2));console.log(JSON.stringify(summary));
})().catch(e=>{console.error(e.message);process.exitCode=1});
