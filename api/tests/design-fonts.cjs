const {test}=require('node:test'),assert=require('node:assert/strict');
const catalog=require('../dist/services/design-font-catalog.json');
const fonts=require('../dist/services/design-fonts.js');
const {designExtensionFunctions,executeDesignExtension}=require('../dist/services/design-tool-extensions.js');
test('expanded font library contains the complete five-category curation and immutable original variants',async()=>{
 const curation=require('../src/services/design-font-curation.json'),legacy=require('./fixtures/font-legacy-lock.json');
 assert.equal(catalog.families.length,117);assert.equal(new Set(catalog.families.map(f=>f.id)).size,117);
 assert.equal(new Set(catalog.families.map(f=>f.category)).size,5);
 for(const [category,group]of Object.entries(curation.groups)){assert.equal(group.families.length,20);for(const name of group.families){const font=catalog.families.find(f=>f.family===name);assert.ok(font,name);assert.equal(font.category,category);assert.equal(font.curated,true);}}
 const variants=catalog.families.flatMap(f=>f.variants);for(const original of legacy.variants){const current=variants.find(v=>v.id===original.id);assert.equal(current?.sha256,original.sha256);assert.equal(current?.bytes,original.bytes);}
 for(const family of catalog.families){assert.ok(family.license_text.length>100);for(const variant of family.variants){const bytes=await fonts.loadGoogleFontBytes(variant.id);const count=bytes.readUInt16BE(4);let weight;for(let i=0;i<count;i++){const p=12+i*16,tag=bytes.toString('ascii',p,p+4);assert.notEqual(tag,'fvar','Use actual static variants');if(tag==='OS/2')weight=bytes.readUInt16BE(bytes.readUInt32BE(p+8)+4);}assert.equal(weight,variant.weight);}}
 const bold=fonts.searchDesignFonts('Inter')[0].variants.find(v=>v.weight===700);assert.ok(bold);const registered=await fonts.registerDesignFont(bold.id);assert.equal(registered.operations[1].font.weight,700);
 assert.equal(fonts.searchDesignFonts('', '', 50).length, 50);assert.equal(fonts.searchDesignFonts('', '', 999).length, 117);assert.equal(fonts.searchDesignFonts().length, 20);
});
test('all requested families support Portuguese copy and font-name matching never confuses parent names',async()=>{
 const {missingFontGlyphs}=require('../dist/services/design-font-glyphs.js');
 for(const family of catalog.families.filter(f=>f.curated)){const regular=family.variants.find(v=>v.weight===400&&v.style==='normal');assert.ok(regular,family.family);assert.deepEqual(missingFontGlyphs(await fonts.loadGoogleFontBytes(regular.id),'Ação, coração e expressão'),[],family.family);}
 assert.deepEqual(fonts.requestedFontFamilies('Corpo em Roboto Mono; título em Roboto Slab.').map(f=>f.family),['Roboto Mono','Roboto Slab']);
 assert.deepEqual(fonts.requestedFontFamilies('interpretação do relato e instrumentos musicais'),[]);
 const {explicitDesignConstraints}=require('../dist/services/design-creation-brief.js');
 const constraints=explicitDesignConstraints('Tipografia: Títulos em Roboto Slab. Corpo em Roboto Mono.');assert.deepEqual(constraints.typography.display.available,['Roboto Slab']);assert.deepEqual(constraints.typography.text.available,['Roboto Mono']);
 assert.equal(fonts.searchDesignFonts('','condensed',999).length,5);
 assert.equal(fonts.searchDesignFonts('monoespaçadas','',999).length,20);
});
test('HTTP catalog and agent font discovery expose the entire library beyond the old 50-family cap',async()=>{
 const Fastify=require('fastify'),{designLibraryRoutes}=require('../dist/routes/design-library.js');
 const old=process.env.DESIGN_STUDIO_ENABLED;process.env.DESIGN_STUDIO_ENABLED='1';const app=Fastify();app.decorateRequest('principal',null);app.addHook('onRequest',async req=>{req.principal={id:'font-test',kind:'user',role:'member'};});
 try{await app.register(designLibraryRoutes);const all=(await app.inject('/design/fonts?limit=all')).json();assert.equal(all.families.length,117);assert.equal(all.total_families,117);assert.equal(all.curated_families,100);assert.equal(all.categories.length,5);assert.ok(all.families.some(f=>f.family==='Yellowtail'));
 const category=(await app.inject('/design/fonts?category=handwriting&limit=all')).json();assert.equal(category.families.length,20);
 const agent=await executeDesignExtension({name:'search_fonts',category:'serif',limit:117},{},true);assert.equal(agent.families.length,23);assert.equal(agent.total_families,117);
 }finally{await app.close();if(old===undefined)delete process.env.DESIGN_STUDIO_ENABLED;else process.env.DESIGN_STUDIO_ENABLED=old;}
});
test('new font families reach native rendering as actual glyphs rather than falling back to the default font',async()=>{
 const {designCore}=require('../dist/services/design-core.js'),{captureDesignArtboard}=require('../dist/services/design-capture.js'),{comparisonCapture}=require('../dist/services/design-edit-vision.js'),{randomUUID}=require('node:crypto');
 let document=(await designCore({action:'create',id:randomUUID()})).document;
 const variants=['gf-jost-500-normal','gf-instrumentserif-400-italic','gf-alfaslabone-400-normal','gf-pacifico-400-normal','gf-robotomono-500-normal'];
 const operations=[];for(const id of variants)operations.push(...(await fonts.registerDesignFont(id)).operations);
 operations.push({op:'artboard.add',artboard:{id:'typography',name:'Cinco vozes',frame:{x:0,y:0,w:800,h:800},background:{type:'solid',color:[1,1,1,1]}}});
 variants.forEach((id,i)=>operations.push({op:'node.add',node:{id:'text-'+i,kind:'text',artboard_id:'typography',frame:{x:40,y:30+i*145,w:720,h:110},text:{runs:[{text:'Ação e expressão',font_id:'font:'+id,font_size:42}],wrap:true,line_height:1.2,overflow:'clip'}}}));
 document=(await designCore({action:'apply',document,base_version:document.version,transaction_id:randomUUID(),actor:'user',operations})).document;
 const actual=await captureDesignArtboard(document,'typography'),defaultFont=structuredClone(document);
 for(const node of Object.values(defaultFont.nodes))if(node.kind==='text')for(const run of node.text.runs)run.font_id='font:manrope';
 const baseline=await captureDesignArtboard(defaultFont,'typography');assert.ok((await comparisonCapture(baseline,actual)).changed_pixels>1000);
});
test('font extensions expose validated native function contracts and cannot import arbitrary URLs',async()=>{
 assert.ok(designExtensionFunctions.some(t=>t.function.name==='search_fonts'));
 await assert.rejects(executeDesignExtension({name:'register_font',variant_id:'https://invalid.example/font.ttf'},{apply:()=>{throw Error('Must not mutate');}}),e=>e.code==='DESIGN_FONT_CATALOG');
 await assert.rejects(executeDesignExtension({name:'register_font',variant_id:'gf-inter-400-normal'},{} ,true),e=>e.code==='DESIGN_DISCUSSION_ONLY');
});
