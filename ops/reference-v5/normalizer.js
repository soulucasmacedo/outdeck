const input=$input.first().json??{};
const source=input.body??input;
const payload=source.payload??source;
const jobId=source.jobId??source.job_id;
if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(jobId??'')))throw new Error('jobId inválido.');
const prompt=String(payload.prompt??'').trim();
if(prompt.length<10)throw new Error('Informe objetivo, público e mensagem no briefing.');
const theme=payload.themeConfig??payload.theme_config??{};
const families=__FAMILIES__;
const requested=String(theme.design_family??'auto');
if(requested!=='auto'&&!families[requested])throw new Error('Família de composição desconhecida.');
const palette=resolvePalette(theme);
const selection=theme.style_selection==='agent'||requested==='auto'?'agent':'explicit';
return [{json:{
  job_id:String(jobId),presentation_id:source.presentationId??source.presentation_id??null,
  presentation_title:String(payload.title??prompt.slice(0,120)),prompt,
  slide_count:Math.max(3,Math.min(20,Number(payload.slideCount??payload.slide_count??8)||8)),
  language:String(payload.language??'pt-BR'),audience:String(payload.audience??'geral'),
  objective:String(payload.objective??''),key_message:String(payload.keyMessage??payload.key_message??''),
  source_material:String(payload.sourceMaterial??payload.source_material??''),
  call_to_action:String(payload.callToAction??payload.call_to_action??''),tone:String(payload.tone??'Claro e confiante'),
  visual_direction:String(payload.visualDirection??payload.visual_direction??''),assets:Array.isArray(payload.assets)?payload.assets:[],
  design_family:selection==='agent'?'auto':requested,style_selection:selection,brand_palette:palette,
  available_families:families,
  theme_config:{...theme,design_family:selection==='agent'?'auto':requested,style_selection:selection,preserve_brand_palette:true,
    brand_palette:palette,background_color:palette.background,brand_ink_color:palette.ink,primary_color:palette.primary,secondary_color:palette.secondary,accent_color:palette.primary,aspect_ratio:'16:9',visual_style:'editorial_minimal'},
}}];
