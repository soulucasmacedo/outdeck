const brief=$('Normalizar Briefing').first(0,0).json;
const plan=$input.first().json;
const families=brief.available_families;
const chosen=brief.style_selection==='explicit'?brief.design_family:plan.design_direction?.family;
if(!chosen||!families[chosen])throw new Error('O agente precisa escolher uma composição válida para o briefing.');
const family=applyPalette(families[chosen],brief.brand_palette);
const typography=resolveTypography(plan.design_direction?.typography,family,brief);
const colorHierarchy=resolveColorHierarchy(brief.brand_palette,plan.design_direction?.color_hierarchy,brief);
const styleMixing=resolveStyleMixing(chosen,plan.design_direction?.complement,plan.slides_outline,families);
family.display=typography.display;family.header=typography.heading;family.body=typography.body;family.accentFont=typography.caption;
const direction={family:chosen,reason:String(plan.design_direction?.reason??'Direção visual indicada pelo briefing.').slice(0,600),selected_by:brief.style_selection==='explicit'?'api':'agent',typography,color_hierarchy:colorHierarchy,style_mixing:styleMixing};
return [{json:{...brief,design_family:chosen,reference_family:family,design_direction:direction,
  theme_config:{...brief.theme_config,design_family:chosen,resolved_design_family:chosen,design_direction:direction,font_display:typography.display,font_header:typography.heading,font_body:typography.body},
}}];
