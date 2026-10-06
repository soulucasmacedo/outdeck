const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const root='/tmp/outdeck-palette-proof-20261005',out=path.join(root,'output');fs.mkdirSync(out,{recursive:true});
const fixtures=['brutal_editorial-marsala','creator_portfolio-ocean','rounded_brand-dark'];
(async()=>{
 for(const name of fixtures){
  const payload=JSON.parse(fs.readFileSync(path.join(root,name+'.json'),'utf8'));
  const response=await fetch('http://127.0.0.1:5000/api/v1/render',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+(process.env.INTERNAL_API_TOKEN||process.env.PROCESSOR_INTERNAL_API_TOKEN)},body:JSON.stringify(payload),signal:AbortSignal.timeout(300000)});
  const result=await response.json();if(!response.ok)throw new Error(name+' HTTP '+response.status+' '+JSON.stringify(result.error));
  const folder=path.join(out,name);fs.mkdirSync(folder,{recursive:true});
  fs.writeFileSync(path.join(folder,'manifest.json'),JSON.stringify(result,null,2));
  for(const artifact of [result.artifacts.pptx,result.artifacts.pdf,...result.artifacts.thumbnails]){
   const target=path.resolve(process.env.DATA_ROOT||'/data',artifact.storage_key),expected=path.resolve(process.env.DATA_ROOT||'/data','generated',payload.job_id);
   if(!target.startsWith(expected+path.sep))throw new Error('Artifact outside own proof directory');
   const bytes=fs.readFileSync(target);if(crypto.createHash('sha256').update(bytes).digest('hex')!==artifact.sha256)throw new Error('Checksum mismatch');
   fs.writeFileSync(path.join(folder,path.basename(target)),bytes);
  }
  console.log(JSON.stringify({name,slides:payload.slides.length,validation:result.validation,job:payload.job_id}));
 }
})().catch(e=>{console.error(e.message);process.exitCode=1;});
