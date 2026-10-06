const fs = require('node:fs');
const state = JSON.parse(fs.readFileSync('/tmp/outdeck-callback-fix-retry.json','utf8'));
const origin = 'https://outdeck.figueira.cloud';
const headers = {Authorization:`Bearer ${process.env.OUTDECK_API_TOKEN}`};
async function read(path) {
  const response = await fetch(new URL(path,origin),{headers,redirect:'error',signal:AbortSignal.timeout(20000)});
  if(!response.ok) throw new Error(`Authenticated request failed: HTTP ${response.status}`);
  return response;
}
(async()=>{
  const job = await (await read(`/api/v1/jobs/${state.jobId}`)).json();
  const detail = await (await read(`/api/v1/presentations/${state.presentationId}`)).json();
  if(job.job.status!=='COMPLETED') throw new Error('The recovered generation is not completed.');
  if(detail.presentation.status!=='ready' || detail.presentation.slideCount!==8 || detail.presentation.activeJobId || detail.presentation.currentRevisionId!==job.job.revisionId || detail.files.length!==job.files.length) throw new Error('Presentation metadata is inconsistent with the completed job.');
  const slides = job.files.filter(file=>file.fileType==='slide_thumbnail');
  if(slides.length!==8 || new Set(slides.map(file=>file.slideIndex)).size!==8) throw new Error('Missing or duplicate slide previews.');
  if(!job.files.some(file=>file.fileType==='pdf') || !job.files.some(file=>file.fileType==='pptx')) throw new Error('Missing PDF/PPTX.');
  for(const file of job.files) {
    const url = new URL(file.downloadUrl,origin);
    if(url.origin!==origin) throw new Error('Unexpected download origin.');
    const response = await read(url.pathname);
    const buffer = Buffer.from(await response.arrayBuffer());
    if(buffer.length!==Number(file.sizeBytes)) throw new Error('Artifact size does not match persisted metadata.');
    const valid = file.fileType==='pdf' ? buffer.subarray(0,5).toString()==='%PDF-' : file.fileType==='pptx' ? buffer.subarray(0,2).toString()==='PK' : file.fileType==='slide_thumbnail' ? buffer.subarray(0,8).toString('hex')==='89504e470d0a1a0a' : true;
    if(!valid) throw new Error('Artifact signature invalid.');
    if(file.fileType==='slide_thumbnail') {
      fs.mkdirSync('/tmp/outdeck-recovered-previews',{recursive:true,mode:0o700});
      fs.writeFileSync(`/tmp/outdeck-recovered-previews/slide_${file.slideIndex}.png`,buffer,{mode:0o600});
    }
  }
  console.log(JSON.stringify({jobId:state.jobId,presentationId:state.presentationId,status:job.job.status,presentationStatus:detail.presentation.status,authenticatedDownloads:job.files.length,previews:slides.length,currentRevisionMatches:true}));
})().catch(error=>{console.error(error.message);process.exitCode=1;});
