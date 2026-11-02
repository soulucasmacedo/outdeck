const {test}=require('node:test'),assert=require('node:assert/strict');
const {designPalettes,searchDesignPalettes,contrastRatio,applyDesignPalette}=require('../dist/services/design-palettes.js');
test('300 distinct combinations have legible semantic colors and meaningful searchable categories',()=>{
 assert.equal(designPalettes.length,300);assert.equal(new Set(designPalettes.map(p=>JSON.stringify(p.colors))).size,300);
 for(const p of designPalettes){assert.ok(contrastRatio(p.colors.paper,p.colors.ink)>=7);assert.ok(contrastRatio(p.colors.paper,p.colors.muted)>=4.5);assert.ok(contrastRatio(p.colors.card,p.colors.ink)>=4.5);assert.ok(contrastRatio(p.colors.alternate,p.colors.ink)>=4.5);}
 assert.ok(searchDesignPalettes('lavanda noturna').length);assert.ok(searchDesignPalettes('neon').length);
});
test('selection palette changes do not replace the whole artboard or recolor unrelated custom colors',()=>{
 const p=designPalettes[0],doc={artboards:[{id:'a',frame:{x:0,y:0,w:100,h:100},metadata:{art_direction:{palette:p.colors}}}],nodes:{n:{id:'n',artboard_id:'a',kind:'rect',style:{fills:[{type:'solid',color:[1,0,0,1]}]}}}};
 assert.deepEqual(applyDesignPalette(doc,'palette-002',['a'],['n']),[]);assert.equal(applyDesignPalette(doc,'palette-002',['a'])[0].op,'artboard.replace');
});
