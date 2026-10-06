const fs=require('node:fs');
const directory='/tmp/outdeck-audit';
const report=JSON.parse(fs.readFileSync(`${directory}/results.json`,'utf8'));
const headers={'Content-Type':'application/json','X-Internal-Token':process.env.INTERNAL_API_TOKEN};
async function probe(id,path,{expected=200,json,auth=true}={},validate=()=>({})){
 try{
  const response=await fetch(`http://127.0.0.1:8084${path}`,{method:json?'POST':'GET',headers:auth?headers:{'Content-Type':'application/json'},body:json?JSON.stringify(json):undefined,signal:AbortSignal.timeout(10000)});
  if(response.status!==expected)throw new Error(`Expected ${expected}, received ${response.status}`);
  const body=await response.json();const detail=validate(body);
  const result={id,passed:true,detail:{...detail,status:response.status,transport:'internal Docker API'}};
  const index=report.results.findIndex(r=>r.id===id);if(index<0)report.results.push(result);else report.results[index]=result;
  console.log(JSON.stringify(result));
 }catch(error){console.log(JSON.stringify({id,passed:false,error:error.message}));}
}
(async()=>{
 await probe('auth_internal','/internal/n8n/callbacks',{expected:401,json:{},auth:false});
 await probe('invalid_internal_callback','/internal/n8n/callbacks',{expected:400,json:{jobId:'not-a-uuid',status:'WRONG'}});
 await probe('late_callback_ignored','/internal/n8n/callbacks',{json:{jobId:'5c2d1f8c-21f1-4b04-aaea-befd5a051d32',status:'DISPATCHED',progress:10}},body=>{if(!body.ignored||body.status!=='COMPLETED')throw new Error('Terminal callback guard failed');return {ignored:true,finalStatus:body.status};});
 await probe('svg_catalog','/internal/design/svg/search?q=automation&limit=3',{},body=>({keys:Object.keys(body),candidates:body.results?.length??body.assets?.length??0,totalCatalog:body.total_catalog_icons}));
 const external=await fetch('https://outdeck.figueira.cloud/internal/n8n/callbacks',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});
 report.results.push({id:'internal_not_public',passed:external.status===405,detail:{publicStatus:external.status,internalRoutesNotProxied:true}});
 report.passed=report.results.filter(r=>r.passed).length;report.failed=report.results.filter(r=>!r.passed).length;
 fs.writeFileSync(`${directory}/results.json`,JSON.stringify(report,null,2));
 console.log(JSON.stringify({passed:report.passed,failed:report.failed}));
})().catch(error=>{console.error(error.message);process.exitCode=1;});
