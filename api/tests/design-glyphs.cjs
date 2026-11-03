const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const {missingFontGlyphs,designGlyphIssues}=require('../dist/services/design-font-glyphs.js'),{loadGoogleFontBytes,googleFontFamilies}=require('../dist/services/design-fonts.js');
test('real catalog cmap coverage accepts text and identifies missing emoji without silent fallback',async()=>{
 for(const family of googleFontFamilies)for(const variant of family.variants)assert.deepEqual(missingFontGlyphs(await loadGoogleFontBytes(variant.id),'OutDeck 123'),[],variant.id);
 const font=await loadGoogleFontBytes('gf-lora-400-normal');assert.deepEqual(missingFontGlyphs(font,'💬 Texto 💬'),['💬']);assert.deepEqual(missingFontGlyphs(font,'ação\nideia\t123'),[]);
 assert.throws(()=>missingFontGlyphs(Buffer.alloc(8),'test'),e=>e.code==='DESIGN_FONT_CMAP');
});
test('supplementary-plane cmap format 12 maps real glyph IDs rather than rejecting all emoji',()=>{
 const b=Buffer.alloc(68);b.writeUInt16BE(1,4);b.write('cmap',12);b.writeUInt32BE(28,20);b.writeUInt32BE(40,24);b.writeUInt16BE(1,30);b.writeUInt16BE(3,32);b.writeUInt16BE(10,34);b.writeUInt32BE(12,36);b.writeUInt16BE(12,40);b.writeUInt32BE(28,44);b.writeUInt32BE(1,52);b.writeUInt32BE(0x1f4ac,56);b.writeUInt32BE(0x1f4ac,60);b.writeUInt32BE(1,64);
 assert.deepEqual(missingFontGlyphs(b,'💬'),[]);assert.deepEqual(missingFontGlyphs(b,'A'),['A']);
});
