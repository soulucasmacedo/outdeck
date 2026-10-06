const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const root=__dirname, families=require('./families.json');
const [backupPath,outputPath]=process.argv.slice(2);
if(!backupPath || !outputPath)throw new Error('Usage: node build.js backup.json output.json');
const w=JSON.parse(fs.readFileSync(backupPath,'utf8'))[0];
if(w.id!=='74ecb7f88caa4952')throw new Error('Wrong baseline workflow');
const node=name=>{const n=w.nodes.find(n=>n.name===name);if(!n)throw new Error('Missing '+name);return n;};
const read=f=>fs.readFileSync(path.join(root,f),'utf8');
const fail=node('Status - FAILED (Workers AI ou validação)');
const destination=(name)=>({node:name,type:'main',index:0});
const normalizer=read('normalizer-before.js');
const injected=`
const families = ${JSON.stringify(families)};
const requested = String(themeConfig.design_family ?? payload.designFamily ?? '').trim();
const declared = /(?:estilo|style|referencia|referência)\\s*[:=]\\s*(brand_mono|portfolio_coral|power_lime|resume_olive|fashion_grid|campaign_cream|pitch_orange)/i.exec(prompt)?.[1];
const familyId = requested || declared || 'campaign_cream';
if (!families[familyId]) throw new Error('Família de referência desconhecida: ' + familyId);
const family = { ...families[familyId] };
// A custom brand palette can be explicitly enabled, otherwise keep the selected reference palette.
if (themeConfig.preserve_brand_palette === true) {
  const validHex=v=>/^[0-9a-f]{6}$/i.test(String(v??'').replace(/^#/,''));
  if(validHex(themeConfig.background_color))family.paper=themeConfig.background_color.replace(/^#/,'');
  if(validHex(themeConfig.primary_color))family.accent=themeConfig.primary_color.replace(/^#/,'');
}
const referenceTheme = { ...themeConfig, aspect_ratio: '16:9', design_family:familyId,
  font_display:family.display,font_header:family.body,font_body:family.body,
  background_color:family.paper,primary_color:family.accent,secondary_color:family.ink,
  accent_color:family.accent,visual_style:'editorial_minimal' };
`;
node('Normalizar Briefing').parameters.jsCode=normalizer.replace('return [{ json:',injected+'\nreturn [{ json:').replace('theme_config: themeConfig,','theme_config: referenceTheme,\n  design_family:familyId, reference_family:family,');
node('Planejador de Narrativa').parameters.jsCode=read('parser.js');
const ai=node('Workers AI - Copy e Storyboard');
const prompt=read('copy-prompt.md');
const schema={type:'object',properties:{presentation_title:{type:'string'},narrative:{type:'string'},slides_outline:{type:'array',items:{type:'object',properties:{
  slide_index:{type:'integer'},role:{type:'string',enum:['cover','contents','editorial_split','image_story','mosaic','process','comparison','checklist','evidence','manifesto','closing']},
  title_suggestion:{type:'string',minLength:15,maxLength:100},purpose:{type:'string'},body_copy:{type:'string',minLength:100,maxLength:500},
  key_points:{type:'array',minItems:3,maxItems:4,items:{type:'string',minLength:35,maxLength:150}},speaker_notes:{type:'string',minLength:120,maxLength:1000},
  image_query:{type:'string'},svg_query:{type:'string'},sequence_basis:{type:'string'}},
  required:['slide_index','role','title_suggestion','purpose','body_copy','key_points','speaker_notes','image_query','svg_query','sequence_basis'],additionalProperties:false}}},required:['presentation_title','narrative','slides_outline'],additionalProperties:false};
const userBrief='JSON.stringify({slide_count:$("Normalizar Briefing").item.json.slide_count,presentation_title:$("Normalizar Briefing").item.json.presentation_title,prompt:$("Normalizar Briefing").item.json.prompt,source_material:$("Normalizar Briefing").item.json.source_material,language:$("Normalizar Briefing").item.json.language,design_family:$("Normalizar Briefing").item.json.design_family,objective:$("Normalizar Briefing").item.json.objective,audience:$("Normalizar Briefing").item.json.audience,key_message:$("Normalizar Briefing").item.json.key_message,call_to_action:$("Normalizar Briefing").item.json.call_to_action})';
schema.properties.slides_outline.minItems='__SLIDE_COUNT__';schema.properties.slides_outline.maxItems='__SLIDE_COUNT__';
const schemaExpression=JSON.stringify(schema).replaceAll('"__SLIDE_COUNT__"','$("Normalizar Briefing").item.json.slide_count');
const contract={id:crypto.randomUUID(),name:'Preparar contrato de copy',type:'n8n-nodes-base.code',typeVersion:2,position:[-420,-1120],onError:'continueErrorOutput',parameters:{jsCode:`const brief=$('Normalizar Briefing').item.json;
const schema=${JSON.stringify(schema)};
schema.properties.slides_outline.minItems=brief.slide_count;
schema.properties.slides_outline.maxItems=brief.slide_count;
const fields=['slide_count','presentation_title','prompt','source_material','language','design_family','objective','audience','key_message','call_to_action'];
return [{json:{schema,system_prompt:${JSON.stringify(prompt)},user_brief:Object.fromEntries(fields.map(k=>[k,brief[k]]))}}];`}};
w.nodes.push(contract);
w.connections['Status - DISPATCHED']={main:[[destination(contract.name)]]};
w.connections[contract.name]={main:[[destination(ai.name)],[destination(fail.name)]]};
ai.parameters.jsonBody='={{ { model: "@cf/meta/llama-3.3-70b-instruct-fp8-fast", response_format: { type: "json_schema",json_schema: $("Preparar contrato de copy").item.json.schema }, temperature: 0.3, max_tokens: Math.min(12000, Math.max(5500, $("Normalizar Briefing").item.json.slide_count * 650)), stream:false, messages:[{role:"system",content:$("Preparar contrato de copy").item.json.system_prompt},{role:"user",content:JSON.stringify($("Preparar contrato de copy").item.json.user_brief)}] } }}';
// The provider's grammar mode occasionally injects markup into string values.
// Use plain JSON mode and enforce the schema/quality locally, with one bounded revision path.
ai.parameters.jsonBody=ai.parameters.jsonBody.replace('type: "json_schema",json_schema: $("Preparar contrato de copy").item.json.schema','type: "json_object"').replace('@cf/meta/llama-3.3-70b-instruct-fp8-fast','@cf/qwen/qwen3-30b-a3b-fp8');
ai.retryOnFail=true;ai.maxTries=3;ai.waitBetweenTries=5000;ai.parameters.options={timeout:180000};
ai.notes='Uma chamada Workers AI para copy completa e fatos. Não gera coordenadas nem SVGs. Retentativas transitórias limitadas; falha explícita em JSON incompleto.';
const planner=node('Planejador de Narrativa');
const initial={id:crypto.randomUUID(),name:'Validar copy inicial',type:'n8n-nodes-base.code',typeVersion:2,position:[-70,-1120],onError:'continueErrorOutput',parameters:{mode:'runOnceForAllItems',jsCode:read('parser.js')}};
const prepareRepair={id:crypto.randomUUID(),name:'Preparar revisão de copy',type:'n8n-nodes-base.code',typeVersion:2,position:[-60,-880],onError:'continueErrorOutput',parameters:{mode:'runOnceForAllItems',jsCode:read('copy-json.js')+'\n'+read('prepare-copy-repair.js')}};
const repair=JSON.parse(JSON.stringify(ai));repair.id=crypto.randomUUID();repair.name='Workers AI - Revisar copy';repair.position=[200,-880];repair.maxTries=2;
repair.parameters.jsonBody=repair.parameters.jsonBody.replaceAll('Preparar contrato de copy','Preparar revisão de copy').replace('temperature: 0.3','temperature: 0.4').replace('@cf/meta/llama-3.3-70b-instruct-fp8-fast','@cf/qwen/qwen3-30b-a3b-fp8');
const revised={...initial,id:crypto.randomUUID(),name:'Validar copy revisada',position:[450,-880],parameters:{...initial.parameters,jsCode:read('copy-json.js')+'\n'+read('merge-copy-repair.js')+'\n'+read('parser.js').replace('const raw = $input.first().json ?? {};','const raw = validatedResponse;')}};
w.nodes.push(initial,prepareRepair,repair,revised);
planner.parameters={mode:'runOnceForAllItems',jsCode:'return [{json:$input.first().json}];'};
w.connections[ai.name]={main:[[destination(initial.name)],[destination(prepareRepair.name)]]};
w.connections[initial.name]={main:[[destination(planner.name)],[destination(prepareRepair.name)]]};
w.connections[prepareRepair.name]={main:[[destination(repair.name)],[destination(fail.name)]]};
w.connections[repair.name]={main:[[destination(revised.name)],[destination(fail.name)]]};
w.connections[revised.name]={main:[[destination(planner.name)],[destination(fail.name)]]};
node('Preparar buscas Pexels').parameters.jsCode=`const plan=$input.first().json; const brief=$('Normalizar Briefing').item.json;
const queries=plan.image_queries??[];
if(queries.length)return queries.slice(0,6).map(q=>({json:q}));
// A deliberately empty query yields no unrelated stock fallback.
return [{json:{query:'',slide_index:null,skip:true}}];`;
// Existing API returns no candidates for an empty query; media failures keep a complete text layout.
const compose=node('Compor slides - Regras editoriais OutDeck');
compose.parameters.jsCode=read('composer.js');
compose.notes='Sete famílias de referências; copy integral; seleção semântica; até seis fotos distintas; slots editáveis. O motor evita truncar conteúdo para caber.';
const refiner={id:crypto.randomUUID(),name:'Refinar canvas - Contraste e integridade',type:'n8n-nodes-base.code',typeVersion:2,position:[2340,-1120],onError:'continueErrorOutput',parameters:{mode:'runOnceForAllItems',jsCode:read('canvas-refiner.js')},notesInFlow:true,notes:'Etapa de refinamento sem chamada LLM: títulos completos, contraste, proporções, orçamento de mídia e ausência de sobreposição entre textos.'};
w.nodes.push(refiner);
w.connections[compose.name]={main:[[destination(refiner.name)],[destination(fail.name)]]};
w.connections[refiner.name]={main:[[destination('Validar presentation_spec')],[destination(fail.name)]]};
let validator=read('validator-before.js');
validator=validator.replace('delete element.font_face;','if (element.font_face && !["Anton","DM Serif Display","Manrope","Poppins","Montserrat","Barlow Condensed"].includes(element.font_face)) delete element.font_face;');
validator=validator.replace("shapeCount > 3","shapeCount > 45").replace("Use no máximo 3 formas de apoio por slide; prefira SVGs do catálogo.","Canvas excedeu o orçamento de formas editáveis.");
validator=validator.replace("['rect','round_rect','ellipse','line']","['rect','round_rect','ellipse','line','cut_rect']");
validator=validator.replace('isCoverOrClosingSlide && !hasTextureLayer','brief.reference_family?.texture && isCoverOrClosingSlide && !hasTextureLayer');
validator=validator.replace("String(brief.source_material ?? '').matchAll", "evidenceText.matchAll");
const start=validator.indexOf('  } else if (existingTitle &&'),end=validator.indexOf("  let notes =",start);
if(start<0 || end<0)throw new Error('Title guard patch anchor not found');
validator=validator.slice(0,start)+'  }\n'+validator.slice(end);
// Preserve the separate canvas report for inspection in n8n.
validator=validator.replace('normalization: { clipped_frames:','design_audit: $items("Refinar canvas - Contraste e integridade")[0].json.design_audit, normalization: { clipped_frames:');
node('Validar presentation_spec').parameters.jsCode=validator;
node('Chamar Processor').parameters.url='http://outdeck-processor-reference-v4:5000/api/v1/render';
node('Chamar Processor').parameters.options={timeout:300000};
// A failed required photo import must not silently remove the picture and leave a half-empty canvas.
const applyAssets=node('Aplicar assets Pexels');
applyAssets.parameters.jsCode=applyAssets.parameters.jsCode.replace('if (!asset?.storage_key) continue;', "if (!asset?.storage_key) throw new Error('Foto selecionada não foi importada: ' + element.pexels_photo_id);");
const exportGuard={id:crypto.randomUUID(),name:'Validar exportações - PDF e PPTX',type:'n8n-nodes-base.code',typeVersion:2,position:[4130,-1120],onError:'continueErrorOutput',parameters:{mode:'runOnceForAllItems',jsCode:`const raw=$input.first().json;
const result=raw.body??raw;
const count=$('Normalizar Briefing').item.json.slide_count;
if(result.status!=='completed'||!result.validation?.pptx_zip_valid||!result.validation?.pdf_generated||!result.artifacts?.pptx?.size_bytes||!result.artifacts?.pdf?.size_bytes||result.artifacts?.thumbnails?.length!==count)throw new Error('Exportação incompleta: o PPTX, o PDF e todas as prévias precisam estar disponíveis antes de concluir.');
return [{json:result}];`}};
w.nodes.push(exportGuard);
w.connections['Chamar Processor']={main:[[destination(exportGuard.name)],[destination(fail.name)]]};
w.connections[exportGuard.name]={main:[[destination('Status - RENDERING PPTX')],[destination(fail.name)]]};
// Every critical stage reports a failure instead of leaving the dashboard at 10%.
for(const name of ['Normalizar Briefing','Preparar buscas Pexels','Juntar Pexels e roteiro','Preparar buscas SVG','Juntar SVGs','Juntar patterns Cloudinary','Aplicar assets Pexels','Chamar Processor']){
  node(name).onError='continueErrorOutput';
  const c=w.connections[name];if(c)c.main[1]=[destination(fail.name)];
}
fail.parameters.jsonBody="={{ { jobId: $('Webhook').first().json.body?.jobId || $('Webhook').first().json.body?.job_id, status:'FAILED',stepName:'FAILED',progress:100,message:'A geração foi interrompida por uma falha de conteúdo, mídia ou renderização. Consulte a execução do Reference Studio v4.',error:'Reference Studio v4: ' + String($json.error?.message || $json.error || 'etapa não concluída').replace(/Bearer\\s+\\S+/gi,'[redacted]').slice(0,400) } }}";
w.id='outdeckrefv4a1004';w.name='OutDeck - Reference Studio v4 (7 estilos + refino)';w.active=false;
w.description='Workflow paralelo. Sete referências fiéis em hierarquia, grade, tipografia, densidade e imagem. Copy Workers AI + composição determinística + refinador de canvas + renderer isolado. O workflow editorial anterior continua disponível.';
const webhook=node('Webhook');webhook.parameters.path='pptx-generate-reference-v4';webhook.webhookId=crypto.randomUUID();
for(const field of ['createdAt','updatedAt','versionId','activeVersionId','versionCounter','triggerCount','staticData','pinData','shared','tags','versionMetadata'])delete w[field];
for(const n of w.nodes)n.id=crypto.randomUUID();
// Aggregators combine many Pexels/SVG results. Cross-node lookups target singleton records,
// so they must not rely on n8n's ambiguous item pairing after those aggregations.
for(const n of w.nodes){
  for(const key of ['jsCode','jsonBody','url'])if(typeof n.parameters[key]==='string')n.parameters[key]=n.parameters[key].replace(/\$\((['"])[^'"]+\1\)\.item\.json/g,match=>match.replace('.item.json','.first(0,0).json')).replace(/(\$\((['"])[^'"]+\2\))\.first\(\)\.json/g,'$1.first(0,0).json');
}
const names=new Set(w.nodes.map(n=>n.name));
for(const [source,c] of Object.entries(w.connections)){
  if(!names.has(source))throw new Error('Dangling source');
  for(const outputs of Object.values(c))for(const edges of outputs)for(const edge of edges)if(!names.has(edge.node))throw new Error('Dangling edge');
}
fs.writeFileSync(outputPath,JSON.stringify([w],null,2));
fs.writeFileSync(path.join(root,'normalizer.js'),node('Normalizar Briefing').parameters.jsCode);
fs.writeFileSync(path.join(root,'validator.js'),validator);
console.log(JSON.stringify({id:w.id,name:w.name,nodes:w.nodes.length,webhook:webhook.parameters.path,families:Object.keys(families),renderer:node('Chamar Processor').parameters.url}));
