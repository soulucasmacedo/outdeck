// Code-node package only: never exports HTTP nodes, credentials or workflow state.
const fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'../..'),ref=path.join(root,'ops/reference-v5');
const read=file=>fs.readFileSync(path.join(ref,file),'utf8').replace(/\r/g,'');
const shared=file=>fs.readFileSync(path.join(root,'shared',file),'utf8').replace(/^import .*;\r?\n/gm,'').replace(/^export /gm,'');
const palette=shared('palette.mjs'),typography=shared('font-metrics.mjs')+'\n'+shared('typography.mjs'),colors=shared('color-hierarchy.mjs'),mixing=shared('style-mixing.mjs'),subjects=shared('photo-subjects.mjs'),dependencies=palette+'\n'+typography+'\n'+colors+'\n'+mixing+'\n'+subjects;
const families=JSON.parse(read('families.json'));
const contract=`const brief=$('Normalizar Briefing').first(0,0).json;
const fields=['slide_count','presentation_title','prompt','source_material','language','design_family','style_selection','objective','audience','key_message','call_to_action','visual_direction','brand_palette','tone'];
const catalog=Object.fromEntries(Object.entries(brief.available_families).map(([id,f])=>[id,{name:f.name,grid:f.grid,condensed:f.condensed}]));
return [{json:{system_prompt:${JSON.stringify(read('copy-prompt.md'))},user_brief:{...Object.fromEntries(fields.map(k=>[k,brief[k]])),available_families:catalog,typography_catalog:typographyCatalog,style_compatibility:coherentStylePairs,palette_assessment:resolveColorHierarchy(brief.brand_palette,{},brief),attached_assets:brief.assets.map(a=>({asset_id:a.asset_id,label:a.label,alt_text:a.alt_text,source:a.source}))}}}];`;
function replaceOnce(code,from,to) {
  if(code.split(from).length!==2)throw new Error('Compositor divergiu do contrato: '+from.slice(0,70));
  return code.replace(from,to);
}
function moduleEngine(file,isLegacy) {
  let code=read(file);
  code=replaceOnce(code,'const slides=outline.map((s,index)=>{','const slides=outline.map((s,index)=>{\n  if(selectedModules.get(index)!==moduleFamily)return null;');
  code=replaceOnce(code,isLegacy?'const usedPhotos = new Set();':'const used=new Set(),uploads=',isLegacy?'const usedPhotos = sharedPhotoBudget;':'const used=sharedPhotoBudget,uploads=');
  code=replaceOnce(code,isLegacy?'\n});\naudit.photos=':'\n});\nreturn [{json:','\n}).filter(Boolean);'+(isLegacy?'\naudit.photos=':'\nreturn [{json:'));
  return code;
}
const dispatch=fs.readFileSync(path.join(__dirname,'module-dispatch.js'),'utf8');
const compositor=dependencies+'\n'+dispatch.replace('__NEW_ENGINE__',()=>moduleEngine('composer.js',false)).replace('__LEGACY_ENGINE__',()=>moduleEngine('legacy-composer-adapted.js',true));
const copyValidation=read('copy-json.js')+'\n'+read('copy-validation.js');
const nodes={
  'Normalizar Briefing':palette+'\n'+read('normalizer.js').replace('__FAMILIES__',JSON.stringify(families)),
  'Preparar contrato de copy':dependencies+'\n'+contract,
  'Validar copy inicial':copyValidation+'\n'+read('parser.js'),
  'Preparar revisão de copy':copyValidation+'\n'+read('prepare-copy-repair.js'),
  'Validar copy revisada':copyValidation+'\n'+read('merge-copy-repair.js')+'\n'+read('parser.js').replace('const raw=$input.first().json??{};','const raw=validatedResponse;'),
  'Resolver direção visual':dependencies+'\n'+read('resolve-direction.js'),
  'Compor slides - Regras editoriais OutDeck':compositor,
  'Refinar canvas - Contraste e integridade':palette+'\n'+colors+'\n'+read('canvas-refiner.js'),
  'Conferir canvas final':palette+'\n'+colors+'\n'+read('canvas-refiner.js'),
  'Validar presentation_spec':read('presentation-validator.js'),
};
for(const [name,code]of Object.entries(nodes))new Function('$input','$items','$',code);
module.exports={code_nodes:nodes};
if(require.main===module){
 const output=process.argv[2];
 if(output)fs.writeFileSync(output,JSON.stringify({workflow_id:'outdeckrefv5a1005',code_nodes:nodes},null,2));
 console.log(JSON.stringify({code_nodes:Object.keys(nodes),syntax:'valid',http_credentials_and_recovery:'not_in_package'}));
}
