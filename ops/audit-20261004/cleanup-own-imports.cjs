const fs=require('node:fs');
const x=JSON.parse(fs.readFileSync('/tmp/outdeck-audit-execution-new-generation.json','utf8'));
const assets=new Set();
function scan(value){if(!value||typeof value!=='object')return;const match=/^assets\/([0-9a-f-]{36})\.(?:png|jpg|jpeg|webp)$/.exec(value.storage_key??'');if(match)assets.add(match[1]);for(const child of Object.values(value))if(typeof child==='object')scan(child);}
scan(x['Aplicar assets Pexels']);
(async()=>{
 const results=[];
 for(const id of assets){const response=await fetch(`http://127.0.0.1:8084/api/v1/media/assets/${id}`,{method:'DELETE',headers:{Authorization:`Bearer ${process.env.OUTDECK_API_TOKEN}`}});if(![200,404,409].includes(response.status))throw new Error(`Own fixture asset cleanup failed: HTTP ${response.status}`);results.push({assetId:id,status:response.status,removed:response.status===200,preservedIfReferenced:response.status===409});}
 console.log(JSON.stringify({ownedImportedAssets:results}));fs.writeFileSync('/tmp/outdeck-audit/import-cleanup.json',JSON.stringify(results),{mode:0o600});
})().catch(error=>{console.error(error.message);process.exitCode=1;});
