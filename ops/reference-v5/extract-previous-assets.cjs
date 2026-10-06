const fs=require('node:fs'),path=require('node:path');
const owned=new Set(['42c17954-8177-4bd2-8db9-6b2152bb243c','ec9e766e-1ebe-40c7-814c-c470455cd3a3','75b1d564-7381-4eea-a014-7ad98c4dd5e6','2b8c161c-c75b-465d-a1d5-fdd28be9463e']);
const assets=new Set();
for(const row of JSON.parse(fs.readFileSync(path.join(__dirname,'private/previous-executions.json'),'utf8'))){
 const pool=JSON.parse(row.data),cache=new Map();
 function expand(i){if(cache.has(i))return cache.get(i);const v=pool[i];if(!v||typeof v!=='object')return v;const out=Array.isArray(v)?[]:{};cache.set(i,out);for(const[k,x]of Object.entries(v))out[k]=typeof x==='string'?expand(Number(x)):x;return out;}
 const runs=expand(0).resultData.runData,first=n=>runs[n]?.[0]?.data?.main?.[0]?.[0]?.json;
 if(!owned.has(first('Normalizar Briefing')?.job_id))throw new Error('Execution does not belong to the owned fixture');
 for(const slide of first('Aplicar assets Pexels').slides)for(const element of slide.elements){const match=/^assets\/([0-9a-f-]{36})\.(?:png|jpg|webp)$/i.exec(element.storage_key??'');if(match)assets.add(match[1]);}
}
fs.writeFileSync(path.join(__dirname,'private/previous-imported-assets.json'),JSON.stringify([...assets]));console.log(JSON.stringify({previousOwnedImports:assets.size}));
