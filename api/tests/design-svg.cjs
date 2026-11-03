const {test}=require('node:test'),assert=require('node:assert/strict');
const {sanitizeDesignSvg,svgNativePaths,catalogSvg}=require('../dist/services/design-svg.js');
const {searchSvgCatalog}=require('../dist/services/svg-catalog.js');
test('SVG imports reject executable content, entity expansion and external resources after XML decoding',()=>{
 for(const svg of ['<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>','<!DOCTYPE svg [<!ENTITY x SYSTEM "file:///secret">]><svg/>','<svg onload="alert(1)"/>','<svg><use href="&#104;ttps://invalid.example/x"/></svg>','<svg><rect fill="url(https://invalid.example/x)"/></svg>','<svg><foreignObject/></svg>'])assert.throws(()=>sanitizeDesignSvg(svg),e=>e.code==='DESIGN_SVG_UNSAFE');
 assert.ok(sanitizeDesignSvg('<svg viewBox="0 0 100 100"><path d="M0 0L100 100" stroke="#123456"/></svg>').svg.includes('xmlns='));
});
test('rich catalog icons are resolved from managed files and become editable native Bezier paths',async()=>{
 const catalog=searchSvgCatalog({query:'criatividade'});assert.ok(catalog.total_catalog_icons>1000);assert.equal(catalog.libraries.length,2);
 const icon=catalog.results.find(item=>item.library==='phosphor'),source=await catalogSvg(icon.id,'bold');const ops=svgNativePaths(source.svg,'board',{x:10,y:20,w:128,h:128},'icon-test');assert.ok(ops?.length>1);assert.equal(ops[0].node.kind,'group');assert.ok(ops.slice(1).every(op=>op.node.kind==='path'));
 const complex='<svg viewBox="0 0 100 100"><defs><linearGradient id="g"><stop stop-color="#FFFFFF"/></linearGradient></defs><rect width="100" height="100" fill="url(#g)"/></svg>';assert.equal(svgNativePaths(complex,'board',{x:0,y:0,w:100,h:100},'complex'),null);
});
test('raw SVG normalizes complete URL-encoded hex paints without decoding references or executable XML',()=>{
 const raw='<svg viewBox="0 0 100 100"><path d="M0 0L100 100" stroke="%23000000" fill="%23fff"/></svg>',svg=sanitizeDesignSvg(raw).svg;assert.ok(svg.includes('stroke="#000000"'));assert.ok(svg.includes('fill="#fff"'));
 assert.throws(()=>sanitizeDesignSvg('<svg><use href="%23local"/></svg>'),e=>e.code==='DESIGN_SVG_UNSAFE');
});
