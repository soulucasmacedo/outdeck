const {test}=require('node:test'),assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
const {designCore}=require('../dist/services/design-core.js');
const {layoutNodes,resizeDesignArtboard}=require('../dist/services/design-layout.js');
const {measureDesignText}=require('../dist/services/design-text-metrics.js');
const {registerDesignFont}=require('../dist/services/design-fonts.js');
test('layout distributes siblings and refuses to mix coordinate systems',()=>{
 const doc={nodes:{a:{id:'a',artboard_id:'p',frame:{x:0,y:0,w:20,h:20}},b:{id:'b',artboard_id:'p',frame:{x:80,y:0,w:20,h:20}},c:{id:'c',artboard_id:'p',parent_id:'group',frame:{x:0,y:0,w:20,h:20}}}};
 const ops=layoutNodes(doc,['a','b'],'grid',{x:10,y:20,w:200,h:100},10,2);assert.equal(ops[0].patch.frame.w,95);assert.equal(ops[1].patch.frame.x,115);
 assert.throws(()=>layoutNodes(doc,['a','c'],'left'),e=>e.code==='DESIGN_LAYOUT_PARENT');
});
test('real font measurement detects overflow and contains scaling preserves the native document',async()=>{
 let doc=(await designCore({action:'create',id:randomUUID(),title:'Metrics'})).document;const font=await registerDesignFont('gf-inter-700-normal');
 doc=(await designCore({action:'apply',document:doc,base_version:0,transaction_id:randomUUID(),actor:'user',operations:[...font.operations,{op:'artboard.add',artboard:{id:'p',name:'Test',frame:{x:0,y:0,w:500,h:500}}},{op:'node.add',node:{id:'t',artboard_id:'p',kind:'text',frame:{x:10,y:10,w:100,h:30},text:{runs:[{text:'Uma mensagem que precisa de espaço',font_id:font.font_id,font_size:40}],wrap:true}}}]})).document;
 const metric=await measureDesignText(doc,doc.nodes.t);assert.ok(metric.line_count>1);assert.equal(metric.overflow_y,true);
 const ops=resizeDesignArtboard(doc,'p',1000,500,'contain');const result=await designCore({action:'apply',document:doc,base_version:doc.version,transaction_id:randomUUID(),actor:'user',operations:ops});assert.equal(result.document.nodes.t.frame.x,260);assert.equal(result.document.nodes.t.text.runs[0].font_size,40);
});
