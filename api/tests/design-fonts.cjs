const {test}=require('node:test'),assert=require('node:assert/strict');
const catalog=require('../dist/services/design-font-catalog.json');
const fonts=require('../dist/services/design-fonts.js');
const {designExtensionFunctions,executeDesignExtension}=require('../dist/services/design-tool-extensions.js');
test('50 font families have verified real weights, licenses and loadable static TrueType resources',async()=>{
 assert.equal(catalog.families.length,50);assert.equal(new Set(catalog.families.map(f=>f.id)).size,50);
 assert.ok(new Set(catalog.families.map(f=>f.category)).size>=6);
 for(const family of catalog.families){assert.ok(family.license_text.length>100);for(const variant of family.variants){const bytes=await fonts.loadGoogleFontBytes(variant.id);const count=bytes.readUInt16BE(4);let weight;for(let i=0;i<count;i++){const p=12+i*16,tag=bytes.toString('ascii',p,p+4);assert.notEqual(tag,'fvar','Use actual static variants');if(tag==='OS/2')weight=bytes.readUInt16BE(bytes.readUInt32BE(p+8)+4);}assert.equal(weight,variant.weight);}}
 const bold=fonts.searchDesignFonts('Inter')[0].variants.find(v=>v.weight===700);assert.ok(bold);const registered=await fonts.registerDesignFont(bold.id);assert.equal(registered.operations[1].font.weight,700);
 assert.equal(fonts.searchDesignFonts('', '', 50).length, 50);assert.equal(fonts.searchDesignFonts('', '', 999).length, 50);assert.equal(fonts.searchDesignFonts().length, 20);
});
test('font extensions expose validated native function contracts and cannot import arbitrary URLs',async()=>{
 assert.ok(designExtensionFunctions.some(t=>t.function.name==='search_fonts'));
 await assert.rejects(executeDesignExtension({name:'register_font',variant_id:'https://invalid.example/font.ttf'},{apply:()=>{throw Error('Must not mutate');}}),e=>e.code==='DESIGN_FONT_CATALOG');
 await assert.rejects(executeDesignExtension({name:'register_font',variant_id:'gf-inter-400-normal'},{} ,true),e=>e.code==='DESIGN_DISCUSSION_ONLY');
});
