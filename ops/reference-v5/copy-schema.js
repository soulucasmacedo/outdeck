function copySchema(brief, indices, repairing=false) {
  const text=(minLength=0,maxLength=420)=>({type:'string',minLength,maxLength});
  const slide={type:'object',properties:{
    slide_index:{type:'integer',enum:indices??Array.from({length:brief.slide_count},(_,i)=>i)},
    role:{type:'string',enum:[...copyRoles]},
    title_suggestion:text(5,100),section_label:text(0,45),purpose:text(0,250),
    body_copy:text(85,420),
    key_points:{type:'array',maxItems:repairing?2:4,items:text(30,150)},
    point_labels:{type:'array',maxItems:4,items:text(0,45)},
    speaker_notes:text(0,1500),image_query:text(0,120),image_subject:text(0,80),image_caption:text(0,180),
    preferred_asset_id:text(0,80),svg_query:text(0,100),sequence_basis:text(0,500),
    metrics:{type:'array',maxItems:4,items:{type:'object',properties:{value:text(1,40),label:text(1,80),source_excerpt:text(1,600)},required:['value','label','source_excerpt']}},
  },required:['slide_index','role','title_suggestion','body_copy','key_points','point_labels']};
  const count=indices?.length??brief.slide_count;
  const properties={slides_outline:{type:'array',minItems:count,maxItems:count,items:slide}};
  const required=['slides_outline'];
  if(!indices){properties.presentation_title=text(1,255);properties.narrative=text(0,500);properties.design_direction={type:'object',properties:{family:{type:'string',enum:Object.keys(brief.available_families)},reason:text(1,600)},required:['family','reason']};required.push('presentation_title','design_direction');}
  return {type:'object',properties,required};
}
