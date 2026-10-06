// OutDeck Reference Studio: editable, bounded composition. The LLM supplies copy, never coordinates.
const input = $input.first().json ?? {};
const brief = $('Resolver direção visual').first(0,0).json;
const plan = $items('Planejador de Narrativa')[0].json;
const outline = plan.slides_outline;
const F = brief.reference_family;
if (!F || outline.length !== brief.slide_count) throw new Error('Contrato de direção de arte incompleto.');
const clean = v => String(v ?? '').replace(/\s+/g,' ').trim();
const subjectWords={mulher:'woman',mulheres:'woman',women:'woman',homem:'man',homens:'man',men:'man',equipe:'team',grupo:'team',group:'team',profissionais:'team',escritorio:'office',retrato:'portrait',pessoa:'person',pessoas:'person',olhos:'eye',olho:'eye',eyes:'eye',medico:'doctor',medica:'doctor',paciente:'patient',consulta:'consultation',produtos:'product',produto:'product',arquitetura:'architecture',edificio:'building',criador:'creator',criadora:'creator',camera:'camera',fotografia:'photography',rosto:'face'};
Object.assign(subjectWords,{pele:'skincare',cuidados:'care',creme:'cream',pote:'jar',frasco:'bottle',ceramica:'ceramic',moda:'fashion',roupa:'fashion',livros:'books',designers:'design',criativos:'creative',trabalho:'workspace'});
Object.assign(subjectWords,{estudio:'studio',estudios:'studio',atelier:'studio',criativo:'creative',fotografo:'photographer',fotografa:'photographer',quente:'warm',aconchegante:'cozy',iluminacao:'lighting',luz:'lighting',suave:'soft',natural:'natural',reuniao:'meeting',reunioes:'meeting',colaboram:'collaborating',colaborando:'collaborating',colaborativa:'collaborating',interiores:'interior'});
const tokens=v=>(clean(v).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().match(/[a-z]{3,}/g)??[]).map(t=>subjectWords[t]??t);
const hex = v => String(v).replace('#','');
const medical = /blefar|palpebra|pálpebra|ocular|cirurgia|medical|saúde/i.test([brief.prompt, brief.objective].join(' '));
const media = $items('Juntar Pexels e roteiro')[0]?.json ?? {};
const photos = media.pexels_candidates ?? [];
const byId = new Map(photos.map(p=>[Number(p.id),p]));
const queries = $items('Preparar buscas Pexels');
const searches = $items('Buscar imagens Pexels');
const buckets = new Map();
searches.forEach((r,i)=>{
  const slide = Number(queries[i]?.json?.slide_index);
  if (!Number.isInteger(slide)) return;
  const body = r.json.body ?? r.json;
  buckets.set(slide,(body.photos ?? []).map(p=>{
    const candidate=byId.get(Number(p.id));
    return candidate?{...candidate,width:p.width,height:p.height}:null;
  }).filter(Boolean));
});
const usedPhotos = new Set();
const usedOnSlide = new Map();
const uploads = (brief.assets ?? []).filter(a=>a.storage_key);
const audit = {engine:'outdeck-reference-studio-v5',family:brief.design_family,direction:brief.design_direction,layouts:[],photos:[],rejected_photos:[],warnings:[],text_fits:[]};
const allowPhoto = p => {
  const alt = tokens(p.alt ?? p.alt_text).join(' ');
  if (medical && /make.?up|cosmetic|tattoo|eyeliner|mascara|lipstick|beauty treatment|maquiagem|cosmetico|cilios para realce|sombra verde|cirurgi|surgery|surgical|surgeon|operacao|operating|blood|sangue|instrumento|dental|dentista/i.test(alt)) return false;
  return true;
};
const selectMedia = (slide,count=1) => {
  const result = [];
  const preferred=uploads.find(a=>a.asset_id===slide.preferred_asset_id);if(preferred)result.push({kind:'upload',asset:preferred});
  const terms = new Set(tokens([slide.title_suggestion,slide.image_query,slide.purpose].join(' ')));
  const scoredUploads = uploads.map(a=>({a,score:tokens(a.alt_text ?? a.name).filter(t=>terms.has(t)).length})).sort((a,b)=>b.score-a.score);
  for (const {a,score} of scoredUploads) {
    if (score > 0 && result.length < count && !result.some(m=>m.asset.asset_id===a.asset_id)) result.push({kind:'upload',asset:a});
  }
  const bucket = buckets.get(slide.slide_index) ?? [];
  // Only use provenance from the slide's own search. Never fill a blank with an unrelated global photo.
  const relevance=p=>{
    const alt=tokens(p.alt??p.alt_text).join(' '),query=clean(slide.image_query);
    let score=tokens(alt).filter(t=>terms.has(t)).length;
    if(/consult|doctor|patient/i.test(query) && /consult|conversa|discut|patient|paciente/.test(alt))score+=5;
    if(/eye|eyes|portrait/i.test(query) && /olho|eyes|eye|retrato|portrait/.test(alt))score+=3;
    return score;
  };
  const ordered = bucket.filter(p=>allowPhoto(p) && relevance(p)>0 && (!/cannabis|marijuana|maconha/i.test(p.alt??p.alt_text??'') || /cannabis|marijuana|maconha/i.test(brief.prompt))).sort((a,b)=>relevance(b)-relevance(a)||Number(usedPhotos.has(Number(a.id)))-Number(usedPhotos.has(Number(b.id))));
  bucket.filter(p=>!allowPhoto(p)).forEach(p=>audit.rejected_photos.push(Number(p.id)));
  for (const p of ordered) {
    const id=Number(p.id);
    if (result.some(r=>r.kind==='pexels' && Number(r.asset.id)===id)) continue;
    if (!usedPhotos.has(id) && usedPhotos.size>=6) continue;
    if (result.length>=count) break;
    usedPhotos.add(id); result.push({kind:'pexels',asset:p});
  }
  // Reuse only a previously chosen image from a matching search, rather than exceed the deck budget.
  if (!result.length && slide.image_query) {
    const reuse=photos.find(p=>usedPhotos.has(Number(p.id)) && allowPhoto(p) && tokens([p.alt,p.alt_text].join(' ')).some(t=>terms.has(t)));
    if (reuse) result.push({kind:'pexels',asset:reuse});
  }
  usedOnSlide.set(slide.slide_index,result);
  return result;
};
const frame = (x,y,width,height)=>({x,y,width,height});
const style = (z=5)=>({z_index:z,rotation:0,opacity:1});
// Conservative text fitting: wrap complete words, reduce size before rendering; never slice a sentence.
const fitText = (text,box,size,role,font) => {
  const factor = typographyWidthFactor(font);
  const weight = s=>[...s].reduce((n,c)=>n+("MW@%".includes(c)?1.4:"il.,:!'|".includes(c)?0.4:c===' '?0.52:1),0);
  const wrap = pts => {
    const cap=(box.width*(brief.theme_config.aspect_ratio==='4:3'?720:960)-6)/(pts*factor);
    const lines=[];
    for (const paragraph of String(text).split('\n')) {
      let line='';
      for (const word of paragraph.split(/\s+/).filter(Boolean)) {
        if (line && weight(line+' '+word)>cap) {lines.push(line);line=word;} else line=line?line+' '+word:word;
      }
      if(line) lines.push(line);
    }
    return lines;
  };
  const min = role==='display'?25:role==='caption'?9.5:14;
  let pts=size, lines=wrap(pts);
  while(pts>min && lines.length*pts*1.32 > box.height*540-4) {pts-=0.5;lines=wrap(pts);}
  if(lines.length*pts*1.32 > box.height*540-4) throw new Error('Texto não cabe sem perder legibilidade: '+text+' — amplie o slot.');
  return {text:lines.join('\n'),size:pts,lines:lines.length};
};
const slides=outline.map((s,index)=>{
  let role=s.role;
  if(index===0) role='cover';
  if(index===outline.length-1) role='closing';
  const images=['cover','closing','editorial_split','image_story','mosaic'].includes(role)?selectMedia(s,role==='mosaic'?3:role==='image_story'?2:1):[];
  const hasPhoto=images.length>0;
  const dark = F.grid==='power' || (['cover','closing','manifesto'].includes(role) && ['brand','campaign'].includes(F.grid)) || (F.grid==='portfolio' && role==='checklist');
  const bg=dark?F.dark:F.paper;
  const ink=dark?F.onDark:F.ink;
  const accent=F.grid==='power'?F.accent:dark?(F.grid==='campaign'?F.support:F.onDark):F.accent;
  const elements=[];
  const addShape=(id,box,fill,opts={})=>elements.push({id,type:'shape',shape:opts.shape??'rect',frame:box,
    style:{...style(opts.z??1),...(opts.shadow?{shadow:{color:brief.brand_palette.ink,blur:8,offset:2,angle:45,opacity:0.12}}:{})},
    fill_color:hex(fill),fill_transparency:opts.transparency??0,stroke_width:opts.strokeWidth??0,
    ...(opts.stroke?{stroke_color:hex(opts.stroke)}:{}),corner_radius:opts.radius??0});
  const rule=(id,x,y,w,h=0.0015)=>addShape(id,frame(x,y,w,h),ink,{transparency:65,z:3});
  const text=(id,value,box,opts={})=>{
    if(!clean(value)) return;
    const fontRole=opts.role??'body';
    const font=opts.font??(fontRole==='display'?F.display:fontRole==='heading'?(F.header??F.body):F.body);
    const fitted=fitText(String(value),box,opts.size??17,fontRole,font);
    audit.text_fits.push({slide:index,id,size:fitted.size,lines:fitted.lines});
    elements.push({id,type:'text',frame:box,style:style(opts.z??10),text:fitted.text,font_role:fontRole,font_face:font,
      font_size:fitted.size,color:hex(opts.color??ink),bold:opts.bold??(fontRole==='display'&&F.condensed),italic:opts.italic??false,
      align:opts.align??'left',valign:'top',margin:0,
      ...(opts.fill?{fill_color:hex(opts.fill),fill_transparency:0}:{})});
  };
  const photo=(id,mediaIndex,box,opts={})=>{
    const m=images[mediaIndex];if(!m)return;
    elements.push({id,type:'image',frame:box,fit:'cover',treatment:['brand','power','pitch'].includes(F.grid)?'grayscale':'original',corner_radius:opts.radius??F.radius,alt_text:clean(m.asset.alt??m.asset.alt_text??m.asset.name),
      ...(m.kind==='pexels'?{pexels_photo_id:Number(m.asset.id)}:{storage_key:m.asset.storage_key,asset_source:'upload'}),
      style:{...style(opts.z??2),...(opts.shadow?{shadow:{color:brief.brand_palette.ink,blur:8,offset:2,angle:45,opacity:0.16}}:{})}});
  };
  const title=F.uppercase?s.title_suggestion.toLocaleUpperCase(brief.language):s.title_suggestion;
  const heading=(box,size=38)=>text('slide-title',title,box,{role:'display',size:size*(F.grid==='resume'?1.35:F.grid==='campaign'?1.1:1),color:F.grid==='power'?F.accent:ink,bold:F.condensed||F.grid==='brand'});
  const body=(box)=>text('slide-intro',s.body_copy,box,{size:17});
  const points=s.key_points??[];
  const pointRows=(x,y,w,h,opts={})=>{
    const rowH=h/Math.max(1,points.length);
    points.forEach((p,i)=>{
      const rowY=y+i*rowH;
      rule('point-rule-'+i,x,rowY,w);
      const badge=['power','portfolio','resume'].includes(F.grid);
      if(badge)addShape('point-badge-'+i,frame(x,rowY+0.01,0.041,0.046),F.accent,{z:4});
      text('point-index-'+i,String(i+1).padStart(2,'0'),frame(x,rowY+0.01,0.04,badge?0.044:rowH-0.013),{role:'heading',size:15,color:badge?paletteText(F.accent,brief.brand_palette):accent,bold:true});
      text('point-copy-'+i,p,frame(x+0.061,rowY+0.01,w-0.061,rowH-0.013),{size:opts.size??16});
    });
  };
  const columnPoints=(y,h)=>{
    const n=points.length, gap=0.025, w=(0.89-gap*(n-1))/Math.max(1,n);
    points.forEach((p,i)=>{
      const x=0.055+i*(w+gap);
      if(i>0) rule('column-rule-'+i,x-0.014,y,0.0008,h);
      text('column-number-'+i,String(i+1).padStart(2,'0'),frame(x,y,w,0.11),{role:'display',size:34,color:accent});
      text('column-copy-'+i,p,frame(x,y+0.14,w,h-0.16),{size:17});
    });
  };
  // Texture is a physical tile, not a stretched raster; use selected editorial families only.
  const texture=(input.cloudinary_texture_candidates??[])[0];
  if(F.texture && texture?.asset_id && !dark) elements.push({id:'paper-pattern',type:'texture',cloudinary_asset_id:texture.asset_id,
    frame:frame(0,0,1,1),fit:'tile',tile_width_in:0.65,alt_text:'Pattern repetido sem deformação',style:{...style(-1000),opacity:0.09}});
  if(F.grid==='power') addShape('power-rail',frame(0.012,0.04,0.009,0.92),F.accent);
  if(F.grid==='portfolio'){
    if(['cover','closing'].includes(role))addShape('portfolio-border',frame(0.02,0.10,0.96,0.81),F.accent,{transparency:100,stroke:F.accent,strokeWidth:1.5,z:3});
    else addShape('portfolio-section-mark',frame(0.055,0.104,0.055,0.006),F.accent,{z:3});
  }
  if(F.grid==='pitch')addShape('pitch-section-mark',frame(0.039,0.137,0.004,0.057),F.accent,{z:4});
  if(F.grid==='fashion') {
    rule('grid-top',0.02,0.10,0.96);rule('grid-bottom',0.02,0.91,0.96);
    rule('grid-left',0.02,0.10,0.0008,0.81);rule('grid-right',0.98,0.10,0.0008,0.81);
  } else rule('footer-rule',0.055,0.92,0.89);
  text('deck-label','OUTDECK / '+clean(s.section_label||'APRESENTAÇÃO'),frame(0.055,0.037,0.72,0.039),{role:'caption',font:F.accentFont,size:10,italic:F.accentFont==='DM Serif Display'});
  text('page-number',String(index+1).padStart(2,'0')+' / '+String(outline.length).padStart(2,'0'),frame(0.84,0.947,0.105,0.035),{role:'caption',size:10,align:'right'});
  text('footer-label',medical?'INFORMAÇÃO GERAL · DECISÃO INDIVIDUAL EM CONSULTA':clean(plan.presentation_title),frame(0.055,0.947,0.73,0.035),{role:'caption',size:9.5});

  let layout=role;
  try {
  if(role==='cover') {
    if(F.grid==='pitch' || F.grid==='portfolio') {
      if(hasPhoto) photo('cover-panorama',0,frame(0.055,0.13,0.89,0.43));
      heading(frame(0.055,0.59,0.595,0.27),42);
      text('cover-summary',s.body_copy,frame(0.685,0.59,0.26,0.28),{size:15});
      if(F.grid==='pitch'){
        addShape('cover-accent',frame(0.735,0.39,0.21,0.17),F.accent,{shape:'cut_rect',z:4});
        text('cover-section-index','01',frame(0.755,0.405,0.165,0.105),{role:'display',size:38,color:paletteText(F.accent,brief.brand_palette),z:6});
        text('cover-section-label','ABERTURA',frame(0.755,0.52,0.165,0.031),{role:'caption',size:10,color:paletteText(F.accent,brief.brand_palette),z:6});
      }
    } else if(F.grid==='fashion') {
      if(hasPhoto) photo('cover-photo',0,frame(0.035,0.135,0.28,0.70));
      rule('cover-grid',0.335,0.10,0.0008,0.81);
      heading(frame(hasPhoto?0.37:0.07,0.24,hasPhoto?0.55:0.85,0.35),42);
      text('cover-summary',s.body_copy,frame(hasPhoto?0.37:0.07,0.66,hasPhoto?0.55:0.85,0.16),{size:17});
    } else {
      if(hasPhoto) photo('cover-photo',0,frame(0.57,0.13,0.375,0.73),{shadow:F.grid==='campaign'});
      heading(frame(0.055,0.21,hasPhoto?0.47:0.88,0.40),hasPhoto?48:56);
      text('cover-summary',s.body_copy,frame(0.055,0.67,hasPhoto?0.46:0.74,0.18),{size:18});
    }
  } else if(role==='closing') {
    heading(frame(0.055,0.16,hasPhoto?0.54:0.88,0.29),44);
    body(frame(0.055,0.50,hasPhoto?0.50:0.85,0.17));
    if(hasPhoto) photo('closing-photo',0,frame(0.645,0.14,0.30,0.73),{shadow:F.grid==='campaign'});
    if(points.length) text('closing-actions',points.join(' · '),frame(0.055,0.715,hasPhoto?0.51:0.84,0.17),{size:16,bold:true});
    else if(brief.call_to_action && clean(brief.call_to_action)!==clean(s.body_copy)) text('closing-action',brief.call_to_action,frame(0.055,0.715,0.51,0.17),{size:17,bold:true});
  } else if(role==='contents') {
    heading(frame(0.055,0.13,0.42,0.23),38);body(frame(0.055,0.44,0.36,0.22));
    const entries=outline.filter((_,i)=>i!==index && i!==0).slice(0,10), rh=0.71/entries.length;
    entries.forEach((item,i)=>{
      const y=0.14+i*rh;
      rule('contents-rule-'+i,0.48,y,0.465);
      text('contents-title-'+i,item.title_suggestion,frame(0.48,y+0.012,0.38,rh-0.014),{size:15,bold:true});
      text('contents-number-'+i,String(item.slide_index+1).padStart(2,'0'),frame(0.89,y+0.012,0.055,rh-0.014),{size:15,align:'right'});
    });
  } else if(role==='process') {
    heading(frame(0.055,0.13,0.88,0.20),38);body(frame(0.055,0.355,0.87,0.15));
    columnPoints(0.56,0.32);layout='process_columns';
  } else if(role==='checklist' || (!hasPhoto && ['editorial_split','image_story','mosaic'].includes(role))) {
    if(F.grid==='fashion')rule('ledger-grid-divider',0.433,0.10,0.0008,0.81);
    heading(frame(0.055,0.14,0.38,0.34),38);body(frame(0.055,0.56,0.34,0.30));
    pointRows(0.465,0.15,0.48,0.71);layout='numbered_ledger';
  } else if(role==='comparison') {
    heading(frame(0.055,0.13,0.89,0.21),38);body(frame(0.055,0.36,0.89,0.14));
    columnPoints(0.56,0.32);layout='comparison_columns';
  } else if(role==='evidence') {
    heading(frame(0.055,0.13,0.88,0.21),38);body(frame(0.055,0.36,0.85,0.14));
    const n=s.metrics.length,w=0.89/n;
    s.metrics.forEach((m,i)=>{
      const x=0.055+i*w;
      text('metric-value-'+i,m.value,frame(x,0.55,w-0.03,0.15),{role:'display',size:44,color:accent});
      text('metric-label-'+i,m.label,frame(x,0.75,w-0.03,0.13),{size:16});
    });
  } else if(role==='mosaic' && images.length>=2) {
    heading(frame(0.055,0.13,0.88,0.19),38);
    const count=images.length,gap=0.013,w=(0.89-gap*(count-1))/count;
    images.forEach((_,i)=>photo('mosaic-photo-'+i,i,frame(0.055+i*(w+gap),0.355,w,0.285)));
    text('mosaic-summary',s.body_copy,frame(0.055,0.68,0.42,0.21),{size:15});
    text('mosaic-points',points.join('\n'),frame(0.52,0.68,0.425,0.21),{size:14.5});
  } else if(role==='manifesto') {
    heading(frame(0.085,0.15,0.83,0.29),46);body(frame(0.09,0.48,0.78,0.20));
    if(points.length) text('manifesto-points',points.join('\n'),frame(0.09,0.73,0.79,0.16),{size:16});
  } else {
    // Alternating portrait and panorama with complete intro + actual supporting points.
    const sourceRatio=Number(images[0]?.asset.width)/Number(images[0]?.asset.height);
    layout=sourceRatio>1.25?'editorial_landscape':index%2===0?'photo_ledger':'editorial_feature';
    if(layout==='editorial_landscape') {
      heading(frame(0.055,0.135,0.425,0.21),36);
      body(frame(0.055,0.38,0.425,0.21));
      // Preserve a consultation/group/architectural scene rather than crop away its subjects.
      const photoW=Math.min(0.43,0.39*sourceRatio/1.777),photoH=photoW*1.777/sourceRatio;
      photo('landscape-photo',0,frame(0.515+(0.43-photoW)/2,0.14,photoW,photoH),{shadow:F.grid==='portfolio'||F.grid==='campaign'});
      text('landscape-caption',medical?'Fotografia ilustrativa; não demonstra resultado clínico.':s.purpose,frame(0.515,0.565,0.43,0.05),{role:'caption',size:11,font:F.accentFont,italic:F.accentFont==='DM Serif Display'});
      points.forEach((p,i)=>{
        const x=0.055+(i%2)*0.465,y=0.65+Math.floor(i/2)*0.125;
        rule('landscape-point-rule-'+i,x,y,0.425);
        const badge=['power','portfolio','resume'].includes(F.grid);
        if(badge)addShape('landscape-point-badge-'+i,frame(x,y+0.01,0.041,0.046),F.accent,{z:4});
        text('landscape-point-index-'+i,String(i+1).padStart(2,'0'),frame(x,y+0.01,0.041,badge?0.044:0.07),{size:15,bold:true,color:badge?paletteText(F.accent,brief.brand_palette):accent});
        text('landscape-point-copy-'+i,p,frame(x+0.061,y+0.01,0.364,0.108),{size:15});
      });
      if(F.grid==='fashion')rule('landscape-grid-divider',0.493,0.10,0.0008,0.53);
      if(F.grid==='pitch')addShape('landscape-orange-plane',frame(0.90,0.50,0.045,0.045),F.accent,{shape:'cut_rect',z:4});
    } else if(layout==='photo_ledger') {
      if(F.grid==='fashion')rule('photo-grid-divider',0.395,0.10,0.0008,0.81);
      photo('ledger-photo',0,frame(0.055,0.135,0.32,0.73),{shadow:F.grid==='campaign'});
      heading(frame(0.415,0.135,0.53,0.21),36);
      body(frame(0.415,0.375,0.53,0.13));
      pointRows(0.415,0.535,0.53,0.355,{size:15.5});
    } else {
      if(F.grid==='fashion'){
        rule('feature-grid-divider',0.653,0.10,0.0008,0.81);
        rule('feature-heading-divider',0.02,0.375,0.633);
      }
      heading(frame(0.055,0.13,0.58,0.22),38);
      photo('feature-photo',0,frame(0.68,0.14,0.265,0.71),{shadow:F.grid==='portfolio'||F.grid==='campaign'});
      body(frame(0.055,0.40,0.575,0.13));
      pointRows(0.055,0.555,0.575,0.335,{size:15});
      if(F.grid==='pitch') addShape('feature-orange-plane',frame(0.635,0.69,0.11,0.15),F.accent,{shape:'cut_rect',z:1});
    }
  }
  } catch(error) {
    if(!String(error.message).startsWith('Texto não cabe'))throw error;
    // Repair the canvas by switching to a larger editorial grid. Keep every word.
    elements.splice(0,elements.length,...elements.filter(e=>['deck-label','page-number','footer-label','footer-rule','power-rail','paper-pattern','grid-top','grid-bottom','grid-left','grid-right'].includes(e.id)));
    heading(frame(0.055,0.13,0.89,0.22),36);
    body(frame(0.055,0.385,0.89,0.18));
    points.forEach((p,i)=>{
      const x=0.055+(i%2)*0.465,y=0.615+Math.floor(i/2)*0.13;
      rule('repair-rule-'+i,x,y,0.425);
      text('repair-point-'+i,p,frame(x,y+0.015,0.425,0.11),{size:15});
    });
    layout='repaired_editorial_grid';
    audit.warnings.push({slide:index,message:'Slot original pequeno: recomposto com toda a copy em uma grade maior.'});
  }
  audit.layouts.push({slide:index,role,layout,images:images.map(m=>m.kind==='pexels'?m.asset.id:m.asset.storage_key)});
  if(!hasPhoto && s.image_query) audit.warnings.push({slide:index,message:'Nenhuma foto aprovada; usado layout editorial completo sem placeholder.'});
  return {slide_index:index,layout_type:'freeform',title,background_color:hex(bg),elements,speaker_notes:s.speaker_notes,render_metadata:{reference_family:brief.design_family,layout,source_role:role}};
});
audit.photos=[...usedPhotos];
return [{json:{presentation_spec:{presentation:{title:plan.presentation_title},slides},slides,design_audit:audit}}];
