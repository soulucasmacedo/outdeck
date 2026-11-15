const {test}=require('node:test'),assert=require('node:assert/strict');
const {planDesignContent,assertDesignContentCoverage,nativeContentInSceneOrder}=require('../dist/services/design-content-plan.js');
test('compiled coverage follows source scene order, joins runs within words and still rejects native omissions',()=>{
 const source='Blefaroplastia\nEntenda a cirurgia das pálpebras.',plan=planDesignContent('Crie um card. <texto>'+source+'</texto>');
 const document={nodes:{'a:a-body':{kind:'text',text:{runs:[{text:'Entenda a cirurgia das pálpebras.'}]}},'a:z-title':{kind:'text',text:{runs:[{text:'Blefaro'},{text:'plastia'}]}}}},boards=[{nodes:[{id:'z-title',kind:'text'},{id:'a-body',kind:'text'}]}];
 assert.throws(()=>assertDesignContentCoverage(plan,Object.values(document.nodes).flatMap(n=>n.text.runs.map(r=>r.text))),error=>error.code==='DESIGN_CONTENT_MISSING');
 assert.equal(assertDesignContentCoverage(plan,nativeContentInSceneOrder(document,boards,['a'])).complete,true);
 document.nodes['a:a-body'].text.runs[0].text='Entenda a cirurgia.';
 assert.throws(()=>assertDesignContentCoverage(plan,nativeContentInSceneOrder(document,boards,['a'])),error=>error.code==='DESIGN_CONTENT_MISSING');
});
