#!/usr/bin/env bash
set -Eeuo pipefail
docker exec postgres psql -U admin -d n8n_db -Atc "SELECT nodes::text FROM workflow_history WHERE \"versionId\"=(SELECT \"activeVersionId\" FROM workflow_entity WHERE id='outdeckrefv4a1004')" > /tmp/outdeck-ref4-active-nodes.json
docker cp /tmp/outdeck-ref4-active-nodes.json n8n:/tmp/outdeck-ref4-active-nodes.json >/dev/null
docker exec n8n node -e 'const fs=require("fs");const nodes=JSON.parse(fs.readFileSync("/tmp/outdeck-ref4-active-nodes.json","utf8"));const ai=nodes.find(n=>n.name==="Workers AI - Copy e Storyboard");const body=ai.parameters.jsonBody;fs.writeFileSync("/tmp/outdeck-ref4-active-body.txt",body);console.log(JSON.stringify({schema:body.includes("json_schema"),iife:body.includes("(()=>"),length:body.length,model:body.includes("llama-3.3")}));'
docker cp n8n:/tmp/outdeck-ref4-active-body.txt /tmp/outdeck-ref4-active-body.txt >/dev/null
