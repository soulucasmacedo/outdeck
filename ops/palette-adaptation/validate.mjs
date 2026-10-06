import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {paletteHex,paletteContrast,paletteText,applyPalette} from '../../shared/palette.mjs';
const require=createRequire(import.meta.url),{make}=require('../reference-v5/create-previews.cjs'),families=require('../reference-v5/families.json');
const here=path.dirname(fileURLToPath(import.meta.url)),out=path.join(here,'artifacts');fs.mkdirSync(out,{recursive:true});
const palettes={
  marsala:{background:'F4EDE2',ink:'382824',primary:'7A3444',secondary:'A96D58'},
  ocean:{background:'FFFFFF',ink:'141D2B',primary:'246A73',secondary:'CF7655'},
  dark:{background:'131927',ink:'F2EDE3',primary:'B798ED',secondary:'6CD5C0'},
  neon:{background:'111111',ink:'F7F7ED',primary:'CBF500',secondary:'42DFBF'},
  pastel:{background:'F0EFEA',ink:'E3E2DA',primary:'D8D9D2',secondary:'EAE9E2'},
  identical:{background:'777777',ink:'777777',primary:'777777',secondary:'777777'},
};
assert.equal(paletteHex(' #a96d58 '),'A96D58');
assert.throws(()=>paletteHex('red'));
assert.equal(paletteContrast('000000','FFFFFF'),21);
assert.equal(paletteText('F4EDE2',palettes.marsala,'000000'),'382824');
assert.equal(paletteText('FFFFFF',{background:'FFFFFF',ink:'EEEEEE',primary:'111122',secondary:'EEEEEE'}),'111122');
assert.equal(fs.readFileSync(path.join(here,'../reference-v5/palette.js'),'utf8'),fs.readFileSync(path.join(here,'../../shared/palette.mjs'),'utf8').replace(/^export /gm,''));
const baseline=JSON.parse(fs.readFileSync(process.argv[2],'utf8')),workflow=require('../reference-v5/private/workflow-v5.json')[0],before=structuredClone(workflow);
let paletteContracts=0;
const runCode=(name,input,brief)=>new Function('$input','$items','$',workflow.nodes.find(n=>n.name===name).parameters.jsCode)({first:()=>({json:input})},()=>[],()=>({first:()=>({json:brief})}))[0].json;
for(const palette of Object.values(palettes)){
 const theme={design_family:'auto',style_selection:'agent',brand_palette:Object.fromEntries(Object.entries(palette).map(([key,value])=>[key,'#'+value.toLowerCase()])),primary_color:'FF0000',background_color:'0000FF'};
 const brief=runCode('Normalizar Briefing',{body:{jobId:crypto.randomUUID(),payload:{prompt:'Prova da identidade visual do usuário.',slideCount:8,themeConfig:theme}}});
 assert.deepEqual(brief.brand_palette,palette);
 for(const family of Object.keys(families)){
  const resolved=runCode('Resolver direção visual',{design_direction:{family,reason:'Prova de contrato'},brand_palette:{background:'FF0000'},theme_config:{background_color:'FF0000'}},brief);
  assert.deepEqual(resolved.brand_palette,palette);assert.deepEqual(resolved.theme_config.brand_palette,palette);
  assert.equal(resolved.reference_family.paper,palette.background);assert.equal(resolved.reference_family.accent,palette.primary);assert.equal(resolved.reference_family.support,palette.secondary);
  assert.equal(resolved.design_direction.selected_by,'agent');paletteContracts++;
 }
}
for(const node of baseline)before.nodes.find(n=>n.name===node.name).parameters.jsCode=node.code;
const contains=(a,b)=>a.x<=b.x+.001&&a.y<=b.y+.001&&a.x+a.width>=b.x+b.width-.001&&a.y+a.height>=b.y+b.height-.001;
const blend=(a,b,alpha)=>[0,2,4].map(i=>Math.round(parseInt(a.slice(i,i+2),16)*alpha+parseInt(b.slice(i,i+2),16)*(1-alpha)).toString(16).padStart(2,'0')).join('').toUpperCase();
let canvases=0,texts=0,neutralTexts=0,neutralSurfaces=0,shadows=0;const reports=[];
for(const family of Object.keys(families))for(const [name,palette]of Object.entries(palettes)){
 const result=make(family,palette,false,{withMedia:false}),brand=new Set(Object.values(palette)),resolved=applyPalette(families[family],palette);
 assert.deepEqual(result.design_audit.palette,palette);
 for(const slide of result.slides){
  assert.equal(slide.background_color===resolved.dark||brand.has(slide.background_color),true);
  if(!brand.has(slide.background_color))neutralSurfaces++;
  for(const element of slide.elements){
   if(element.fill_color)assert.ok(brand.has(element.fill_color)||element.fill_color===resolved.dark,`${family}/${name}: foreign fill ${element.id}`);
   if(element.stroke_color&&element.stroke_width>0)assert.ok(brand.has(element.stroke_color)||element.stroke_color===resolved.dark||element.stroke_color===paletteText(element.fill_color??slide.background_color,palette),`${family}/${name}: foreign stroke ${element.id}`);
   if(element.style?.shadow){assert.equal(element.style.shadow.color,palette.ink);shadows++;}
   if(element.type!=='text')continue;
   texts++;
   let background=slide.background_color;
   const layers=slide.elements.filter(e=>e.type==='shape'&&e.fill_color&&(e.style?.z_index??0)<(element.style?.z_index??0)&&contains(e.frame,element.frame)).sort((a,b)=>(a.style?.z_index??0)-(b.style?.z_index??0));
   for(const layer of layers)background=blend(layer.fill_color,background,(1-(layer.fill_transparency??0)/100)*(layer.style?.opacity??1));
   if(element.fill_color)background=blend(element.fill_color,background,1-(element.fill_transparency??0)/100);
   assert.ok(paletteContrast(element.color,background)>=4.5,`${family}/${name}: text contrast ${element.id}`);
   if(!brand.has(element.color)){neutralTexts++;assert.ok(['000000','FFFFFF'].includes(element.color));assert.ok([...brand].every(c=>paletteContrast(c,background)<4.5),'Neutral used although a brand color was legible');}
  }
  canvases++;
 }
 // Compare all geometry and copy with the code currently published on the VPS.
 const old=make(family,palette,false,{withMedia:false,workflow:before});
 const geometry=slides=>slides.map(slide=>slide.elements.map(({id,type,frame,text,font_face,font_size})=>({id,type,frame,text,font_face,font_size})));
 assert.deepEqual(geometry(result.slides),geometry(old.slides));
 reports.push({family,palette:name,slides:result.slides.length,audit:result.design_audit.canvas});
 if(['brutal_editorial','creator_portfolio','rounded_brand'].includes(family)&&['marsala','ocean','dark'].includes(name)){
  const theme={brand_palette:palette,background_color:palette.background,primary_color:palette.primary,secondary_color:palette.secondary,accent_color:palette.primary,font_display:families[family].display,font_header:families[family].body,font_body:families[family].body,aspect_ratio:'16:9'};
  const filename=family+'-'+name;
  const fixturePath=path.join(out,filename+'.json');
  if(!fs.existsSync(fixturePath)||process.argv.includes('--refresh-fixtures'))fs.writeFileSync(fixturePath,JSON.stringify({job_id:crypto.randomUUID(),presentation_title:'OutDeck — adaptação de paleta',theme_config:theme,slides:result.slides}));
 }
}
// Exercise image shadows too, without fetching or rendering stock files.
for(const family of Object.keys(families))for(const slide of make(family,palettes.ocean,false).slides)for(const e of slide.elements)if(e.style?.shadow){assert.equal(e.style.shadow.color,palettes.ocean.ink);shadows++;}
const report={status:'passed',families:10,palettes:Object.keys(palettes).length,paletteContracts,canvases,texts,neutralTexts,neutralSurfaces,shadows,geometry_and_copy:'unchanged',shared_preview_rule:'identical',reports};
fs.writeFileSync(path.join(out,'results.json'),JSON.stringify(report,null,2));
console.log(JSON.stringify({...report,reports:undefined}));
