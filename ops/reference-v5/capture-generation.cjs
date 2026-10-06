const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const state=JSON.parse(fs.readFileSync('/tmp/outdeck-reference-v5-live-generation.json','utf8'));
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const headers={Authorization:'Bearer '+process.env.OUTDECK_API_TOKEN};
(async()=>{
 if(!uuid.test(state.jobId)||state.status!=='COMPLETED'||!state.family)throw new Error('Owned generation is not complete');
 if(state.theme.design_family!=='auto'||state.theme.style_selection!=='agent')throw new Error('Automatic selection was not retained');
 for(const [key,value]of Object.entries(state.palette))if(state.theme.brand_palette?.[key]!==value)throw new Error('User palette mismatch: '+key);
 if(state.files.length!==10)throw new Error('Expected PDF, PPTX and eight previews');
 const {createRequire}=require('node:module'),{Pool}=createRequire('/app/package.json')('pg');
 const pool=new Pool({connectionString:process.env.DATABASE_URL});let snapshot;
 try{const row=await pool.query('SELECT r.snapshot_spec FROM jobs j JOIN revisions r ON r.id=j.revision_id WHERE j.id=$1 AND j.presentation_id=$2',[state.jobId,state.presentationId]);snapshot=row.rows[0]?.snapshot_spec;}finally{await pool.end();}
 const canvas=snapshot?.presentation_spec,images=canvas?.slides?.flatMap(s=>s.elements.filter(e=>e.type==='image'))??[];
 if(canvas?.slides?.length!==8||!images.length||images.some(e=>!/^assets\/[0-9a-f-]{36}\.(?:png|jpg|webp)$/.test(e.storage_key??'')))throw new Error('Revision must retain the resolved image files');
 const out='/tmp/outdeck-v5-live-artifacts';fs.mkdirSync(out,{recursive:true});const files=[];
 for(const file of state.files){
  const prefix='/api/v1/download/'+state.jobId+'/';if(!file.downloadUrl.startsWith(prefix))throw new Error('Artifact belongs to another job');
  const name=path.basename(file.downloadUrl).replace(/^slide_/,'preview_slide_');if(!/^(deck\.(pdf|pptx)|preview_slide_[0-7]\.png)$/.test(name))throw new Error('Unexpected artifact name');
  const res=await fetch('http://127.0.0.1:8084'+file.downloadUrl,{headers,signal:AbortSignal.timeout(30000)});if(!res.ok)throw new Error('Artifact download HTTP '+res.status);
  const buffer=Buffer.from(await res.arrayBuffer());if(buffer.length!==file.sizeBytes)throw new Error('Artifact byte count mismatch');
  fs.writeFileSync(path.join(out,name),buffer);files.push({name,bytes:buffer.length,sha256:crypto.createHash('sha256').update(buffer).digest('hex')});
 }
 const manifest=path.join('/app/storage/generated',state.jobId,'manifest.json');if(fs.existsSync(manifest))fs.copyFileSync(manifest,path.join(out,'manifest.json'));
 fs.writeFileSync(path.join(out,'canvas.json'),JSON.stringify(canvas,null,2));
 const validation={jobId:state.jobId,presentationId:state.presentationId,status:state.status,family:state.family,theme:state.theme,paletteRetained:true,resolvedImagesRetained:true,imageCount:images.length,files};
 fs.writeFileSync(path.join(out,'validation.json'),JSON.stringify(validation,null,2));console.log(JSON.stringify({status:state.status,family:state.family,paletteRetained:true,downloaded:files.length,bytes:files.reduce((sum,f)=>sum+f.bytes,0)}));
})().catch(e=>{console.error(e.message);process.exitCode=1});
