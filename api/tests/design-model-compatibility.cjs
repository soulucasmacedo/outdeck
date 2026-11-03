const {test}=require('node:test'),assert=require('node:assert/strict');
const {requestedDesignCount}=require('../dist/services/design-creation-count.js'),{publicDesignModelText}=require('../dist/services/design-model-public-text.js');
const {designAgentModel}=require('../dist/services/design-agent-model.js'),{prepareSceneResources}=require('../dist/services/design-scene-resources.js');
const fixture=require('./fixtures/design-photographic-model.json');

test('Portuguese written counts survive a later singular page description and keep explicit limits',()=>{
 for(const [text,count]of [['Crie duas páginas de apresentação, uma capa e uma página interna',2],['Quero três artes',3],['Prefiro doze pranchetas',12],['Crie 8 slides, melhor quatro slides',4],['Crie uma arte',1],['Crie treze páginas',13],['Crie 100 páginas',100],['Crie uma apresentação em 1600x1000 px',undefined]])assert.equal(requestedDesignCount(text),count,text);
});

test('provider channel framing exposes only a final answer and never textual tool syntax',()=>{
 for(const text of ['<|channel|>analysis<|end|>private-sentinel<|start|>assistant to=functions.use_image<|call|>','<|im_start|>assistant<|meta_sep|>analysis<|im_sep|>private-sentinel<|im_end|>'])assert.equal(publicDesignModelText(text),'');
 assert.equal(publicDesignModelText('<|channel|>analysis<|end|>private-sentinel<|start|>assistant<|channel|>final<|end|>Pronto.<|return|>'),'Pronto.');
 assert.equal(publicDesignModelText('<|im_start|>assistant<|meta_sep|>final<|im_sep|>Direção preparada.<|fim_suffix|>'),'Direção preparada.');
 assert.equal(publicDesignModelText('<think>private-sentinel</think>Texto público.'),'Texto público.');
 assert.equal(publicDesignModelText('Conversa normal.'),'Conversa normal.');
});

test('malformed provider framing fails once while native tool calls remain authoritative',async t=>{
 const keys=['WORKERS_AI_GENERATION_ACCOUNT_ID','WORKERS_AI_GENERATION_API_TOKEN','DESIGN_STUDIO_ACCEPTANCE'],old=Object.fromEntries(keys.map(k=>[k,process.env[k]])),original=global.fetch;
 Object.assign(process.env,{WORKERS_AI_GENERATION_ACCOUNT_ID:'mock-generation',WORKERS_AI_GENERATION_API_TOKEN:'mock-token',DESIGN_STUDIO_ACCEPTANCE:'0'});
 t.after(()=>{global.fetch=original;for(const[k,v]of Object.entries(old))if(v===undefined)delete process.env[k];else process.env[k]=v;});
 let count=0,native=false;global.fetch=async()=>{count++;return new Response(JSON.stringify({choices:[{finish_reason:'stop',message:{content:'<|channel|>analysis<|end|>private-sentinel<|start|>assistant to=functions.use_image<|call|>',tool_calls:native?[{id:'actual-call',type:'function',function:{name:'search_images',arguments:JSON.stringify({query:'creative portrait',orientation:'portrait'})}}]:[]}}]}));};
 await assert.rejects(()=>designAgentModel([{role:'user',content:'create'}],'generation'),error=>error.code==='DESIGN_AI_PROTOCOL');assert.equal(count,1);
 native=true;const result=await designAgentModel([{role:'user',content:'create'}],'generation');assert.equal(result.reply,'');assert.deepEqual(result.tools,[{name:'search_images',query:'creative portrait',orientation:'portrait'}]);assert.equal(count,2);
});

test('recorded photographic proposal resolves exact declared aliases without rewriting its artwork',async()=>{
 const doc={schema:'outdeck.design/1',id:'test',title:'Test',version:0,assets:{},fonts:{},nodes:{},artboards:[],datasets:{}},proposal=fixture.responses.at(-1).tools[0],{name,...raw}=structuredClone(proposal),before=JSON.stringify(raw),allowed=new Set(fixture.photos.map(photo=>String(photo.id)));
 let imports=0,cutouts=0;const source={id:'762988d7-c809-40fc-9a9d-659b2bfb7981',kind:'image',uri:'/api/v1/media/assets/762988d7-c809-40fc-9a9d-659b2bfb7981',media_type:'image/jpeg'};
 const prepared=await prepareSceneResources(doc,raw,async input=>{imports++;assert.ok(allowed.has(input.id));return{...source,id:input.id,metadata:{source_id:input.id}};},async(document,asset)=>{cutouts++;assert.equal(asset.metadata.source_id,'5036161');return{...source,id:'cutout',media_type:'image/png',metadata:{source_asset_id:asset.id}};});
 assert.equal(imports,2);assert.equal(cutouts,1);assert.equal(JSON.stringify(raw),before);assert.equal(prepared.scene.direction.font_id,undefined);
 assert.equal(prepared.scene.artboards[0].intent.dominant_medium,'mixed');assert.equal(prepared.scene.artboards[0].nodes[1].asset_id,'cutout');assert.equal(prepared.scene.artboards[1].nodes[1].asset_id,'17871515');
 for(const[i,board]of prepared.scene.artboards.entries())for(const[j,node]of board.nodes.entries()){assert.deepEqual(node.box,raw.artboards[i].nodes[j].box);assert.equal(node.text,raw.artboards[i].nodes[j].text);}
 assert.equal(prepared.scene.resources.images.length,0);
 const unknown=structuredClone(raw);unknown.artboards[0].intent.dominant_medium='invented';await assert.rejects(prepareSceneResources(doc,unknown));
});
