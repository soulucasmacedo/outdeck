// Public Google Fonts metadata, static TrueType files and pinned licenses only.
// Existing variant IDs, URLs and bytes are immutable: old projects keep rendering.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),{execFileSync}=require('node:child_process');
const root=path.resolve(__dirname,'../..'),catalogPath=path.join(root,'api/src/services/design-font-catalog.json');
const categoryMap={'Sans Serif':'sans',Serif:'serif',Display:'display',Handwriting:'handwriting',Monospace:'mono'};
const digest=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
async function get(url){
 let failure;
 for(let attempt=0;attempt<3;attempt++){
  try{const response=await fetch(url,{headers:{'User-Agent':'Mozilla/5.0'},redirect:'error',signal:AbortSignal.timeout(30000)});if(!response.ok){const error=new Error('HTTP '+response.status);error.status=response.status;throw error;}return response;}
  catch(error){if(error.status===404||error.status===400)throw error;failure=error;if(attempt<2)await new Promise(resolve=>setTimeout(resolve,500*(attempt+1)));}
 }
 throw Error('Public font resource failed: '+url+' '+failure.message);
}
function sfnt(bytes){
 if(bytes.length<12||bytes.readUInt32BE(0)!==0x00010000)throw Error('Expected static TrueType data');
 const count=bytes.readUInt16BE(4);if(12+16*count>bytes.length)throw Error('Incomplete font directory');
 let weight,variable=false,italic=false;
 for(let i=0;i<count;i++){
  const p=12+i*16,tag=bytes.toString('ascii',p,p+4),offset=bytes.readUInt32BE(p+8),length=bytes.readUInt32BE(p+12);
  if(offset+length>bytes.length)throw Error('Font table outside binary');
  if(tag==='fvar')variable=true;
  if(tag==='OS/2'){if(length<64)throw Error('Incomplete OS/2');weight=bytes.readUInt16BE(offset+4);italic=Boolean(bytes.readUInt16BE(offset+62)&0x201);}
 }
 if(!weight||variable)throw Error('Expected a real static weight, not a variable font');
 return {weight,italic};
}
async function buildFontCatalog(){
 if(!process.argv.includes('--fetch-public-font-metadata'))throw Error('Explicit public metadata fetch flag required');
 const existing=JSON.parse(fs.readFileSync(catalogPath,'utf8')),curation=JSON.parse(fs.readFileSync(path.join(root,'api/src/services/design-font-curation.json'),'utf8'));
 const assetRoot=path.join(root,'api/assets/design-fonts'),cache=path.join(root,'tmp/free-font-catalog');fs.mkdirSync(cache,{recursive:true});
 const requested=Object.entries(curation.groups).flatMap(([category,group])=>{if(group.families.length!==20)throw Error('Expected 20 curated families per group');return group.families.map(family=>({family,category}));});
 if(new Set(requested.map(item=>item.family)).size!==100)throw Error('The curated selection must contain 100 distinct families');
 const metadataFile=process.argv.find(arg=>arg.startsWith('--metadata-file='))?.slice('--metadata-file='.length);
 const metadataText=metadataFile?fs.readFileSync(metadataFile,'utf8'):await(await get('https://fonts.google.com/metadata/fonts')).text();
 const metadata=JSON.parse(metadataText.slice(metadataText.indexOf('{'))),families=new Map(metadata.familyMetadataList.map(f=>[f.family,f]));
 for(const item of requested){if(categoryMap[families.get(item.family)?.category]!==item.category)throw Error('Official category mismatch: '+item.family);}
 const revision=execFileSync('gh',['api','repos/google/fonts/commits/main','--jq','.sha'],{encoding:'utf8',windowsHide:true}).trim();if(!/^[a-f0-9]{40}$/.test(revision))throw Error('Invalid upstream revision');
 const featured=new Map(requested.map(item=>[item.family,item.category]));
 const enrich=(record,meta)=>({...record,category:categoryMap[meta.category],google_category:meta.category,popularity_rank:meta.popularity,curated:featured.has(record.family),tags:record.category==='condensed'?['condensed']:record.tags??[]});
 const output=existing.families.map(record=>{
  const meta=families.get(record.family);if(!meta||!categoryMap[meta.category])throw Error('Missing official metadata for '+record.family);
  for(const variant of record.variants){const bytes=fs.readFileSync(path.join(assetRoot,variant.id+'.ttf'));if(bytes.length!==variant.bytes||digest(bytes)!==variant.sha256)throw Error('An existing variant changed: '+variant.id);}
  return enrich(record,meta);
 });
 const added=requested.filter(item=>!existing.families.some(f=>f.family===item.family));
 async function buildFamily(item){
  const name=item.family,meta=families.get(name),slug=name.toLowerCase().replace(/[^a-z0-9]/g,'');
  const styles=Object.keys(meta.fonts).sort((a,b)=>parseInt(a)-parseInt(b)||a.localeCompare(b));
  const css=await(await get('https://fonts.googleapis.com/css?family='+encodeURIComponent(name+':'+styles.join(',')))).text(),variants=[],omitted=[];
  for(const block of css.match(/@font-face\s*\{[^}]+\}/g)??[]){
   const weight=Number(/font-weight:\s*(\d+)/.exec(block)?.[1]),style=/font-style:\s*italic/.test(block)?'italic':'normal';
   const url=/url\((https:\/\/fonts\.gstatic\.com\/[^)]+)\)/.exec(block)?.[1];if(!url?.endsWith('.ttf'))throw Error('Expected static TrueType URL for '+name);
   const id=`gf-${slug}-${weight}-${style}`,file=path.join(cache,id+'.ttf');
   const bytes=fs.existsSync(file)?fs.readFileSync(file):Buffer.from(await(await get(url)).arrayBuffer()),actual=sfnt(bytes);
   if(actual.weight!==weight){omitted.push({weight,style,actual_weight:actual.weight,reason:'upstream_static_weight_mismatch'});continue;}
   if(variants.some(v=>v.id===id))throw Error('Duplicate variant: '+id);
   fs.writeFileSync(file,bytes);variants.push({id,weight,style,url,sha256:digest(bytes),bytes:bytes.length});
  }
  const obtained=new Set([...variants,...omitted].map(v=>v.weight+(v.style==='italic'?'i':'')));
  for(const style of styles)if(!obtained.has(style))omitted.push({weight:parseInt(style),style:style.endsWith('i')?'italic':'normal',reason:'upstream_static_style_unavailable'});
  if(!variants.some(v=>v.weight===400&&v.style==='normal'))throw Error('Missing a verified regular style for '+name);
  for(const variant of variants.filter(v=>v.style==='italic'))if(variants.some(v=>v.weight===variant.weight&&v.style==='normal'&&v.sha256===variant.sha256))throw Error('Italic and regular use identical binaries for '+name);
  let licenseText,licenseUrl;
  for(const folder of ['ofl','apache','ufl']){
   const filename=folder==='ofl'?'OFL.txt':folder==='ufl'?'UFL.txt':'LICENSE.txt',url=`https://raw.githubusercontent.com/google/fonts/${revision}/${folder}/${slug}/${filename}`;
   try{licenseText=await(await get(url)).text();licenseUrl=url;break;}catch(error){if(error.status!==404)throw error;}
  }
  if(!licenseText||licenseText.length<100)throw Error('License not found for '+name);
  return enrich({id:slug,family:name,category:item.category,license_url:licenseUrl,license_text:licenseText,variants,...(omitted.length?{omitted_styles:omitted}:{})},meta);
 }
 let next=0;
 await Promise.all(Array.from({length:4},async()=>{while(next<added.length){const item=added[next++];output.push(await buildFamily(item));}}));
 output.sort((a,b)=>a.family.localeCompare(b.family));
 const result={schema:existing.schema,source_revision:revision,metadata_source:{url:'https://fonts.google.com/metadata/fonts',retrieved_at:new Date().toISOString(),sha256:digest(Buffer.from(metadataText))},curated_families:100,families:output};
 // Publish only after every family, binary and license has passed validation.
 for(const record of output)for(const variant of record.variants){const target=path.join(assetRoot,variant.id+'.ttf');if(!fs.existsSync(target))fs.copyFileSync(path.join(cache,variant.id+'.ttf'),target);}
 fs.writeFileSync(catalogPath,JSON.stringify(result,null,2)+'\n');
 console.log(JSON.stringify({families:output.length,curated:100,added:added.length,variants:output.reduce((n,f)=>n+f.variants.length,0),source_revision:revision,provider_calls:0}));
}
module.exports={buildFontCatalog,sfnt};
