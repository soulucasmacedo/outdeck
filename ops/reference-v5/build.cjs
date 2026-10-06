const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const root=__dirname,read=f=>fs.readFileSync(path.join(root,f),'utf8'),families=require('./families.json');
const w=JSON.parse(read('private/workflow-v4.json'))[0];
if(w.id!=='outdeckrefv4a1004')throw new Error('Wrong baseline');
const node=name=>{const n=w.nodes.find(n=>n.name===name);if(!n)throw new Error('Missing '+name);return n;};
const dest=name=>({node:name,type:'main',index:0}),palette=fs.readFileSync(path.join(root,'../../shared/palette.mjs'),'utf8').replace(/^export /gm,'');
fs.writeFileSync(path.join(root,'palette.js'),palette);
const fail=w.nodes.find(n=>n.name.startsWith('Status - FAILED')).name;
node(fail).parameters.jsonBody=node(fail).parameters.jsonBody.replaceAll('Reference Studio v4','Reference Studio v5');
const add=(name,js,x,y)=>{const n={id:crypto.randomUUID(),name,type:'n8n-nodes-base.code',typeVersion:2,position:[x,y],onError:'continueErrorOutput',parameters:{mode:'runOnceForAllItems',jsCode:js}};w.nodes.push(n);return n;};
node('Normalizar Briefing').parameters.jsCode=palette+'\n'+read('normalizer.js').replace('__FAMILIES__',JSON.stringify(families));
node('Preparar contrato de copy').parameters.jsCode=`const brief=$('Normalizar Briefing').first(0,0).json;
const fields=['slide_count','presentation_title','prompt','source_material','language','design_family','style_selection','objective','audience','key_message','call_to_action','visual_direction','brand_palette'];
const catalog=Object.fromEntries(Object.entries(brief.available_families).map(([id,f])=>[id,{name:f.name,grid:f.grid,fonts:[f.display,f.body]}]));
return [{json:{system_prompt:${JSON.stringify(read('copy-prompt.md'))},user_brief:{...Object.fromEntries(fields.map(k=>[k,brief[k]])),available_families:catalog,attached_assets:brief.assets.map(a=>({asset_id:a.asset_id,label:a.label,alt_text:a.alt_text,source:a.source}))}}}];`;
const validation=read('copy-json.js')+'\n'+read('copy-validation.js');
node('Validar copy inicial').parameters.jsCode=validation+'\n'+read('parser.js');
node('Preparar revisão de copy').parameters.jsCode=validation+'\n'+read('prepare-copy-repair.js');
node('Validar copy revisada').parameters.jsCode=validation+'\n'+read('merge-copy-repair.js')+'\n'+read('parser.js').replace('const raw=$input.first().json??{};','const raw=validatedResponse;');
// Keep copy on the existing Workers AI connection. A reasoning model writes
// complete information; deterministic code still owns all slide geometry.
for(const [name,contractName]of [['Workers AI - Copy e Storyboard','Preparar contrato de copy'],['Workers AI - Revisar copy','Preparar revisão de copy']]){
  const n=node(name);
  n.parameters.url=n.parameters.url.replace(/\/ai\/v1\/chat\/completions$/, '/ai/run/@cf/openai/gpt-oss-120b');
  n.parameters.jsonBody=`={{ {temperature:0.2,max_tokens:Math.min(12000,Math.max(7000,$('Normalizar Briefing').first(0,0).json.slide_count*800)),stream:false,messages:[{role:'system',content:$('${contractName}').first(0,0).json.system_prompt},{role:'user',content:JSON.stringify($('${contractName}').first(0,0).json.user_brief)}] } }}`;
  n.notes='GPT OSS 120B hospedado no Workers AI. Copy e escolha de família, com validação semântica e um ciclo editorial de reparo; sem desenho livre de canvas.';
}
const resolver=add('Resolver direção visual',palette+'\n'+read('resolve-direction.js'),760,-1120);
const previous=w.connections['Planejador de Narrativa'];
w.connections[resolver.name]=previous;
w.connections['Planejador de Narrativa']={main:[[dest(resolver.name)],[dest(fail)]]};
const downstream=['Preparar buscas Pexels','Preparar buscas SVG','Juntar Pexels e roteiro','Juntar patterns Cloudinary','Juntar SVGs','Preparar importações Pexels','Importar imagens Pexels','Status - GENERATING OUTLINE','Status - GENERATING_OUTLINE','Chamar Processor'];
for(const name of downstream){const n=w.nodes.find(n=>n.name===name);if(n)for(const key of ['jsCode','jsonBody'])if(n.parameters[key])n.parameters[key]=n.parameters[key].replaceAll('Normalizar Briefing','Resolver direção visual');}
node('Preparar buscas Pexels').parameters.jsCode="const queries=$items('Planejador de Narrativa')[0].json.image_queries??[]; return queries.length?queries.slice(0,6).map(q=>({json:q})):[{json:{query:'',slide_index:null,skip:true}}];";
node('Juntar Pexels e roteiro').parameters.jsCode=`const plan=$items('Planejador de Narrativa')[0].json;
const photos=$input.all().flatMap(i=>(i.json.body??i.json).photos??[]),unique=new Map();
for(const p of photos)if(Number.isInteger(p.id)&&!unique.has(p.id))unique.set(p.id,p);
return [{json:{...plan,pexels_candidates:[...unique.values()].slice(0,36)}}];`;
let legacy=read('legacy-composer.js').replace("$('Normalizar Briefing').item.json","$('Resolver direção visual').first(0,0).json");
const source=read('composer.js'),startTokens=source.indexOf('const subjectWords='),endTokens=source.indexOf('const media=',startTokens);
legacy=legacy.replace(/const tokens =[^\n]+/,source.slice(startTokens,endTokens).trim());
legacy=legacy.replace("engine:'outdeck-reference-studio-v4'","engine:'outdeck-reference-studio-v5'").replace("const ink=dark?'F7F3EA':F.ink;","const ink=dark?F.onDark:F.ink;").replace("dark?(F.grid==='campaign'?'E8CDB3':'F7F3EA'):F.accent","dark?(F.grid==='campaign'?F.support:F.onDark):F.accent");
legacy=legacy.replaceAll("shadow:{color:'000000'","shadow:{color:brief.brand_palette.ink");
legacy=legacy.replaceAll("badge?'000000':accent","badge?paletteText(F.accent,brief.brand_palette):accent").replaceAll("color:'000000'","color:paletteText(F.accent,brief.brand_palette)");
legacy=legacy.replace("clean(s.purpose||plan.presentation_title)","clean(s.section_label||'APRESENTAÇÃO')").replace("'APRESENTAÇÃO / '+brief.design_family.replace(/_/g,' ')","clean(plan.presentation_title)").replaceAll("clean(s.purpose)","clean(s.image_caption)");
legacy=legacy.replace('const ordered = bucket.filter(allowPhoto)',"const ordered = bucket.filter(p=>allowPhoto(p) && relevance(p)>0 && (!/cannabis|marijuana|maconha/i.test(p.alt??p.alt_text??'') || /cannabis|marijuana|maconha/i.test(brief.prompt)))");
legacy=legacy.replace('  const result = [];',"  const result = [];\n  const preferred=uploads.find(a=>a.asset_id===slide.preferred_asset_id);if(preferred)result.push({kind:'upload',asset:preferred});").replace('if (score > 0 && result.length < count)','if (score > 0 && result.length < count && !result.some(m=>m.asset.asset_id===a.asset_id))');
fs.writeFileSync(path.join(root,'legacy-composer-adapted.js'),legacy);
const dispatch=palette+`\nif(!['brutal_editorial','creator_portfolio','rounded_brand'].includes($('Resolver direção visual').first(0,0).json.design_family)){return (()=>{\n${legacy}\n})();}\n`+read('composer.js');
node('Compor slides - Regras editoriais OutDeck').parameters.jsCode=dispatch;
node('Compor slides - Regras editoriais OutDeck').notes='Dez famílias adaptáveis à paleta. Agente escolhe direção; módulos editáveis calculam a geometria. Três novas referências com gramática própria.';
const refiner=palette+'\n'+read('canvas-refiner.js');
node('Refinar canvas - Contraste e integridade').parameters.jsCode=refiner;
let validator=read('asset-validator.js').replace("$('Normalizar Briefing').item.json","$('Resolver direção visual').first(0,0).json");
const start=validator.indexOf('  const slideBackground = parseHexColor('),end=validator.indexOf('  normalizedSlides.push(slide);',start);
if(start<0||end<0)throw new Error('contrast anchor');validator=validator.slice(0,start)+validator.slice(end);
node('Validar presentation_spec').parameters.jsCode=validator;
const final=add('Conferir canvas final',refiner,2690,-1120),after=w.connections['Validar presentation_spec'];
w.connections[final.name]=after;w.connections['Validar presentation_spec']={main:[[dest(final.name)],[dest(fail)]]};
node('Aplicar assets Pexels').parameters.jsCode=node('Aplicar assets Pexels').parameters.jsCode.replace("$items('Validar presentation_spec')[0]","$items('Conferir canvas final')[0]").replace('presentation_spec: validated.presentation_spec, slides: validated.slides','...validated');
const callback=add('Preparar callback final',`const brief=$('Normalizar Briefing').first(0,0).json;
const processor=$('Chamar Processor').first(0,0).json;
const direction=$('Resolver direção visual').first(0,0).json;
const resolved=$('Aplicar assets Pexels').first(0,0).json;
return [{json:{jobId:brief.job_id,status:'COMPLETED',artifacts:processor.artifacts,validation:processor.validation,
manifest:{version:'reference-v5',theme_config:direction.theme_config,design_direction:direction.design_direction,
design_audit:$('Conferir canvas final').first(0,0).json.design_audit,
presentation_spec:{...resolved.presentation_spec,slides:resolved.slides}}}}];`,4160,-1120);
for(const connection of Object.values(w.connections))for(const branch of connection.main??[])for(const target of branch)if(target.node==='Status - COMPLETED')target.node=callback.name;
w.connections[callback.name]={main:[[dest('Status - COMPLETED')],[dest(fail)]]};
node('Status - COMPLETED').parameters.jsonBody='={{ $json }}';
w.id='outdeckrefv5a1005';w.name='OutDeck - Reference Studio v5 (10 linguagens + paleta do usuário)';w.versionId=crypto.randomUUID();w.active=false;delete w.activeVersionId;delete w.activeVersion;delete w.triggerCount;delete w.createdAt;delete w.updatedAt;delete w.shared;w.pinData={};
node('Webhook').parameters.path='pptx-generate-reference-v5';node('Webhook').webhookId=crypto.randomUUID();
// Joins combine many photo search items into one deck. Cross-node singleton references
// must not depend on n8n paired-item metadata after those joins.
const singletonRefs=value=>typeof value==='string'?value.replace(/\$\((['"])([^'"]+)\1\)\.item\b/g,(_,quote,name)=>'$('+quote+name+quote+').first(0,0)'):Array.isArray(value)?value.map(singletonRefs):value&&typeof value==='object'?Object.fromEntries(Object.entries(value).map(([k,v])=>[k,singletonRefs(v)])):value;
for(const n of w.nodes)n.parameters=singletonRefs(n.parameters);
for(const n of w.nodes){if(n.type==='n8n-nodes-base.code')new Function('$input','$items','$',n.parameters.jsCode);}
fs.writeFileSync(path.join(root,'private/workflow-v5.json'),JSON.stringify([w],null,2));
fs.writeFileSync(path.join(root,'workflow-summary.json'),JSON.stringify({id:w.id,name:w.name,webhook:node('Webhook').parameters.path,nodes:w.nodes.map(n=>({name:n.name,type:n.type})),families:Object.keys(families)},null,2));
console.log(JSON.stringify({workflow:w.id,nodes:w.nodes.length,families:Object.keys(families).length,code_nodes:'syntax valid',baseline:'preserved'}));
