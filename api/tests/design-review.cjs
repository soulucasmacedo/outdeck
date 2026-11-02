const {test}=require('node:test'),assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
const {designCore}=require('../dist/services/design-core.js');
const {reviewDesign,designNodeBounds}=require('../dist/services/design-review.js');
test('structural review measures text, identifies clipping and keeps pixel inspection explicit',async()=>{
 let doc=(await designCore({action:'create',id:randomUUID()})).document;doc=(await designCore({action:'apply',document:doc,base_version:0,transaction_id:randomUUID(),actor:'user',operations:[{op:'artboard.add',artboard:{id:'p',name:'Test',frame:{x:0,y:0,w:300,h:200},background:{type:'solid',color:[1,1,1,1]}}},{op:'node.add',node:{id:'t',kind:'text',artboard_id:'p',frame:{x:250,y:180,w:200,h:20},text:{runs:[{text:'Uma mensagem longa que será cortada',font_id:'font:manrope',font_size:42,fill:{type:'solid',color:[.9,.9,.9,1]}}]}}}]})).document;
 const r=await reviewDesign(doc);assert.equal(r.pixel_review,false);assert.ok(r.issues.some(i=>i.code==='TEXT_OVERFLOW'));assert.ok(r.issues.some(i=>i.code==='OUTSIDE_ARTBOARD'));assert.ok(r.issues.some(i=>i.code==='LOW_FLAT_CONTRAST'));
 assert.deepEqual(designNodeBounds(doc,doc.nodes.t),{x:250,y:180,w:200,h:20});
});
