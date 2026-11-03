// In-process resource/contract checks. No child processes, network or model calls.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path');
const {prepareSceneResources}=require('../dist/services/design-scene-resources.js');
const {compileScene}=require('../dist/services/design-scene.js');
const {buildCreativeContext}=require('../dist/services/design-creative-context.js');
const {resolveDesignImage}=require('../dist/services/design-images.js');
const base=()=>({schema:'outdeck.design/1',id:'test',title:'Study',version:0,assets:{},fonts:{},nodes:{},artboards:[],datasets:{}});
const direction={concept:'Um lápis ilustra a ideia de desenhar em conversa.',typography:'Anton para foco, uma serifada para contraste.',imagery:'Lápis vetorial original e autocontido.',rhythm:'Um objeto dominante e uma frase curta.',palette:{paper:'#FFF4E4',ink:'#19251C',accent:'#D85425',muted:'#76766A',card:'#D4D4BF',alternate:'#DCA623'}};
const plan=()=>({title:'Dê forma à ideia',direction,resources:{fonts:['gf-anton-400-normal'],svgs:[]},artboards:[{name:'Study',width:1080,height:1350,background:'#FFF4E4',nodes:[{id:'title',kind:'text',box:[64,120,900,300],text:'DÊ FORMA',font_id:'font:gf-anton-400-normal',size:180,role:'title'}]}]});
async function storage(t){const root=await fs.mkdtemp(path.join(os.tmpdir(),'outdeck-creative-resources-')),old=process.env.OUTDECK_STORAGE_ROOT;process.env.OUTDECK_STORAGE_ROOT=root;t.after(()=>{if(old===undefined)delete process.env.OUTDECK_STORAGE_ROOT;else process.env.OUTDECK_STORAGE_ROOT=old;});return root;}

test('declarative scene fonts resolve verified catalog bytes without altering the input document or requiring a model round trip',async()=>{
 const original=base(),raw=plan(),before=JSON.stringify(original),prepared=await prepareSceneResources(original,raw);
 assert.equal(JSON.stringify(original),before);assert.equal(prepared.operations.length,2);assert.ok(prepared.document.fonts['font:gf-anton-400-normal']);
 assert.equal(compileScene(prepared.document,prepared.scene,'request','task')[0].operations.filter(op=>op.op==='node.add').length,1);
 const replay=await prepareSceneResources(prepared.document,prepared.scene);assert.equal(replay.operations.length,0);assert.deepEqual(replay.scene,prepared.scene);
 assert.equal(raw.artboards[0].nodes[0].font_id,'font:gf-anton-400-normal');
});
test('declarative resources cannot replace a conflicting existing font and reject invented catalog variants',async()=>{
 const prepared=await prepareSceneResources(base(),plan());prepared.document.fonts['font:gf-anton-400-normal'].family='Manual custom face';
 await assert.rejects(prepareSceneResources(prepared.document,plan()),error=>error.code==='DESIGN_SCENE_RESOURCE_CONFLICT');
 const bad=plan();bad.resources.fonts=['gf-invented-face'];await assert.rejects(prepareSceneResources(base(),bad),error=>error.code==='DESIGN_FONT_CATALOG');
});
test('declarative SVG aliases are sanitized, content-addressed and stable across approval/replay',async t=>{
 await storage(t);const raw=plan();raw.resources.svgs=[{id:'pencil',svg:'<svg viewBox="0 0 40 100"><path fill="#E4AC28" d="M0 0H40V80L20 100L0 80Z"/></svg>'}];raw.artboards[0].nodes.push({id:'illustration',kind:'image',box:[750,500,180,450],asset_ref:'pencil',fit:'contain'});
 const prepared=await prepareSceneResources(base(),raw),node=prepared.scene.artboards[0].nodes[1];assert.match(node.asset_id,/^[a-f0-9-]{36}$/);assert.equal(node.asset_ref,undefined);assert.equal(raw.artboards[0].nodes[1].asset_ref,'pencil');
 const replay=await prepareSceneResources(prepared.document,prepared.scene);assert.equal(replay.operations.length,0);assert.equal(replay.scene.artboards[0].nodes[1].asset_id,node.asset_id);
 assert.ok(prepared.document.assets[node.asset_id].metadata.sha256);assert.equal(prepared.document.assets[node.asset_id].media_type,'image/svg+xml');
 assert.ok(compileScene(prepared.document,prepared.scene,'request','task')[0].operations.some(op=>op.op==='node.add'&&op.node.kind==='image'));
});
test('scene SVG declarations never authorize scripts, remote URLs, duplicate aliases or undeclared assets',async t=>{
 await storage(t);
 for(const svg of ['<svg><script>alert(1)</script></svg>','<svg><use href="https://invalid.example/private"/></svg>']){const raw=plan();raw.resources.svgs=[{id:'bad',svg}];await assert.rejects(prepareSceneResources(base(),raw),error=>error.code==='DESIGN_SVG_UNSAFE');}
 const unknown=plan();unknown.artboards[0].nodes.push({id:'image',kind:'image',box:[0,0,10,10],asset_ref:'missing'});await assert.rejects(prepareSceneResources(base(),unknown),error=>error.code==='DESIGN_SCENE_RESOURCE_ID');
 const duplicate=plan(),svg='<svg viewBox="0 0 10 10"><rect width="10" height="10"/></svg>';duplicate.resources.svgs=[{id:'same',svg},{id:'same',svg}];await assert.rejects(prepareSceneResources(base(),duplicate),error=>error.code==='DESIGN_SCENE_RESOURCE_ID');
});
test('reference language informs art direction while an explicit user style takes precedence',()=>{
 const doc=base();const fromImage=buildCreativeContext('Crie uma arte seguindo a referência',doc,[],[{id:'ref',summary:'Editorial clássico elegante, luxo, serifas e minimalismo.'}]);assert.equal(fromImage.principles[0].id,'quiet-editorial');
 const explicit=buildCreativeContext('Quero um cartaz tipográfico urbano ousado festival condensada',doc,[],[{id:'old',summary:'Editorial clássico elegante, luxo, serifas e minimalismo.'}]);assert.equal(explicit.principles[0].id,'type-as-image');
});

test('photographic editorial direction does not receive unrelated stock native fragments as its creative repertoire',()=>{
 const context=buildCreativeContext('Portfólio editorial, apresentação com fotografia e retrato humano.',base());assert.ok(context.principles.some(principle=>principle.id==='photographic-editorial'));assert.equal(context.native_fragments.length,0);assert.ok(context.creative_standard.review_questions.length>3);assert.match(context.quality_target,/context-specific/);
});
test('searched photographs resolve into an exact cached scene with provenance and no second import on replay',async()=>{
 const raw=plan(),doc=base();raw.resources.images=[{id:'hero',source:'pexels',source_id:'1042'}];raw.artboards[0].nodes.push({id:'photo',kind:'image',box:[0,520,1080,600],asset_ref:'hero',fit:'cover',image_style:{crop:{x:.1,y:0,w:.8,h:1}}});
 let imports=0;const context={document:()=>doc,principal:{kind:'user',id:'user'},message:'Crie um cartaz com uma fotografia editorial.',canImportPhoto:id=>id===1042,media:async(method,url,body)=>{imports++;assert.equal(method,'POST');assert.equal(url,'/api/v1/media/pexels/import');assert.equal(body.photoId,1042);return {asset_id:'762988d7-c809-40fc-9a9d-659b2bfb7981',storage_key:'pexels.jpg',photographer:'Example Photographer',source_url:'https://www.pexels.com/photo/1042/'};}};
 const prepared=await prepareSceneResources(doc,raw,input=>resolveDesignImage(input,context)),image=prepared.scene.artboards[0].nodes[1],asset=prepared.document.assets[image.asset_id];assert.equal(imports,1);assert.equal(asset.metadata.source,'pexels');assert.equal(asset.metadata.photographer,'Example Photographer');assert.equal(prepared.scene.resources.images.length,0);assert.deepEqual(image.image_style.crop,raw.artboards[0].nodes[1].image_style.crop);
 const replay=await prepareSceneResources(prepared.document,prepared.scene,()=>{throw Error('Approval must use the cached asset');});assert.equal(replay.operations.length,0);assert.equal(replay.scene.artboards[0].nodes[1].asset_id,image.asset_id);assert.equal(imports,1);
});
test('declarative photo assets retain search authorization and reference images remain inspiration without explicit placement',async()=>{
 const raw=plan();raw.resources.images=[{id:'hero',source:'pexels',source_id:'9999'}];const context={document:base,principal:{kind:'user',id:'user'},message:'Use apenas como referência.',canImportPhoto:()=>false,media:async()=>{throw Error('Unauthorized imports must not reach media');}};
 await assert.rejects(prepareSceneResources(base(),raw,input=>resolveDesignImage(input,context)),error=>error.code==='DESIGN_IMAGE_SEARCH');
 raw.resources.images=[{id:'hero',source:'reference',source_id:'private-reference'}];await assert.rejects(prepareSceneResources(base(),raw,input=>resolveDesignImage(input,context)),error=>error.code==='DESIGN_REFERENCE_PLACEMENT');
});
test('known SVG aliases repair a path wrapper and image opacity without inventing content or fetching a URL',async t=>{
 await storage(t);const raw=plan();raw.resources.svgs=[{id:'mark',svg:'<svg viewBox="0 0 10 10"><path d="M0 0L10 10" stroke="#000000"/></svg>'}];raw.artboards[0].nodes.push({id:'graphic',kind:'path',box:[0,400,100,100],asset_ref:'svg:mark',image_style:{opacity:.9}});
 const prepared=await prepareSceneResources(base(),raw),node=prepared.scene.artboards[0].nodes[1];assert.equal(node.kind,'image');assert.equal(node.style.opacity,.9);assert.equal(node.image_style.opacity,undefined);assert.equal(node.asset_ref,undefined);assert.ok(node.asset_id);
});

test('explicit real catalog IDs on text resolve without a namespace or redundant registration call',async()=>{
 const raw=plan();raw.resources.fonts=[];raw.direction={...raw.direction,font_id:'gf-anton-400-normal'};raw.artboards[0].nodes[0].font_id='gf-barlowcondensed-400-normal';const before=JSON.stringify(raw),prepared=await prepareSceneResources(base(),raw);
 assert.equal(JSON.stringify(raw),before);assert.equal(prepared.scene.direction.font_id,'font:gf-anton-400-normal');assert.equal(prepared.scene.artboards[0].nodes[0].font_id,'font:gf-barlowcondensed-400-normal');assert.ok(prepared.document.fonts['font:gf-barlowcondensed-400-normal']);assert.equal(prepared.operations.filter(op=>op.op==='font.put').length,2);
 const unknown=plan();unknown.resources.fonts=[];unknown.artboards[0].nodes[0].font_id='gf-not-a-real-font';const unresolved=await prepareSceneResources(base(),unknown);assert.throws(()=>compileScene(unresolved.document,unresolved.scene,'request','task'),e=>e.code==='DESIGN_FONT_MISSING');
});
