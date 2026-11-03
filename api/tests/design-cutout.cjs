// Transport/provenance checks use a deterministic matte; real local BiRefNet
// inference is exercised by ops/design-images smoke, not simulated here.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path'),{randomUUID}=require('node:crypto');
const {createCanvas}=require('@napi-rs/canvas');
const {removeDesignBackground,CUTOUT_MODEL_SHA}=require('../dist/services/design-cutout.js');
const {saveDesignAsset}=require('../dist/services/design-assets.js');
const {prepareSceneResources}=require('../dist/services/design-scene-resources.js');
async function fixture(t){
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'outdeck-cutout-')),old=process.env.OUTDECK_STORAGE_ROOT;process.env.OUTDECK_STORAGE_ROOT=root;
 t.after(async()=>{if(old===undefined)delete process.env.OUTDECK_STORAGE_ROOT;else process.env.OUTDECK_STORAGE_ROOT=old;assert.equal(path.dirname(root),path.resolve(os.tmpdir()));await fs.rm(root,{recursive:true,force:true});});
 const canvas=createCanvas(80,100),ctx=canvas.getContext('2d');ctx.fillStyle='#87a38b';ctx.fillRect(0,0,80,100);ctx.fillStyle='#b64d27';ctx.fillRect(20,10,40,90);
 const asset=await saveDesignAsset(canvas.toBuffer('image/png'),'png','image/png',{source:'pexels',source_id:'123',photographer:'Test author',source_url:'https://www.pexels.com/photo/123/'},{width:80,height:100});
 ctx.clearRect(0,0,80,100);ctx.fillStyle='#b64d27';ctx.fillRect(20,10,40,90);const png=canvas.toBuffer('image/png');
 const response={ok:true,png:png.toString('base64'),width:80,height:100,model:'birefnet-general-lite',model_sha256:CUTOUT_MODEL_SHA,transparent_fraction:.55,opaque_fraction:.45,foreground_bounds:{x:.25,y:.1,w:.5,h:.9},warnings:[]};
 const document={schema:'outdeck.design/1',id:randomUUID(),title:'Cutout contract',version:0,assets:{[asset.id]:asset},fonts:{},nodes:{},artboards:[],datasets:{}};
 return{document,asset,response};
}
test('segmentation coalesces repeated work, preserves source/attribution and returns a real alpha PNG',async t=>{
 const {document,asset,response}=await fixture(t),original=JSON.stringify(document);let calls=0;
 const worker=async payload=>{calls++;assert.ok(Buffer.from(payload.image,'base64').length>0);assert.equal(payload.feather,.5);return structuredClone(response);};
 const [a,b]=await Promise.all([removeDesignBackground(document,asset,{feather:.5},undefined,worker),removeDesignBackground(document,asset,{feather:.5},undefined,worker)]);
 assert.equal(calls,1);assert.equal(a.id,b.id);assert.notEqual(a.id,asset.id);assert.equal(a.media_type,'image/png');assert.equal(a.metadata.photographer,'Test author');assert.equal(a.metadata.source_asset_id,asset.id);assert.deepEqual(a.metadata.processing.foreground_bounds,response.foreground_bounds);assert.equal(JSON.stringify(document),original);
 const again=await removeDesignBackground(document,asset,{feather:.5},undefined,worker);assert.equal(calls,1);assert.equal(again.id,a.id);
});
test('invalid settings, media and unverifiable output never replace the source',async t=>{
 const {document,asset,response}=await fixture(t),original=JSON.stringify(document);
 await assert.rejects(()=>removeDesignBackground(document,{...asset,media_type:'image/svg+xml'},{}),e=>e.code==='DESIGN_CUTOUT_INPUT');
 await assert.rejects(()=>removeDesignBackground(document,asset,{erode:3}),e=>e.code==='DESIGN_CUTOUT_OPTIONS');
 for(const bad of [{...response,model_sha256:'wrong'},{...response,width:999},{...response,png:Buffer.from('fake image').toString('base64')},{...response,transparent_fraction:NaN}])await assert.rejects(()=>removeDesignBackground(document,asset,{},undefined,async()=>bad),e=>e.code==='DESIGN_CUTOUT_RESPONSE');
 const opaque=createCanvas(80,100),context=opaque.getContext('2d');context.fillStyle='#b64d27';context.fillRect(0,0,80,100);await assert.rejects(()=>removeDesignBackground(document,asset,{},undefined,async()=>({...response,png:opaque.toBuffer('image/png').toString('base64')})),e=>e.code==='DESIGN_CUTOUT_RESPONSE');
 assert.equal(JSON.stringify(document),original);
});
test('declarative cutouts resolve before approval and retain both source and cached derivative operations',async t=>{
 const {document,asset,response}=await fixture(t),derivative=await removeDesignBackground(document,asset,{},undefined,async()=>response);
 const direction={concept:'Um retrato real atravessa uma palavra.',typography:'Fonte condensada de contraste alto.',imagery:'Fotografia recortada com origem preservada.',rhythm:'Um foco e uma pausa.',palette:{paper:'#eeeeee',ink:'#111111',accent:'#bb4422',muted:'#777777',card:'#dddddd',alternate:'#eeeecc'}};
 const raw={title:'Camadas reais',direction,resources:{images:[{id:'hero',source:'existing',source_id:asset.id,remove_background:true}]},artboards:[{name:'Portrait',width:800,height:1000,background:'#eeeeee',nodes:[{id:'photo',kind:'image',box:[0,0,800,1000],asset_ref:'hero'}]}]};let calls=0;
 const prepared=await prepareSceneResources(document,raw,undefined,async(doc,source,options)=>{calls++;assert.equal(source.id,asset.id);assert.equal(options.feather,0);return derivative;});
 assert.equal(calls,1);assert.equal(prepared.scene.artboards[0].nodes[0].asset_id,derivative.id);assert.ok(prepared.document.assets[asset.id]);assert.ok(prepared.document.assets[derivative.id]);assert.ok(prepared.operations.some(op=>op.op==='asset.put'&&op.asset.id===derivative.id));assert.deepEqual(prepared.scene.resources.images,[]);assert.equal(document.assets[derivative.id],undefined);
});
