const fs=require('node:fs'),path=require('node:path');
const root=__dirname,pool=JSON.parse(fs.readFileSync(path.join(root,'private/latest-execution.json'),'utf8')),cache=new Map();
function expand(i){if(cache.has(i))return cache.get(i);const v=pool[i];if(!v||typeof v!=='object')return v;const out=Array.isArray(v)?[]:{};cache.set(i,out);for(const [k,value]of Object.entries(v))out[k]=typeof value==='string'?expand(Number(value)):value;return out;}
const runs=expand(0).resultData.runData,first=name=>runs[name]?.[0]?.data?.main?.[0]?.[0]?.json;
const workflow=JSON.parse(fs.readFileSync(path.join(root,'private/workflow-v5.json'),'utf8'))[0];
const code=workflow.nodes.find(n=>n.name==='Preparar callback final').parameters.jsCode;
const body=new Function('$',code)(name=>({first:()=>({json:first(name)})}))[0].json;
if(body.jobId!=='42c17954-8177-4bd2-8db9-6b2152bb243c'||!body.artifacts?.pptx||!body.artifacts?.pdf)throw new Error('Unexpected recovery job');
fs.writeFileSync(path.join(root,'private/recovered-callback.json'),JSON.stringify(body));
console.log(JSON.stringify({job:body.jobId,artifactsVerified:true,callbackPrepared:true}));
