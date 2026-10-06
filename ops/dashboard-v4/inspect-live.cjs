const assert=require('node:assert/strict');
const token=process.env.OUTDECK_API_TOKEN;
const headers={Authorization:`Bearer ${token}`};
const base='http://127.0.0.1:8084/api/v1';
async function read(path){const res=await fetch(base+path,{headers,signal:AbortSignal.timeout(15000)});if(!res.ok)throw new Error(`${path}: HTTP ${res.status}`);return res.json();}
(async()=>{
 const [config,overview,library,projects,jobs]=await Promise.all([read('/studio/config'),read('/overview'),read('/presentations?limit=24'),read('/projects?limit=24'),read('/jobs?limit=24')]);
 assert.equal(config.pipeline,'reference-v4');assert.equal(config.families.length,7);
 assert.equal(library.meta.total,overview.totals.presentations);
 assert.equal(projects.meta.total,overview.totals.projects);
 const withFiles=library.items.find(p=>p.currentRevisionId);
 if(withFiles){const detail=await read(`/presentations/${withFiles.id}`);assert(detail.files.some(f=>f.fileType==='pptx'));assert(detail.files.some(f=>f.fileType==='pdf'));assert(detail.files.filter(f=>f.fileType==='slide_thumbnail').every(f=>Number.isInteger(f.slideIndex)));assert(detail.presentation.slideCount>0);const thumb=detail.files.find(f=>f.fileType==='slide_thumbnail');if(thumb){const res=await fetch('http://127.0.0.1:8084'+thumb.downloadUrl,{headers});assert(res.ok);assert((await res.arrayBuffer()).byteLength>0);}}
 if(jobs.items.length){const detail=await read(`/jobs/${jobs.items[0].id}`);assert(detail.brief);}
 console.log(JSON.stringify({pipeline:config.pipeline,families:config.families.length,presentations:library.meta.total,projects:projects.meta.total,generations:jobs.meta.total,active:overview.totals.activeJobs,artifactContract:'ok'}));
})().catch(error=>{console.error(error.message);process.exitCode=1;});
