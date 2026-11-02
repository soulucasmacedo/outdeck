const {test}=require('node:test'),assert=require('node:assert/strict');
const {requestedDesignFormats,assertSceneFormats}=require('../dist/services/design-formats.js');
test('custom dimensions preserve decimals, physical units and several independent artboards',()=>{
 const [a]=requestedDesignFormats('Crie um cartaz de 21 x 29,7 cm');assert.ok(Math.abs(a.width-793.700787)<.001);assert.ok(Math.abs(a.height-1122.519685)<.001);
 assert.deepEqual(requestedDesignFormats('uma arte 1200x800 px e outra 900×1600 px').map(({width,height})=>[width,height]),[[1200,800],[900,1600]]);
 assert.ok(Math.abs(requestedDesignFormats('A4 paisagem')[0].height-a.width)<1e-8);
 assert.equal(requestedDesignFormats('formato livre, sem dimensão definida').length,0);
 assert.throws(()=>requestedDesignFormats('0 x 30 cm'),e=>e.code==='DESIGN_FORMAT_LIMIT');
 assert.throws(()=>assertSceneFormats([{width:100,height:100}],[a]),e=>e.code==='DESIGN_FORMAT_MISMATCH');
 assertSceneFormats([{width:a.width,height:a.height}],[a]);
});
