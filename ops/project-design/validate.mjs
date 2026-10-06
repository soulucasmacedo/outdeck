import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {typographyCatalog,resolveTypography,typographyTextWidth} from '../../shared/typography.mjs';
import {resolveColorHierarchy,applyColorHierarchy} from '../../shared/color-hierarchy.mjs';
import {resolveStyleMixing,coherentStylePairs} from '../../shared/style-mixing.mjs';
import {photoSubjectTokens} from '../../shared/photo-subjects.mjs';
import {paletteContrast} from '../../shared/palette.mjs';
const require=createRequire(import.meta.url),{make}=require('./fixtures.cjs'),families=require('../reference-v5/families.json');
const out=path.join(path.dirname(fileURLToPath(import.meta.url)),'artifacts');fs.mkdirSync(out,{recursive:true});
const palettes={marsala:{background:'F4EDE2',ink:'382824',primary:'7A3444',secondary:'A96D58'},ocean:{background:'FFFFFF',ink:'141D2B',primary:'246A73',secondary:'CF7655'},dark:{background:'131927',ink:'F2EDE3',primary:'B798ED',secondary:'6CD5C0'},neon:{background:'111111',ink:'F7F7ED',primary:'CBF500',secondary:'42DFBF'},pastel:{background:'F0EFEA',ink:'E3E2DA',primary:'D8D9D2',secondary:'EAE9E2'},identical:{background:'777777',ink:'777777',primary:'777777',secondary:'777777'}};
let decks=0,slides=0,texts=0,hybridDecks=0;const failures=[];
for(const [family,reference]of Object.entries(families))for(const [paletteId,palette]of Object.entries(palettes))for(const variant of [0,1,2,3]){
 const typography=variant===0?undefined:variant===1?{display:reference.condensed?'anton':'dm-serif-display',heading:'montserrat',body:'poppins',reason:'Expressão editorial e leitura clara.'}:{display:reference.condensed?'barlow-condensed':'montserrat',heading:'poppins',body:'manrope',reason:'Títulos estruturados e corpo limpo.'};
 const complement=(coherentStylePairs[family]??[]).find(f=>Boolean(families[f].condensed)===Boolean(reference.condensed));
 try{
  const {result,brief,contract}=make(family,palette,{typography,additionalRoles:variant===3,withMedia:variant===3,strategy:variant===1?'expressive':'balanced',complement:variant===2&&complement?{family:complement,roles:['process','mosaic'],reason:'O processo e a galeria aproveitam uma grade complementar coerente.'}:null});
  assert.equal(contract.user_brief.typography_catalog.length,6);assert.deepEqual(brief.brand_palette,palette);
  assert.ok(brief.design_direction.typography.font_ids.length>=2&&brief.design_direction.typography.font_ids.length<=3);
  assert.equal(result.slides.length,8);assert.equal(result.design_audit.canvas.text_overlap,'passed');
  const chosen=result.design_audit.modules.filter(m=>m.family!==family);if(chosen.length)hybridDecks++;
  assert.ok(chosen.length<=2);assert.equal(result.design_audit.modules[0].family,family);assert.equal(result.design_audit.modules[7].family,family);
  for(const s of result.slides){assert.equal(s.render_metadata.reference_family,result.design_audit.modules[s.slide_index].family);for(const e of s.elements){if(e.type==='text'){texts++;assert.ok(brief.design_direction.typography.font_ids.map(id=>typographyCatalog.find(f=>f.id===id).family).includes(e.font_face),e.font_face);assert.ok(!e.text.includes('Metadado interno'));}}slides++;}
  if(paletteId==='identical'||paletteId==='pastel')assert.equal(brief.design_direction.color_hierarchy.strategy,'restrained');
  decks++;
 }catch(e){failures.push({family,palette:paletteId,variant,error:e.message});}
}
for(const request of [null,[],{},'invalid',{display:'Unknown',body:'Anton'},{display:'Poppins',body:'Poppins'}]){const t=resolveTypography(request,families.brutal_editorial,{tone:'Ousado'});assert.ok(t.font_ids.length>=2&&t.font_ids.length<=3);assert.ok(['Anton','Barlow Condensed'].includes(t.display));assert.notEqual(t.display,t.body);}
const outline=['cover','process','mosaic','closing'].map(role=>({role}));
assert.equal(resolveStyleMixing('rounded_brand',{family:'brutal_editorial',roles:['process'],reason:'Razão editorial longa o suficiente'},outline,families).complementary,null);
for(const font of typographyCatalog){assert.ok(typographyTextWidth('WWW',font.family,20)>typographyTextWidth('iii',font.family,20));assert.ok(typographyTextWidth('ação',font.family,20)>0);}
for(const [query,alt]of [
 ['artisan workshop table','Uma oficina rústica interna com mesas de madeira.'],
 ['artisan workshop table','Materiais de artesanato sobre uma mesa de madeira.'],
 ['artisan coffee beans closeup','Grãos de café torrado em uma tigela.'],
 ['ceramic product packaging','Cerâmica artesanal em uma embalagem.'],
]){const subject=new Set(photoSubjectTokens(query));assert.ok(photoSubjectTokens(alt).some(token=>subject.has(token)),query);}
assert.ok(!photoSubjectTokens('Uma pessoa em um escritório').some(token=>new Set(photoSubjectTokens('coffee beans')).has(token)));
const groupSlide={background_color:palettes.marsala.background,render_metadata:{source_role:'process'},elements:[0,1].map(i=>({id:'row-'+i,type:'shape',frame:{x:.1,y:.2+i*.2,width:.5,height:.2},fill_color:palettes.marsala.primary}))};
applyColorHierarchy(groupSlide,palettes.marsala,resolveColorHierarchy(palettes.marsala,{strategy:'restrained'}));assert.equal(groupSlide.elements[0].fill_color,groupSlide.elements[1].fill_color);assert.equal(groupSlide.elements[0].fill_color,palettes.marsala.background);
const report={status:failures.length?'failed':'passed',decks,slides,texts,hybridDecks,failures};fs.writeFileSync(path.join(out,'matrix-results.json'),JSON.stringify(report,null,2));
console.log(JSON.stringify(report));if(failures.length)process.exit(1);
const proofs=[
 ['serif-marsala','portfolio_coral','marsala',{typography:{display:'dm-serif-display',heading:'montserrat',body:'poppins',reason:'Cuidado editorial e clareza no texto.'},complement:{family:'brand_mono',roles:['process'],reason:'Processo em linhas para leitura sequencial.'}}],
 ['condensed-dark','brutal_editorial','dark',{typography:{display:'barlow-condensed',heading:'montserrat',body:'manrope',reason:'Impacto com leitura limpa.'},strategy:'expressive',complement:{family:'resume_olive',roles:['process','mosaic'],reason:'Sequência e galeria em grade editorial compatível.'}}],
 ['sans-ocean','brand_mono','ocean',{typography:{display:'montserrat',heading:'poppins',body:'manrope',reason:'Autoridade editorial com texto leve.'},complement:{family:'pitch_orange',roles:['process','comparison'],reason:'Painéis de processo e comparação na mesma estrutura.'}}],
 ['anton-neon','creator_portfolio','neon',{typography:{display:'anton',heading:'poppins',body:'montserrat',reason:'Ritmo de campanha com corpo institucional.'},strategy:'expressive'}],
 ['rounded-marsala','rounded_brand','marsala',{typography:{display:'anton',heading:'montserrat',body:'poppins',reason:'Títulos marcantes e texto acolhedor.'},complement:{family:'creator_portfolio',roles:['process'],reason:'Processo em linhas para leitura sequencial.'}}],
];
if(!fs.existsSync(path.join(out,'proof-index.json'))||process.argv.includes('--refresh-proofs')){
 const index=[];for(const [name,family,paletteId,options]of proofs){const proof=make(family,palettes[paletteId],{...options,withMedia:true});fs.writeFileSync(path.join(out,name+'.json'),JSON.stringify(proof.payload));fs.writeFileSync(path.join(out,name+'-audit.json'),JSON.stringify(proof.result.design_audit,null,2));index.push({name,job_id:proof.payload.job_id,typography:proof.brief.design_direction.typography,photos:proof.result.design_audit.photos.length});}
 fs.writeFileSync(path.join(out,'proof-index.json'),JSON.stringify(index,null,2));console.log(JSON.stringify({proofs:index}));
}
