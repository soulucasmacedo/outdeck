const raw=$input.first().json??{};
const brief=$('Normalizar Briefing').first(0,0).json;
const response=raw.body??raw;
if((response.choices??response.result?.choices)?.[0]?.finish_reason==='length')throw new Error('Copy interrompida pelo limite de tokens.');
const plan=decodeCopyJson(copyResponseContent(raw));
const inspection=inspectCopy(plan,brief);
if(inspection.issues.length)throw new Error('Revisar copy: '+JSON.stringify(inspection.issues));
const evidence=[brief.prompt,brief.source_material,brief.objective].join('\n');
const slides_outline=inspection.slides.map((s,i)=>{
  let role=s.role;
  if(role==='process'&&(!s.sequence_basis||!evidence.includes(s.sequence_basis)))role='checklist';
  const metrics=(Array.isArray(s.metrics)?s.metrics:[]).filter(m=>m?.value&&m?.label&&m?.source_excerpt&&evidence.includes(m.source_excerpt)&&m.source_excerpt.includes(String(m.value))&&m.source_excerpt.toLowerCase().includes(String(m.label).toLowerCase())).slice(0,4);
  if(role==='evidence'&&metrics.length<2)role='editorial_split';
  const query=copyClean(s.image_query);
  const preferredAsset=(brief.assets??[]).find(a=>a.asset_id===s.preferred_asset_id)?.asset_id??'';
  return {slide_index:i,role,title_suggestion:copyClean(s.title_suggestion??s.title),purpose:copyClean(s.purpose),section_label:copyClean(s.section_label),body_copy:copyClean(s.body_copy??s.supporting_copy),key_points:(s.key_points??[]).map(copyClean).filter(Boolean),point_labels:(s.point_labels??[]).map(copyClean),speaker_notes:String(s.speaker_notes??'').trim(),image_query:query.length<=120?query:'',image_subject:copyClean(s.image_subject),image_caption:copyClean(s.image_caption),preferred_asset_id:preferredAsset,svg_query:copyClean(s.svg_query),sequence_basis:copyClean(s.sequence_basis),metrics};
});
return [{json:{presentation_title:copyClean(plan.presentation_title??brief.presentation_title),narrative:copyClean(plan.narrative),design_direction:plan.design_direction,slides_outline,image_queries:slides_outline.filter(s=>s.image_query).slice(0,6).map(s=>({slide_index:s.slide_index,query:s.image_query})),svg_queries:slides_outline.filter(s=>s.svg_query).slice(0,4).map(s=>({slide_index:s.slide_index,query:s.svg_query}))}}];
