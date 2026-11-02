const assert = require('node:assert/strict');
const { migrateDeckV2 } = require('../dist');
const source = { schema:'outdeck.deck/2',id:'old',title:'Original',size:{w:9144000,h:5143500},theme:{font_body:'Manrope'},slides:[{id:'slide',elements:[{id:'card',type:'shape',shape:'round_rect',frame:{x:0,y:0,w:1905000,h:952500},fill_color:'ff0000'},{id:'chart',type:'chart',frame:{x:0,y:0,w:1905000,h:952500},data:{values:[1,2]}}]}] };
const copy=JSON.stringify(source); const result=migrateDeckV2(source,{id:'new'});
assert.equal(result.document.schema,'outdeck.design/1'); assert.equal(result.document.id,'new'); assert.equal(JSON.stringify(source),copy);
assert.equal(Object.values(result.document.nodes).find(n=>n.id==='chart').kind,'legacy');
assert(result.warnings.length); assert.deepEqual(result.document.metadata.migration.source_document,source);
assert.equal(Object.values(result.document.nodes).find(n=>n.id==='card').frame.w,200);
console.log('Migration preserves source, logical geometry and unsupported content.');
