const sourceLookup=$;
const projectBrief=$('Resolver direção visual').first(0,0).json;
const projectPlan=$items('Planejador de Narrativa')[0].json;
const decisions=projectBrief.design_direction.style_mixing.modules;
const selectedModules=new Map(decisions.map(module=>[module.slide_index,module.family]));
const sharedPhotoBudget=new Set();
const parts=[];
for(const moduleFamily of new Set(decisions.map(module=>module.family))) {
  const typography=projectBrief.design_direction.typography;
  const reference=applyPalette(projectBrief.available_families[moduleFamily],projectBrief.brand_palette);
  Object.assign(reference,{display:typography.display,header:typography.heading,body:typography.body,accentFont:typography.caption});
  const moduleBrief={...projectBrief,design_family:moduleFamily,reference_family:reference};
  const $=name=>name==='Resolver direção visual'?{first:()=>({json:moduleBrief})}:sourceLookup(name);
  const partial=['brutal_editorial','creator_portfolio','rounded_brand'].includes(moduleFamily)
    ? (()=>{ __NEW_ENGINE__ })()
    : (()=>{ __LEGACY_ENGINE__ })();
  parts.push(partial[0].json);
}
const slides=parts.flatMap(part=>part.slides).sort((a,b)=>a.slide_index-b.slide_index);
if(slides.length!==projectBrief.slide_count||new Set(slides.map(slide=>slide.slide_index)).size!==slides.length)throw new Error('Composição incompleta ao combinar módulos.');
const photos=slides.flatMap(slide=>slide.elements.filter(element=>element.type==='image').map(element=>({slide:slide.slide_index,source:element.pexels_photo_id?'pexels':'upload',id:element.pexels_photo_id??element.storage_key,alt:element.alt_text})));
const design_audit={
  engine:'outdeck-project-direction',family:projectBrief.design_family,direction:projectBrief.design_direction,palette:projectBrief.brand_palette,
  modules:decisions,layouts:parts.flatMap(part=>part.design_audit.layouts).sort((a,b)=>a.slide-b.slide),photos,
  rejected_photos:parts.flatMap(part=>part.design_audit.rejected_photos),warnings:parts.flatMap(part=>part.design_audit.warnings),text_fits:parts.flatMap(part=>part.design_audit.text_fits),
};
return [{json:{presentation_spec:{presentation:{title:projectPlan.presentation_title},slides},slides,design_audit}}];
