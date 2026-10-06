#!/usr/bin/env bash
set -Eeuo pipefail
release=/root/outdeck-release-20261004/reference-v4
docker cp "$release/gallery.json" outdeck-processor-reference-v4:/tmp/reference-v4-gallery.json >/dev/null
docker exec outdeck-processor-reference-v4 node -e 'const fs=require("node:fs");const body=fs.readFileSync("/tmp/reference-v4-gallery.json","utf8");const token=process.env.INTERNAL_API_TOKEN||process.env.PROCESSOR_INTERNAL_API_TOKEN;fetch("http://127.0.0.1:5000/api/v1/render",{method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+token},body}).then(async r=>{const result=await r.json();fs.writeFileSync("/tmp/reference-v4-gallery-manifest.json",JSON.stringify(result));console.log(JSON.stringify({status:r.status,job:result.job_id,validation:result.validation,error:result.error}));if(!r.ok)process.exit(1)}).catch(e=>{console.error(e.message);process.exit(1)})'
docker cp outdeck-processor-reference-v4:/tmp/reference-v4-gallery-manifest.json "$release/gallery-manifest.json" >/dev/null
