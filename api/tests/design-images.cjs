const {test}=require('node:test'),assert=require('node:assert/strict');
const {prepareDesignImage,referencePlacementAuthorized}=require('../dist/services/design-images.js');
test('a moodboard is not inserted unless the user explicitly requests the original image',()=>{
 for(const text of ['Use esta imagem como referência','Crie um design inspirado nesta imagem','Não coloque a imagem na arte'])assert.equal(referencePlacementAuthorized(text),false);
 for(const text of ['Coloque a foto como fundo','Insira a imagem anexada na arte','Quero a foto no slide todo'])assert.equal(referencePlacementAuthorized(text),true);
});
test('image registration rejects out-of-scope placement and unsearched stock IDs before imports',async()=>{
 let requests=0,changes=0;const context={allowedBoards:()=>['a'],document:()=>({assets:{}}),canImportPhoto:()=>false,media:async()=>{requests++;},apply:async()=>{changes++;}};
 await assert.rejects(prepareDesignImage({source:'pexels',id:'123',artboard_id:'b',frame:{x:0,y:0,w:100,h:100}},context),e=>e.code==='DESIGN_TOOL_SCOPE');
 await assert.rejects(prepareDesignImage({source:'pexels',id:'123'},context),e=>e.code==='DESIGN_IMAGE_SEARCH');assert.equal(requests,0);assert.equal(changes,0);
});
