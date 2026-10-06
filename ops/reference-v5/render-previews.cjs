const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const root='/tmp/outdeck-v5-render-preview',out=path.join(root,'output');fs.mkdirSync(out,{recursive:true});
(async()=>{
 for(const family of ['brutal_editorial','creator_portfolio','rounded_brand']){
  const payload=JSON.parse(fs.readFileSync(path.join(root,family+'.json'),'utf8'));
  const response=await fetch('http://127.0.0.1:5000/api/v1/render',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+(process.env.INTERNAL_API_TOKEN||process.env.PROCESSOR_INTERNAL_API_TOKEN)},body:JSON.stringify(payload),signal:AbortSignal.timeout(300000)});
  const result=await response.json();if(!response.ok)throw new Error(family+' HTTP '+response.status+' '+JSON.stringify(result.error));
  const folder=path.join(out,family);fs.mkdirSync(folder,{recursive:true});
  fs.writeFileSync(path.join(folder,'manifest.json'),JSON.stringify(result,null,2));
  for(const a of [result.artifacts.pptx,result.artifacts.pdf,...result.artifacts.thumbnails]){
    const target=path.resolve(process.env.DATA_ROOT||'/data',a.storage_key),expected=path.resolve(process.env.DATA_ROOT||'/data','generated',payload.job_id);
    if(!target.startsWith(expected+path.sep))throw new Error('Artifact outside preview directory');
    const bytes=fs.readFileSync(target);if(crypto.createHash('sha256').update(bytes).digest('hex')!==a.sha256)throw new Error('Checksum mismatch');
    fs.writeFileSync(path.join(folder,path.basename(target)),bytes);
  }
  console.log(JSON.stringify({family,slides:payload.slides.length,validation:result.validation,job:payload.job_id}));
 }
})().catch(e=>{console.error(e.message);process.exitCode=1});
