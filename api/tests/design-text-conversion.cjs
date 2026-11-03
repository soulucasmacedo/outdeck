const {test}=require('node:test');
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path');
const {designCore,designBinary,runDesignProcess}=require('../dist/services/design-core.js');
const {registerDesignFont}=require('../dist/services/design-fonts.js');
const {loadDesignResources}=require('../dist/services/design-resources.js');
const {convertDesignText,restoreDesignText}=require('../dist/services/design-text-conversion.js');

async function apply(document,operations){return(await designCore({action:'apply',document,base_version:document.version,transaction_id:randomUUID(),actor:'user',operations})).document;}
async function fixture(overrides={}){
 let document=(await designCore({action:'create',id:randomUUID(),title:'Real text conversion'})).document;
 const font=await registerDesignFont('gf-inter-700-normal');
 document=await apply(document,[...font.operations,{op:'artboard.add',artboard:{id:'page',name:'Typography',frame:{x:0,y:0,w:800,h:400},background:null}},
  {op:'node.add',node:{id:'parent',kind:'group',artboard_id:'page',frame:{x:35,y:25,w:720,h:320},rotation:7}},
  {op:'node.add',node:{id:'title',kind:'text',name:'Título editorial',artboard_id:'page',parent_id:'parent',frame:{x:40,y:35,w:600,h:180},rotation:-4,z_index:9,text:{runs:[{text:'Arte Livre',font_id:font.font_id,font_size:92,fill:{type:'solid',color:[.9,.2,.1,.8]}}],line_height:1.2,wrap:false,overflow:'clip'},style:{opacity:.63,blend_mode:'multiply',effects:[{type:'shadow',color:[0,0,0,.2],blur:2,offset_x:3,offset_y:4}]},metadata:{semantic_role:'title',custom:'preserved'},...overrides}}
 ]);return document;
}
async function withTemp(t){
 const base=await fs.realpath(os.tmpdir()),directory=await fs.mkdtemp(path.join(base,'outdeck-text-test-'));
 t.after(async()=>{const actual=await fs.realpath(directory);assert.equal(path.dirname(actual),base);assert.ok(path.basename(actual).startsWith('outdeck-text-test-'));await fs.rm(actual,{recursive:true,force:true,maxRetries:3,retryDelay:100});});return directory;
}
async function exportedPng(document,directory,name){
 const output=path.join(directory,name);await runDesignProcess(designBinary('export'),{document,format:'png',artboard_ids:['page'],background:'transparent',assets:await loadDesignResources(document)},['--output',output],undefined,60000);return fs.readFile(output);
}
async function pixels(bytes){const{loadImage,createCanvas}=require('@napi-rs/canvas');const image=await loadImage(bytes),canvas=createCanvas(image.width,image.height),context=canvas.getContext('2d');context.drawImage(image,0,0);return{width:image.width,height:image.height,data:context.getImageData(0,0,image.width,image.height).data};}

test('native exporter produces real editable glyph curves and restoration keeps original text and placement',async t=>{
 const document=await fixture(),before=structuredClone(document),result=await convertDesignText(document,'title',{mode:'paths'});
 assert.deepEqual(document,before,'conversion must return operations without mutating the document');
 assert.equal(result.mode,'paths');assert.ok(result.path_count>0);assert.equal(result.operations[0].op,'node.replace');
 const group=result.operations[0].node,children=result.operations.slice(1).map(op=>op.node);
 for(const key of ['id','parent_id','artboard_id','frame','rotation','z_index','visible','locked','user_edited'])assert.deepEqual(group[key],document.nodes.title[key]);
 assert.equal(group.style.opacity,.63);assert.equal(group.style.blend_mode,'multiply');assert.deepEqual(group.style.effects,document.nodes.title.style.effects);
 assert.ok(children.every(node=>node.kind==='path'&&node.parent_id==='title'&&node.style.opacity===1&&!node.style.effects));
 assert.ok(children.some(node=>node.path.commands.some(command=>['cubic','quadratic'].includes(command.op))),'rectangles are not a glyph outline substitute');
 assert.equal(result.operations.filter(op=>op.op==='asset.put').length,0,'paths must not be raster assets');
 const converted=await apply(document,result.operations);assert.equal(converted.nodes.title.kind,'group');
 const directory=await withTemp(t),originalPixels=await pixels(await exportedPng(document,directory,'original.png')),convertedPixels=await pixels(await exportedPng(converted,directory,'curves.png'));
 assert.equal(originalPixels.width,convertedPixels.width);assert.equal(originalPixels.height,convertedPixels.height);
 let alphaDifference=0,alphaTotal=0;for(let i=3;i<originalPixels.data.length;i+=4){alphaDifference+=Math.abs(originalPixels.data[i]-convertedPixels.data[i]);alphaTotal+=originalPixels.data[i];}
 assert.ok(alphaTotal>10000,'the native renderer drew visible text');assert.ok(alphaDifference/alphaTotal<.08,`native outlines preserve glyph pixels: ${alphaDifference/alphaTotal}`);
 const restored=await apply(converted,restoreDesignText(converted,'title').operations);
 assert.equal(restored.nodes.title.kind,'text');assert.deepEqual(restored.nodes.title.text,document.nodes.title.text);assert.deepEqual(restored.nodes.title.frame,document.nodes.title.frame);assert.deepEqual(restored.nodes.title.style,document.nodes.title.style);assert.equal(restored.nodes.title.metadata.custom,'preserved');assert.equal(restored.nodes.title.metadata.text_conversion,undefined);assert.equal(Object.keys(restored.nodes).length,Object.keys(document.nodes).length);
});

test('PNG conversion creates a real transparent asset, retains compositing once and can be restored',async t=>{
 const storage=await withTemp(t),prior=process.env.OUTDECK_STORAGE_ROOT;process.env.OUTDECK_STORAGE_ROOT=storage;t.after(()=>{if(prior===undefined)delete process.env.OUTDECK_STORAGE_ROOT;else process.env.OUTDECK_STORAGE_ROOT=prior;});
 const document=await fixture(),result=await convertDesignText(document,'title',{mode:'png',scale:1.5});assert.ok(result.asset_id);
 const assetOperation=result.operations.find(op=>op.op==='asset.put');assert.equal(assetOperation.asset.media_type,'image/png');
 const converted=await apply(document,result.operations),image=Object.values(converted.nodes).find(node=>node.parent_id==='title');assert.equal(image.kind,'image');assert.equal(image.image.asset_id,result.asset_id);assert.equal(image.style.opacity,1);assert.deepEqual(image.style.effects,[]);assert.equal(converted.nodes.title.style.opacity,.63);
 const resources=await loadDesignResources({...converted,nodes:{[image.id]:{...image,parent_id:null}}}),png=Buffer.from(resources[result.asset_id],'base64'),decoded=await pixels(png);
 assert.equal(decoded.width,900);assert.equal(decoded.height,270);let transparent=0,painted=0;for(let i=3;i<decoded.data.length;i+=4){if(decoded.data[i]===0)transparent++;if(decoded.data[i]>0)painted++;}assert.ok(transparent>painted);assert.ok(painted>1000);
 const restored=await apply(converted,restoreDesignText(converted,'title').operations);assert.deepEqual(restored.nodes.title.text,document.nodes.title.text);assert.equal(restored.nodes.title.kind,'text');
});

test('outline-only typography uses actual stroked glyph paths with no fill or raster substitute',async()=>{
 const document=await fixture(),stroke={paint:{type:'solid',color:[.1,.3,.9,1]},width:2,cap:'round',join:'round'},result=await convertDesignText(document,'title',{mode:'paths',fill:'none',stroke});
 const children=result.operations.filter(op=>op.op==='node.add').map(op=>op.node);assert.ok(children.length>0);assert.ok(children.every(node=>node.kind==='path'&&node.style.fills.length===0&&node.style.stroke.width===2));assert.ok(result.operations.every(op=>op.op!=='asset.put'));const converted=await apply(document,result.operations);assert.equal(converted.nodes.title.kind,'group');
});

test('restoring ignores snapshot placement and refuses unrelated or newly added descendants and missing fonts',async()=>{
 const document=await fixture(),conversion=await convertDesignText(document,'title'),converted=await apply(document,conversion.operations);
 const moved=await apply(converted,[{op:'node.update',id:'title',patch:{frame:{x:75,y:90,w:600,h:180},rotation:16,z_index:42}}]);
 moved.nodes.title.metadata.text_conversion.original.parent_id='external-group';moved.nodes.title.metadata.text_conversion.original.artboard_id='external-page';moved.nodes.title.metadata.text_conversion.original.frame={x:-999,y:-999,w:1,h:1};
 const restored=await apply(moved,restoreDesignText(moved,'title').operations);assert.equal(restored.nodes.title.parent_id,'parent');assert.equal(restored.nodes.title.artboard_id,'page');assert.deepEqual(restored.nodes.title.frame,moved.nodes.title.frame);assert.equal(restored.nodes.title.rotation,16);assert.equal(restored.nodes.title.z_index,42);
 const tampered=structuredClone(converted);tampered.nodes.title.metadata.text_conversion.original.id='parent';assert.throws(()=>restoreDesignText(tampered,'title'),error=>error.code==='DESIGN_TEXT_RESTORE');
 const invalidFont=structuredClone(converted);invalidFont.nodes.title.metadata.text_conversion.original.text.runs[0].font_id='font:not-registered';assert.throws(()=>restoreDesignText(invalidFont,'title'),error=>error.code==='DESIGN_TEXT_RESTORE_FONT');
 const unrelated=structuredClone(converted);unrelated.nodes.title.metadata.text_conversion.children=['parent'];assert.throws(()=>restoreDesignText(unrelated,'title'),error=>error.code==='DESIGN_TEXT_RESTORE_CHILDREN');
 const withManualChild=await apply(converted,[{op:'node.add',node:{id:'manual',kind:'rect',artboard_id:'page',parent_id:'title',frame:{x:0,y:0,w:20,h:20}}}]);assert.throws(()=>restoreDesignText(withManualChild,'title'),error=>error.code==='DESIGN_TEXT_RESTORE_CHILDREN');
});

test('conversion validates locks, unsupported targets, bounded output and cancellation without changing source',async()=>{
 const document=await fixture(),locked=structuredClone(document);locked.nodes.parent.locked=true;await assert.rejects(convertDesignText(locked,'title'),error=>error.code==='DESIGN_TEXT_LOCKED');
 await assert.rejects(convertDesignText(document,'parent'),error=>error.code==='DESIGN_TEXT_KIND');await assert.rejects(convertDesignText(document,'title',{mode:'png',scale:99}),error=>error.code==='DESIGN_TEXT_OPTIONS');
 const huge=structuredClone(document);huge.nodes.title.frame={x:0,y:0,w:8000,h:8000};await assert.rejects(convertDesignText(huge,'title'),error=>error.code==='DESIGN_TEXT_LIMIT');
 const controller=new AbortController();controller.abort();await assert.rejects(convertDesignText(document,'title',{},controller.signal),error=>error.code==='DESIGN_CANCELLED');assert.equal(document.nodes.title.kind,'text');
});
