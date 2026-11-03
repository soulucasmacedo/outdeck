// Native core integration only: no network, model inference or production database.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const {designCore}=require('../dist/services/design-core.js');
const {createMaskGroup,setGroupMask,removeGroupMask,applyCompositing}=require('../dist/services/design-compositing.js');

const paint={type:'solid',color:[1,1,1,1]};
const shadow={type:'shadow',color:[0,0,0,.4],blur:12,offset_x:4,offset_y:9};
const blur={type:'blur',radius:2};
async function apply(document,operations,actor='agent',editable_node_ids=[]){
 return designCore({action:'apply',document,base_version:document.version,transaction_id:randomUUID(),actor,operations,editable_node_ids});
}
async function fixture(maskKind='text'){
 let doc=(await designCore({action:'create',id:randomUUID(),title:'Editable compositing'})).document;
 const mask={id:'mask',name:'Máscara original',kind:maskKind,artboard_id:'p',parent_id:'parent',frame:{x:90,y:80,w:500,h:180},rotation:-13,z_index:40,visible:true};
 if(maskKind==='text')mask.text={runs:[{text:'OUTDECK',font_id:'font:manrope',font_size:96,fill:paint}]};
 if(maskKind==='image')mask.image={asset_id:'photo',fit:'cover'};
 if(maskKind==='path')mask.path={commands:[{op:'move',x:0,y:0},{op:'line',x:300,y:0},{op:'line',x:150,y:180},{op:'close'}]};
 if(maskKind==='group')mask.clip_content=false;
 const operations=[
  {op:'artboard.add',artboard:{id:'p',name:'Composição',frame:{x:320,y:170,w:1200,h:900}}},
  {op:'artboard.add',artboard:{id:'other',name:'Outra página',frame:{x:1600,y:0,w:500,h:500}}},
  {op:'asset.put',asset:{id:'photo',kind:'image',uri:'/assets/fixture.png',media_type:'image/png',width:800,height:600}},
  {op:'node.add',node:{id:'parent',kind:'group',artboard_id:'p',frame:{x:100,y:75,w:900,h:650},rotation:27,z_index:5,clip_content:false}},
  {op:'node.add',node:{id:'photo-layer',kind:'image',artboard_id:'p',parent_id:'parent',frame:{x:70,y:40,w:620,h:350},rotation:19,z_index:10,image:{asset_id:'photo',fit:'cover',crop:{x:.1,y:.2,w:.7,h:.6}},style:{opacity:.8,effects:[shadow,blur]}}},
  {op:'node.add',node:{id:'content-group',kind:'group',artboard_id:'p',parent_id:'parent',frame:{x:30,y:30,w:150,h:150},rotation:11,z_index:20,clip_content:false}},
  {op:'node.add',node:{id:'nested',kind:'rect',artboard_id:'p',parent_id:'content-group',frame:{x:-10,y:12,w:120,h:80},rotation:-8,z_index:3,style:{fills:[paint]}}},
  {op:'node.add',node:mask},
  {op:'node.add',node:{id:'external',kind:'rect',artboard_id:'p',parent_id:'parent',frame:{x:10,y:10,w:20,h:20},z_index:50}},
  {op:'node.add',node:{id:'foreign',kind:'rect',artboard_id:'other',frame:{x:0,y:0,w:50,h:50}}},
 ];
 if(maskKind==='group')operations.push({op:'node.add',node:{id:'mask-child',kind:'ellipse',artboard_id:'p',parent_id:'mask',frame:{x:0,y:0,w:150,h:150},style:{fills:[paint]}}});
 doc=(await apply(doc,operations,'system')).document;return doc;
}
async function transforms(doc){
 const result=await designCore({action:'resolve',document:doc}),map={};
 function walk(nodes){for(const node of nodes){map[node.node.id]=node.transform;walk(node.children);}}
 result.scene.artboards.forEach(board=>walk(board.nodes));return map;
}
function sameTransform(actual,expected){actual.forEach((v,i)=>assert.ok(Math.abs(v-expected[i])<1e-9,`${actual} != ${expected}`));}
function equalArtwork(actual,expected){assert.deepEqual({...actual,version:0},{...expected,version:0});}

test('an image inside editable text retains nested rotations, crops, hierarchy and native undo/redo',async()=>{
 const doc=await fixture(),snapshot=structuredClone(doc),before=await transforms(doc);
 const prepared=createMaskGroup(doc,{mask_node_id:'mask',content_node_ids:['photo-layer','content-group'],group_id:'masked-group'},['p']);
 assert.deepEqual(doc,snapshot,'Preparation must not mutate the live document');
 assert.equal(prepared.group_id,'masked-group');assert.equal(prepared.operations.length,4);
 const result=await apply(doc,prepared.operations),after=result.document;
 assert.equal(after.version,doc.version+1);assert.equal(result.receipt.applied_operations,4);
 assert.deepEqual(after.nodes['masked-group'].mask,{node_id:'mask',mode:'alpha',invert:false});
 assert.equal(after.nodes['masked-group'].parent_id,'parent');assert.equal(after.nodes['masked-group'].rotation,0);
 assert.deepEqual(after.nodes['photo-layer'].image,doc.nodes['photo-layer'].image);
 assert.equal(after.nodes.nested.parent_id,'content-group');
 const positions=await transforms(after);
 for(const id of Object.keys(doc.nodes)){
  sameTransform(positions[id],before[id]);
  assert.deepEqual(after.nodes[id].frame,doc.nodes[id].frame);
  assert.equal(after.nodes[id].rotation,doc.nodes[id].rotation);
  assert.equal(after.nodes[id].z_index,doc.nodes[id].z_index);
 }
 const restored=await apply(after,result.receipt.undo,'system');equalArtwork(restored.document,doc);
 const redone=await apply(restored.document,restored.receipt.undo,'system');equalArtwork(redone.document,after);
});

test('path, image and nested group masks remain native objects rather than flattened copies',async()=>{
 for(const kind of ['path','image','group']){
  const doc=await fixture(kind),before=await transforms(doc);
  const prepared=createMaskGroup(doc,{mask_node_id:'mask',content_node_ids:['photo-layer'],mode:'luminance',invert:true},['p']);
  const result=await apply(doc,prepared.operations);
  assert.equal(result.document.nodes.mask.kind,kind);
  assert.deepEqual(result.document.nodes[prepared.group_id].mask,{node_id:'mask',mode:'luminance',invert:true});
  const after=await transforms(result.document);sameTransform(after.mask,before.mask);
  if(kind==='group'){assert.equal(result.document.nodes['mask-child'].parent_id,'mask');sameTransform(after['mask-child'],before['mask-child']);}
 }
});

test('replacing and removing a mask preserve all children and restore exactly through core undo',async()=>{
 let doc=await fixture();doc=(await apply(doc,createMaskGroup(doc,{mask_node_id:'mask',content_node_ids:['photo-layer'],group_id:'masked'},['p']).operations)).document;
 const old=structuredClone(doc),changed=await apply(doc,setGroupMask(doc,{group_id:'masked',mask_node_id:'photo-layer',mode:'luminance',invert:true},['p']).operations);
 assert.equal(changed.document.nodes.mask.visible,true,'Former mask is released for normal rendering');
 assert.equal(changed.document.nodes.mask.parent_id,'masked');assert.equal(changed.document.nodes.mask.kind,'text');
 assert.deepEqual(changed.document.nodes.mask.text,old.nodes.mask.text);
 const remove=removeGroupMask(changed.document,{group_id:'masked'},['p']);assert.equal(remove.mask_node_id,'photo-layer');
 const removed=await apply(changed.document,remove.operations);
 assert.equal(removed.document.nodes.mask.visible,true);assert.equal(removed.document.nodes['photo-layer'].parent_id,'masked');
 assert.equal(removed.document.nodes.masked.mask,undefined);assert.equal(Object.keys(removed.document.nodes).length,Object.keys(doc.nodes).length);
 const restored=await apply(removed.document,removed.receipt.undo,'system');equalArtwork(restored.document,changed.document);
 const initial=await apply(changed.document,changed.receipt.undo,'system');equalArtwork(initial.document,old);
});

test('native transactions reject dangling/cross-group mask references atomically',async()=>{
 const doc=await fixture(),snapshot=structuredClone(doc);
 const good=createMaskGroup(doc,{mask_node_id:'mask',content_node_ids:['photo-layer'],group_id:'masked'},['p']);
 const bad=[...good.operations,{op:'document.title',title:'Must never be committed'},{op:'node.update',id:'masked',patch:{mask:{node_id:'foreign',mode:'alpha'}}}];
 await assert.rejects(apply(doc,bad),error=>error.code==='INVALID_DOCUMENT'||error.code==='INVALID_MASK');
 assert.deepEqual(doc,snapshot);
 const created=(await apply(doc,good.operations)).document;
 await assert.rejects(apply(created,[{op:'node.remove',id:'mask',cascade:true}]),error=>error.code==='INVALID_MASK'||error.code==='INVALID_DOCUMENT');
 assert.ok(created.nodes.mask);assert.equal(created.nodes.masked.mask.node_id,'mask');
});

test('blend mode, opacity and Blend If coexist with shadows, blur and other styles',async()=>{
 const doc=await fixture(),original=structuredClone(doc),ramp={channel:'luminance',source:[0,.1,.8,1],backdrop:[0,.2,.9,1]};
 const preserved=structuredClone(doc.nodes['photo-layer'].style.effects);
 const first=applyCompositing(doc,{node_ids:['photo-layer'],blend_mode:'multiply',opacity:.65,blend_if:ramp},['p']);
 const result=await apply(doc,first.operations),node=result.document.nodes['photo-layer'];
 assert.deepEqual(doc,original);assert.equal(node.style.blend_mode,'multiply');assert.equal(node.style.opacity,.65);
 assert.deepEqual(node.style.effects,[...preserved,{type:'blend_if',...ramp}]);assert.deepEqual(node.image,doc.nodes['photo-layer'].image);
 const nextRamp={channel:'r',source:[0,0,.4,1],backdrop:[.1,.3,1,1]};
 const updated=await apply(result.document,applyCompositing(result.document,{node_ids:['photo-layer'],blend_if:nextRamp},['p']).operations);
 assert.deepEqual(updated.document.nodes['photo-layer'].style.effects,[...preserved,{type:'blend_if',...nextRamp}]);
 const removed=await apply(updated.document,applyCompositing(updated.document,{node_ids:['photo-layer'],blend_if:null},['p']).operations);
 assert.deepEqual(removed.document.nodes['photo-layer'].style.effects,preserved);
 assert.equal(removed.document.nodes['photo-layer'].style.opacity,.65);assert.equal(removed.document.nodes['photo-layer'].style.blend_mode,'multiply');
 const undo=await apply(result.document,result.receipt.undo,'system');equalArtwork(undo.document,doc);
});

test('preflight rejects out-of-scope, duplicate, nested, existing-mask, cyclic and locked targets without mutations',async()=>{
 const doc=await fixture(),create=input=>createMaskGroup(doc,{mask_node_id:'mask',content_node_ids:['photo-layer'],...input},['p']);
 const original=structuredClone(doc);
 assert.throws(()=>create({content_node_ids:['foreign']}),e=>e.code==='DESIGN_TOOL_SCOPE');
 assert.throws(()=>createMaskGroup(doc,{mask_node_id:'mask',content_node_ids:['photo-layer']},[]),e=>e.code==='DESIGN_TOOL_SCOPE');
 assert.throws(()=>create({content_node_ids:['photo-layer','photo-layer']}));
 assert.throws(()=>create({content_node_ids:['mask']}));
 assert.throws(()=>create({group_id:'parent'}));
 assert.throws(()=>create({content_node_ids:['nested']}),e=>e.code==='DESIGN_MASK_PARENT');
 assert.throws(()=>create({mode:'invalid'}),e=>e.code==='DESIGN_MASK_OPTIONS');
 assert.throws(()=>setGroupMask(doc,{group_id:'parent',mask_node_id:'foreign'},['p']),e=>e.code==='DESIGN_TOOL_SCOPE');
 assert.throws(()=>setGroupMask(doc,{group_id:'parent',mask_node_id:'nested'},['p']),e=>e.code==='DESIGN_MASK_REFERENCE');
 assert.throws(()=>create({content_node_ids:['missing']}));
 const cyclic=structuredClone(doc);cyclic.nodes.parent.parent_id='content-group';
 assert.throws(()=>createMaskGroup(cyclic,{mask_node_id:'mask',content_node_ids:['photo-layer']},['p']),e=>e.code==='DESIGN_MASK_REFERENCE');
 const locked=structuredClone(doc);locked.nodes['photo-layer'].locked=true;
 assert.throws(()=>createMaskGroup(locked,{mask_node_id:'mask',content_node_ids:['photo-layer']},['p']),e=>e.code==='LOCKED');
 const descendantLocked=structuredClone(doc);descendantLocked.nodes.nested.locked=true;
 assert.throws(()=>applyCompositing(descendantLocked,{node_ids:['content-group'],opacity:.5},['p']),e=>e.code==='LOCKED');
 assert.deepEqual(doc,original);
 const masked=(await apply(doc,create({group_id:'masked'}).operations)).document;
 assert.throws(()=>createMaskGroup(masked,{mask_node_id:'photo-layer',content_node_ids:['mask']},['p']),e=>e.code==='DESIGN_MASK_REFERENCE');
 assert.throws(()=>removeGroupMask(masked,{group_id:'masked'},['other']),e=>e.code==='DESIGN_TOOL_SCOPE');
});

test('grouping cannot reorder interleaved external siblings or bypass normal manual-content protection',async()=>{
 const doc=await fixture(),interleaved=structuredClone(doc);interleaved.nodes.external.z_index=15;
 assert.throws(()=>createMaskGroup(interleaved,{mask_node_id:'mask',content_node_ids:['photo-layer','content-group']},['p']),e=>e.code==='DESIGN_MASK_STACKING');
 const manual=structuredClone(doc);manual.nodes['photo-layer'].user_edited=true;
 const plan=createMaskGroup(manual,{mask_node_id:'mask',content_node_ids:['photo-layer']},['p']);
 await assert.rejects(apply(manual,plan.operations),e=>e.code==='MANUAL_CONTENT');
 assert.equal(manual.nodes['photo-layer'].parent_id,'parent');assert.equal(manual.nodes[plan.group_id],undefined);
 const authorized=await apply(manual,plan.operations,'agent',['photo-layer']);assert.equal(authorized.document.nodes['photo-layer'].parent_id,plan.group_id);
 const stale=structuredClone(doc);stale.nodes['photo-layer'].locked=true;
 const beforeLock=createMaskGroup(doc,{mask_node_id:'mask',content_node_ids:['photo-layer']},['p']);
 await assert.rejects(apply(stale,beforeLock.operations),e=>e.code==='LOCKED');
});

test('compositing validates channels, opacity and ordered normalized ramps, preserving effects on failure',async()=>{
 const doc=await fixture(),original=structuredClone(doc),base={node_ids:['photo-layer']};
 for(const bad of [
  {opacity:-.1},{opacity:1.01},{opacity:NaN},{blend_mode:'unsupported'},
  {blend_if:{channel:'x',source:[0,0,1,1],backdrop:[0,0,1,1]}},
  {blend_if:{channel:'r',source:[0,.8,.2,1],backdrop:[0,0,1,1]}},
  {blend_if:{channel:'r',source:[0,0,1],backdrop:[0,0,1,1]}},
  {blend_if:{channel:'r',source:[0,0,1,Infinity],backdrop:[0,0,1,1]}},
  {blend_if:{channel:'r',source:[0,0,1,1],backdrop:[-.1,0,1,1]}},
 ])assert.throws(()=>applyCompositing(doc,{...base,...bad},['p']));
 assert.throws(()=>applyCompositing(doc,{node_ids:['photo-layer','foreign'],opacity:.5},['p']),e=>e.code==='DESIGN_TOOL_SCOPE');
 assert.throws(()=>applyCompositing(doc,{node_ids:['photo-layer','photo-layer'],opacity:.5},['p']));
 assert.deepEqual(doc,original);
});
