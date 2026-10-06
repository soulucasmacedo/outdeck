// Reference v5. Layouts are constructed from curated modules, never model coordinates.
const input=$input.first().json??{};
const brief=$('Resolver direção visual').first(0,0).json;
const plan=$items('Planejador de Narrativa')[0].json;
const F=brief.reference_family,P=brief.brand_palette;
const outline=plan.slides_outline;
const clean=v=>String(v??'').replace(/\s+/g,' ').trim();
const subjectWords={mulher:'woman',mulheres:'woman',women:'woman',homem:'man',homens:'man',men:'man',equipe:'team',grupo:'team',group:'team',profissionais:'team',escritorio:'office',retrato:'portrait',pessoa:'person',pessoas:'person',olhos:'eye',olho:'eye',eyes:'eye',medico:'doctor',medica:'doctor',paciente:'patient',consulta:'consultation',produtos:'product',produto:'product',arquitetura:'architecture',edificio:'building',criador:'creator',criadora:'creator',camera:'camera',fotografia:'photography',rosto:'face'};
Object.assign(subjectWords,{pele:'skincare',cuidados:'care',creme:'cream',pote:'jar',frasco:'bottle',ceramica:'ceramic',moda:'fashion',roupa:'fashion',livros:'books',designers:'design',criativos:'creative',trabalho:'workspace'});
Object.assign(subjectWords,{estudio:'studio',estudios:'studio',atelier:'studio',criativo:'creative',fotografo:'photographer',fotografa:'photographer',quente:'warm',aconchegante:'cozy',iluminacao:'lighting',luz:'lighting',suave:'soft',natural:'natural',reuniao:'meeting',reunioes:'meeting',colaboram:'collaborating',colaborando:'collaborating',colaborativa:'collaborating',interiores:'interior'});
const tokens=v=>(clean(v).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().match(/[a-z]{3,}/g)??[]).map(t=>subjectWords[t]??t);
const media=$items('Juntar Pexels e roteiro')[0]?.json??{};
const photos=media.pexels_candidates??[];
const byId=new Map(photos.map(p=>[Number(p.id),p]));
const queries=$items('Preparar buscas Pexels'),searches=$items('Buscar imagens Pexels'),buckets=new Map();
searches.forEach((r,i)=>{const idx=queries[i]?.json?.slide_index;if(!Number.isInteger(idx))return;const body=r.json.body??r.json;buckets.set(idx,(body.photos??[]).map(p=>byId.has(Number(p.id))?{...byId.get(Number(p.id)),width:p.width,height:p.height}:null).filter(Boolean));});
const used=new Set(),uploads=(brief.assets??[]).filter(a=>a.storage_key);
const audit={engine:'outdeck-reference-studio-v5',family:brief.design_family,direction:brief.design_direction,palette:P,layouts:[],photos:[],rejected_photos:[],warnings:[],text_fits:[]};
const context=[brief.prompt,brief.source_material].join(' ');
const medical=/blefar|palpebra|pálpebra|ocular|cirurgia|medical|saúde/i.test(context);
const selectMedia=(s,count=1)=>{
  const terms=new Set(tokens([s.image_query,s.image_subject].join(' '))),picked=[];
  const preferred=uploads.find(a=>a.asset_id===s.preferred_asset_id);if(preferred)picked.push({kind:'upload',asset:preferred});
  const score=p=>tokens(p.alt??p.alt_text??p.name).filter(t=>terms.has(t)).length;
  const safe=p=>{
    const alt=clean(p.alt??p.alt_text).normalize('NFD').replace(/[\u0300-\u036f]/g,'');
    if(/cannabis|marijuana|maconha|weapon|arma de fogo/i.test(alt)&&!/cannabis|marijuana|maconha|weapon|arma de fogo/i.test(context))return false;
    if(medical&&/surgery|surgical|blood|maquiagem|make.?up|cosmetic|tattoo|surgeon|cirurgi|dental|sangue/i.test(alt))return false;
    const subjects={product:/product|jar|bottle|cream|pote|frasco|creme|produto/i,portrait:/portrait|woman|man\b|face|retrato|mulher|homem|rosto/i,team:/team|office|group|colabor|equipe|grupo|escritor|profission/i,architecture:/architecture|building|arquitet|edificio|predio/i};
    const subject=subjects[clean(s.image_subject).toLowerCase()];if(subject&&!subject.test(alt))return false;
    return score(p)>0;
  };
  const ranked=uploads.map(a=>({a,score:score(a)+tokens([s.title_suggestion,s.section_label].join(' ')).filter(t=>tokens(a.alt_text??a.label??'').includes(t)).length})).sort((a,b)=>b.score-a.score);
  for(const {a,score:relevance} of ranked)if(relevance>0&&picked.length<count&&!picked.some(m=>m.asset.asset_id===a.asset_id))picked.push({kind:'upload',asset:a});
  const bucket=buckets.get(s.slide_index)??[];
  for(const p of bucket.filter(safe).sort((a,b)=>Number(used.has(Number(a.id)))-Number(used.has(Number(b.id)))||score(b)-score(a))){
    if(picked.length>=count)break;
    if(!used.has(Number(p.id))&&used.size>=6)continue;
    if(picked.some(m=>m.asset.id===p.id))continue;
    used.add(Number(p.id));picked.push({kind:'pexels',asset:p});
  }
  bucket.filter(p=>!safe(p)).forEach(p=>audit.rejected_photos.push({id:p.id,slide:s.slide_index,reason:'contexto ou assunto não corresponde'}));
  if(!picked.length&&s.image_query)audit.warnings.push({slide:s.slide_index,message:'Sem foto pertinente: aplicada variante tipográfica completa.'});
  return picked;
};
const frame=(x,y,width,height)=>({x,y,width,height});
const fit=(value,box,start,role,font)=>{
  const wrap=size=>{const cap=box.width*960-6,lines=[];for(const paragraph of String(value).split('\n')){let line='';for(const word of paragraph.split(/\s+/).filter(Boolean)){if(typographyTextWidth(word,font,size)>cap) return null;if(line&&typographyTextWidth(line+' '+word,font,size)>cap){lines.push(line);line=word;}else line=line?line+' '+word:word;}if(line)lines.push(line);}return lines;};
  const minimum=role==='display'?27:role==='caption'?10.5:14;
  let size=start,lines=wrap(size);
  while(size>minimum&&(!lines||lines.length*size*1.28>box.height*540-3)){size-=0.5;lines=wrap(size);}
  if(!lines||lines.length*size*1.28>box.height*540-3)throw new Error('Slot insuficiente para copy completa: '+value);
  return {text:lines.join('\n'),size,lines:lines.length};
};
const slides=outline.map((s,index)=>{
  const family=brief.design_family,role=s.role,points=s.key_points??[],labels=s.point_labels??[];
  const brutal=family==='brutal_editorial',creator=family==='creator_portfolio';
  const images=['cover','closing','editorial_split','image_story','mosaic','contents'].includes(role)?selectMedia(s,role==='mosaic'?3:creator&&role==='image_story'?2:1):[],hasPhoto=images.length>0;
  const dark=brutal?['manifesto','comparison'].includes(role):creator?index%2===1:true;
  const bg=brutal?(dark?F.dark:F.paper):creator?(dark?P.primary:P.background):F.dark;
  const ink=paletteText(bg,P),onPaper=paletteText(P.background,P),onAccent=paletteText(P.primary,P),onDark=paletteText(F.dark,P);
  const elements=[],txt=(id,value,box,options={})=>{
    if(!clean(value))return;
    const fontRole=options.role??'body',font=fontRole==='display'?F.display:fontRole==='heading'?(F.header??F.body):F.body;
    const fitted=fit(value,box,options.size??17,fontRole,font);
    elements.push({id,type:'text',text:fitted.text,frame:box,font_face:font,font_role:fontRole,font_size:fitted.size,color:options.color??ink,bold:(options.bold??fontRole==='display')&&(typographyFont(font)?.weights.includes(700)??true),align:options.align??'left',valign:'top',margin:0,style:{z_index:options.z??10,opacity:1,rotation:0}});
    audit.text_fits.push({slide:index,id,size:fitted.size,lines:fitted.lines});
  };
  const shape=(id,box,color,options={})=>elements.push({id,type:'shape',shape:options.shape??(options.radius?'round_rect':'rect'),frame:box,fill_color:color,fill_transparency:options.transparency??0,stroke_color:options.stroke??color,stroke_width:options.strokeWidth??0,corner_radius:options.radius??0,style:{z_index:options.z??1,opacity:1,rotation:0,...(options.shadow?{shadow:{color:P.ink,blur:8,offset:2,angle:45,opacity:0.12}}:{})}});
  const rule=(id,x,y,w,color=ink)=>shape(id,frame(x,y,w,0.0015),color,{z:3});
  const photo=(id,n,box,options={})=>{const m=images[n];if(!m)return;const radius=(options.radius??0)/Math.min(box.width*13.333333,box.height*7.5);elements.push({id,type:'image',frame:box,fit:options.fit??'cover',treatment:'original',corner_radius:radius,alt_text:clean(m.asset.alt??m.asset.alt_text),...(m.kind==='pexels'?{pexels_photo_id:Number(m.asset.id)}:{storage_key:m.asset.storage_key,asset_source:'upload'}),style:{z_index:2,opacity:1,rotation:0}});
    let labelBox=box;
    if(options.fit==='contain'&&m.asset.width>0&&m.asset.height>0){const ratio=m.asset.width/m.asset.height,w=Math.min(box.width*13.333333,box.height*7.5*ratio)/13.333333,h=w*13.333333/ratio/7.5;labelBox=frame(box.x+(box.width-w)/2,box.y+(box.height-h)/2,w,h);}
    if(m.kind==='pexels'){shape('stock-label-bg-'+id,frame(labelBox.x+0.016,labelBox.y+labelBox.height-0.062,labelBox.width-0.032,0.045),P.ink,{radius:0.06,z:5});txt('stock-label-'+id,'Imagem ilustrativa',frame(labelBox.x+0.025,labelBox.y+labelBox.height-0.054,labelBox.width-0.05,0.035),{role:'caption',size:10.5,color:paletteText(P.ink,P),z:6});}
  };
  const title=(brutal?'.':'')+s.title_suggestion.toLocaleUpperCase(brief.language);
  const heading=(box,size=49,color=ink)=>txt('slide-title',title,box,{role:'display',size,color});
  const paragraph=(box,color=ink,size=17)=>txt('slide-intro',s.body_copy,box,{color,size});
  const cards=(box,colors,options={})=>{
    const entries=options.entries??points.map((p,i)=>({label:labels[i]??String(i+1).padStart(2,'0'),copy:p}));
    const n=entries.length;if(!n)return;const gap=options.gap??0.018,w=(box.width-gap*(n-1))/n;
    entries.forEach((e,i)=>{const x=box.x+i*(w+gap),fill=colors[i%colors.length],color=paletteText(fill,P);shape('card-'+i,frame(x,box.y,w,box.height),fill,{radius:options.radius??0,stroke:color,strokeWidth:options.border?0.7:0});
      const labelHeight=options.metrics?0.12:0.075,copyOffset=options.metrics?0.17:0.125;
      txt('card-label-'+i,e.label,frame(x+0.017,box.y+0.025,w-0.034,labelHeight),{role:options.metrics?'display':'heading',size:options.metrics?42:15,color,bold:true});
      txt('card-copy-'+i,e.copy,frame(x+0.017,box.y+copyOffset,w-0.034,box.height-copyOffset-0.025),{size:15,color});});
  };
  const rows=(box,fill,pills=false)=>{const n=points.length;if(!n)return;const gap=0.018,h=(box.height-gap*(n-1))/n;
    points.forEach((p,i)=>{const y=box.y+i*(h+gap),color=paletteText(fill,P);shape('row-'+i,frame(box.x,y,box.width,h),fill,{radius:pills?0.18:0});
      txt('row-index-'+i,String(i+1).padStart(2,'0'),frame(box.x+0.018,y+0.021,0.04,h-0.03),{role:'display',size:28,color});
      txt('row-copy-'+i,p,frame(box.x+0.08,y+0.025,box.width-0.10,h-0.042),{size:16,color});});};
  const metrics=s.metrics?.length>=2?s.metrics.map(m=>({label:String(m.value),copy:m.label})):null;
  let layout=family+'_'+role;
  try {
  if(brutal){
    shape('editorial-frame',frame(0.02,0.035,0.96,0.93),bg,{transparency:100,stroke:ink,strokeWidth:0.7,z:3});
    if(role==='cover'){
      heading(frame(0.042,0.09,hasPhoto?0.68:0.90,hasPhoto?0.52:0.40),64);
      if(hasPhoto)photo('cover-portrait',0,frame(0.75,0.085,0.205,0.40));
      shape('cover-accent',frame(0.75,0.515,0.205,0.12),P.primary);txt('cover-section',s.section_label||'APRESENTAÇÃO',frame(0.765,0.535,0.175,0.08),{size:14,bold:true,color:onAccent});
      shape('cover-footer',frame(0.032,0.675,0.936,0.27),F.dark);
      txt('cover-summary',[s.body_copy,...points].join('\n'),frame(0.053,0.705,0.71,0.22),{color:onDark,size:17});txt('cover-number','01',frame(0.835,0.715,0.10,0.15),{role:'display',size:55,color:onDark});
    }else if(role==='contents'){
      heading(frame(0.045,0.075,0.90,0.265),60);paragraph(frame(0.047,0.352,0.36,0.20),ink,15);
      if(hasPhoto&&!points.length)photo('contents-photo',0,frame(0.045,0.585,0.36,0.34));
      const entries=outline.filter(o=>o.slide_index>index).slice(0,8),h=0.57/Math.max(1,entries.length);
      shape('contents-index',frame(0.435,0.353,0.52,0.57),P.primary);
      entries.forEach((o,i)=>{txt('contents-number-'+i,String(o.slide_index+1).padStart(2,'0'),frame(0.457,0.371+i*h,0.055,h-0.012),{size:16,bold:true,color:onAccent});txt('contents-label-'+i,o.title_suggestion,frame(0.53,0.371+i*h,0.40,h-0.012),{size:15,bold:true,color:onAccent});});
      if(points.length)txt('contents-detail',points.join(' · '),frame(0.047,0.557,0.36,0.35),{size:14});
    }else if(role==='process'||role==='comparison'||role==='evidence'){
      heading(frame(0.043,0.077,0.91,0.23),52);paragraph(frame(0.045,0.335,0.88,0.16));
      const entries=metrics??points.map((p,i)=>({label:labels[i]??String(i+1).padStart(2,'0'),copy:p}));
      cards(frame(0.045,0.545,0.91,0.34),[P.primary,P.background],{entries,metrics:!!metrics});
      if(metrics&&points.length)txt('evidence-detail',points.join(' · '),frame(0.045,0.898,0.80,0.06),{role:'caption',size:11});
    }else if(role==='mosaic'&&images.length>=2){
      heading(frame(0.043,0.06,0.91,0.20),55);images.forEach((_,i)=>photo('gallery-'+i,i,frame(0.045+i*(0.91/images.length),0.29,0.91/images.length-0.009,0.39)));
      paragraph(frame(0.045,0.715,0.40,0.19),ink,16);txt('gallery-detail',points.join('\n'),frame(0.485,0.715,0.46,0.20),{size:15});
    }else if(role==='closing'||role==='manifesto'){
      heading(frame(0.045,0.09,0.90,0.40),66);rule('statement-rule',0.045,0.54,0.91);paragraph(frame(0.045,0.58,hasPhoto?0.54:0.90,0.15),ink,19);
      txt('statement-detail',points.join('\n'),frame(0.045,0.76,hasPhoto?0.54:0.9,0.15),{size:16});if(hasPhoto)photo('statement-photo',0,frame(0.625,0.575,0.33,0.34));
    }else{
      heading(frame(0.045,0.065,0.91,0.25),58);
      shape('story-panel',frame(0.045,0.34,hasPhoto?0.55:0.91,0.58),F.dark);
      paragraph(frame(0.065,0.373,hasPhoto?0.51:0.85,0.17),onDark,17);
      txt('story-detail',points.join('\n\n'),frame(0.065,0.565,hasPhoto?0.51:0.85,0.31),{size:16,color:onDark});if(hasPhoto)photo('story-photo',0,frame(0.625,0.34,0.33,0.58));
    }
    if(role!=='cover')txt('page-number',String(index+1).padStart(2,'0'),frame(0.89,0.934,0.067,0.031),{role:'caption',size:10.5,align:'right'});
  }else if(creator){
    txt('section-label',s.section_label||'PORTFÓLIO',frame(0.04,0.037,0.73,0.036),{role:'caption',size:11,bold:true});
    txt('page-number',String(index+1).padStart(2,'0'),frame(0.89,0.037,0.07,0.036),{role:'caption',size:11,align:'right'});
    if(role==='cover'){
      heading(frame(0.043,0.14,hasPhoto?0.51:0.90,0.32),68);paragraph(frame(0.045,0.51,hasPhoto?0.48:0.9,0.18),ink,20);
      if(hasPhoto)photo('hero-portrait',0,frame(0.59,0.14,0.365,0.54),{radius:0.09,fit:'contain'});
      cards(frame(0.045,0.72,0.91,0.255),[P.primary],{entries:points.map((p,i)=>({label:labels[i]??'0'+(i+1),copy:p}))});
    }else if(role==='contents'){
      heading(frame(0.045,0.12,0.91,0.18),54);paragraph(frame(0.045,0.335,0.34,0.40),ink,20);
      const entries=outline.filter(o=>o.slide_index>index).slice(0,8),h=0.55/Math.max(1,entries.length),fill=dark?P.background:P.primary,color=paletteText(fill,P);
      entries.forEach((o,i)=>{const y=0.335+i*h;shape('agenda-row-'+i,frame(0.42,y,0.535,h-0.012),fill,{radius:0.13});txt('agenda-index-'+i,String(o.slide_index+1).padStart(2,'0'),frame(0.438,y+0.012,0.045,h-0.030),{size:14,bold:true,color});txt('agenda-title-'+i,o.title_suggestion,frame(0.50,y+0.012,0.435,h-0.030),{size:15,color});});
      if(points.length)txt('contents-detail',points.join('\n'),frame(0.045,0.78,0.34,0.14),{size:14});
    }else if(role==='process'){
      heading(frame(0.045,0.115,0.91,0.16),48);paragraph(frame(0.045,0.305,0.91,0.115),ink,16);
      const n=points.length,h=0.47/n;
      const cx=0.19,cy=0.687,rx=0.145,ry=rx*16/9;
      shape('process-semicircle',frame(cx-rx,cy-ry,rx*2,ry*2),P.primary,{shape:'ellipse'});
      shape('process-disc-mask',frame(cx-rx,cy-ry,rx,ry*2),bg,{z:2});
      shape('process-center',frame(cx-0.0525,cy-0.0934,0.105,0.1868),bg,{shape:'ellipse',stroke:P.primary,strokeWidth:3,z:4});
      txt('process-count',String(n),frame(cx-0.0275,cy-0.050,0.055,0.11),{role:'display',size:39,color:ink,align:'center'});
      points.forEach((_,i)=>{const y=0.452+i*h+h/2,x=cx+rx*Math.sqrt(Math.max(0,1-((y-cy)/ry)**2));shape('process-spoke-'+i,frame(x,y,0.395-x,0.002),ink,{z:3});shape('process-node-'+i,frame(x-0.0085,y-0.015,0.017,0.0302),P.secondary,{shape:'ellipse',z:4});});
      rows(frame(0.405,0.452,0.55,0.47),P.primary,true);
    }else if(role==='image_story'&&images.length>=2){
      heading(frame(0.045,0.115,0.91,0.17),54);paragraph(frame(0.045,0.31,0.91,0.11),ink,16);
      const chunks=[points.filter((_,i)=>i%2===0),points.filter((_,i)=>i%2===1)];
      images.slice(0,2).forEach((_,i)=>{const x=0.045+i*0.465,fill=dark?P.background:P.primary,color=paletteText(fill,P);shape('photo-story-card-'+i,frame(x,0.465,0.44,0.485),fill,{radius:0.08,stroke:color,strokeWidth:0.5});photo('photo-story-image-'+i,i,frame(x+0.009,0.478,0.422,0.255),{radius:0.06});txt('photo-story-label-'+i,labels[i]??String(i+1).padStart(2,'0'),frame(x+0.02,0.757,0.40,0.042),{size:14,color,bold:true});txt('photo-story-detail-'+i,chunks[i].join('\n'),frame(x+0.02,0.817,0.40,0.114),{size:15,color});});
    }else if(role==='mosaic'&&images.length>=2){
      heading(frame(0.045,0.13,0.91,0.17),52);paragraph(frame(0.045,0.32,0.91,0.12),ink,16);
      images.forEach((_,i)=>photo('portfolio-photo-'+i,i,frame(0.045+i*0.91/images.length,0.48,0.91/images.length-0.012,0.28),{radius:0.05}));
      txt('portfolio-detail',points.join(' · '),frame(0.045,0.81,0.91,0.12),{size:15});
    }else if(role==='comparison'||role==='evidence'){
      heading(frame(0.045,0.13,0.91,0.19),54);paragraph(frame(0.045,0.35,0.91,0.13),ink,17);
      cards(frame(0.045,0.53,0.91,0.38),[dark?P.background:P.primary],{entries:metrics??undefined,metrics:!!metrics,radius:0.07,border:true});
      if(metrics&&points.length)txt('evidence-detail',points.join(' · '),frame(0.045,0.94,0.91,0.04),{role:'caption',size:11});
    }else if(role==='closing'||role==='manifesto'){
      heading(frame(0.065,0.17,0.87,0.34),64);paragraph(frame(0.065,0.56,hasPhoto?0.52:0.87,0.16),ink,20);
      txt('closing-detail',points.join('\n'),frame(0.065,0.77,hasPhoto?0.52:0.87,0.17),{size:16});if(hasPhoto)photo('closing-photo',0,frame(0.64,0.56,0.295,0.36),{radius:0.09});
    }else if(hasPhoto){
      heading(frame(0.045,0.15,0.455,0.24),53);paragraph(frame(0.045,0.435,0.455,0.19),ink,18);
      txt('story-detail',points.join('\n\n'),frame(0.045,0.66,0.455,0.27),{size:15});photo('creator-photo',0,frame(0.555,0.15,0.40,0.73),{radius:0.08});
      if(s.image_caption)txt('photo-caption',s.image_caption,frame(0.555,0.90,0.40,0.054),{role:'caption',size:11});
    }else{
      heading(frame(0.045,0.13,0.91,0.20),55);paragraph(frame(0.045,0.38,0.39,0.40),ink,20);rows(frame(0.48,0.38,0.475,0.54),dark?P.background:P.primary,true);
    }
  }else{
    shape('section-pill',frame(0.335,0.04,0.33,0.072),P.background,{radius:0.18});txt('section-label',s.section_label||'ESTRATÉGIA & CRIAÇÃO',frame(0.357,0.058,0.286,0.037),{role:'caption',size:11,bold:true,color:onPaper,align:'center'});
    if(role==='cover'){
      shape('hero-card',frame(0.035,0.145,hasPhoto?0.58:0.93,0.535),P.background,{radius:0.24,shadow:true});
      heading(frame(0.067,0.195,hasPhoto?0.515:0.86,0.29),58,onPaper);paragraph(frame(0.067,0.523,hasPhoto?0.515:0.86,0.12),onPaper,17);
      if(hasPhoto)photo('hero-photo',0,frame(0.635,0.145,0.33,0.535),{radius:0.24});
      cards(frame(0.035,0.71,0.93,0.255),[P.background,P.primary,P.secondary],{radius:0.21,entries:points.map((p,i)=>({label:labels[i]??'0'+(i+1),copy:p}))});
    }else if(role==='contents'){
      shape('agenda-heading-card',frame(0.035,0.145,0.93,0.275),P.background,{radius:0.24});heading(frame(0.065,0.18,0.87,0.12),49,onPaper);paragraph(frame(0.065,0.317,0.87,0.078),onPaper,16);
      const entries=outline.filter(o=>o.slide_index>index).slice(0,8),nRows=Math.ceil(entries.length/2),h=(0.505-0.017*(nRows-1))/Math.max(1,nRows);
      entries.forEach((o,i)=>{const x=0.035+(i%2)*0.4775,y=0.45+Math.floor(i/2)*(h+0.017),fill=i%2?P.primary:P.background,color=paletteText(fill,P);shape('agenda-card-'+i,frame(x,y,0.4525,h),fill,{radius:0.20});txt('agenda-index-'+i,String(o.slide_index+1).padStart(2,'0'),frame(x+0.022,y+0.025,0.046,h-0.047),{role:'display',size:25,color});txt('agenda-title-'+i,o.title_suggestion,frame(x+0.091,y+0.024,0.339,h-0.044),{size:16,bold:true,color});});
    }else if(role==='editorial_split'&&!hasPhoto&&!points.length){
      shape('typographic-title-card',frame(0.035,0.145,0.44,0.795),P.primary,{radius:0.24});heading(frame(0.070,0.23,0.37,0.56),65,onAccent);
      shape('typographic-body-card',frame(0.495,0.145,0.47,0.795),P.background,{radius:0.24});paragraph(frame(0.53,0.27,0.40,0.54),onPaper,25);
    }else if(role==='process'||role==='comparison'||role==='evidence'||role==='checklist'){
      shape('overview-card',frame(0.035,0.145,0.93,0.355),P.background,{radius:0.24});heading(frame(0.065,0.185,0.87,0.17),49,onPaper);paragraph(frame(0.065,0.382,0.87,0.09),onPaper,16);
      cards(frame(0.035,0.54,0.93,0.40),[P.background,P.primary,P.secondary],{radius:0.22,entries:metrics??undefined,metrics:!!metrics});
      if(metrics&&points.length)txt('evidence-detail',points.join(' · '),frame(0.045,0.95,0.91,0.035),{role:'caption',size:10.5});
    }else if(role==='mosaic'&&images.length>=2){
      shape('gallery-title-card',frame(0.035,0.145,0.93,0.26),P.background,{radius:0.22});heading(frame(0.065,0.18,0.87,0.18),49,onPaper);
      images.forEach((_,i)=>photo('gallery-photo-'+i,i,frame(0.035+i*0.93/images.length,0.435,0.93/images.length-0.015,0.29),{radius:0.18}));
      shape('gallery-copy-card',frame(0.035,0.755,0.93,0.19),P.background,{radius:0.18});paragraph(frame(0.06,0.78,0.44,0.14),onPaper,15);txt('gallery-detail',points.join(' · '),frame(0.54,0.78,0.40,0.14),{size:14,color:onPaper});
    }else if(role==='closing'||role==='manifesto'){
      shape('statement-card',frame(0.035,0.15,hasPhoto?0.60:0.93,0.79),P.background,{radius:0.24});heading(frame(0.072,0.21,hasPhoto?0.525:0.855,0.33),62,onPaper);paragraph(frame(0.072,0.59,hasPhoto?0.525:0.855,0.14),onPaper,20);txt('statement-detail',points.join('\n'),frame(0.072,0.78,hasPhoto?0.525:0.855,0.11),{size:16,color:onPaper});
      if(hasPhoto)photo('statement-photo',0,frame(0.655,0.15,0.31,0.79),{radius:0.24});
    }else{
      if(hasPhoto)photo('story-photo',0,frame(0.035,0.145,0.355,0.795),{radius:0.24});
      const x=hasPhoto?0.415:0.035,w=hasPhoto?0.55:0.93;shape('story-card',frame(x,0.145,w,0.795),P.background,{radius:0.24});heading(frame(x+0.03,0.195,w-0.06,0.225),52,onPaper);paragraph(frame(x+0.03,0.463,w-0.06,0.17),onPaper,18);txt('story-detail',points.join('\n\n'),frame(x+0.03,0.68,w-0.06,0.20),{size:16,color:onPaper});
    }
    txt('page-number',String(index+1).padStart(2,'0'),frame(0.90,0.06,0.05,0.035),{role:'caption',size:10.5,align:'right'});
  }
  }catch(error){
    if(!String(error.message).startsWith('Slot insuficiente'))throw error;
    elements.splice(0);
    const panel=creator?bg:P.background,panelInk=paletteText(panel,P);
    if(!brutal&&!creator)shape('expanded-story-card',frame(0.02,0.025,0.96,0.95),panel,{radius:0.24});
    if(brutal)shape('expanded-editorial-frame',frame(0.02,0.025,0.96,0.95),bg,{transparency:100,stroke:ink,strokeWidth:0.7});
    heading(frame(0.045,0.055,0.91,0.18),47,brutal?ink:panelInk);
    txt('slide-intro',[s.body_copy,...(metrics??[]).map(m=>m.label+' — '+m.copy)].join('\n'),frame(0.045,0.265,0.91,0.175),{size:16,color:brutal?ink:panelInk});
    points.forEach((p,i)=>{
      const x=0.045+(i%2)*0.47,y=0.455+Math.floor(i/2)*0.26,fill=i%2?P.secondary:P.primary,color=paletteText(fill,P);
      shape('expanded-point-card-'+i,frame(x,y,0.44,0.24),fill,{radius:brutal?0:creator?0.10:0.18});
      txt('expanded-label-'+i,labels[i]??String(i+1).padStart(2,'0'),frame(x+0.016,y+0.016,0.408,0.042),{role:'caption',size:14,bold:true,color});
      txt('expanded-copy-'+i,p,frame(x+0.016,y+0.081,0.408,0.14),{size:14,color});
    });
    layout=family+'_expanded_copy';
    audit.warnings.push({slide:index,message:'Copy extensa: recomposta integralmente em módulos maiores da mesma linguagem visual.'});
  }
  const renderedPhotos=elements.filter(e=>e.type==='image');
  audit.layouts.push({slide:index,role,layout,photo_count:renderedPhotos.length});
  images.filter(m=>renderedPhotos.some(e=>m.kind==='pexels'?e.pexels_photo_id===Number(m.asset.id):e.storage_key===m.asset.storage_key)).forEach(m=>audit.photos.push({slide:index,source:m.kind,id:m.asset.id??m.asset.asset_id,alt:m.asset.alt??m.asset.alt_text}));
  return {slide_index:index,layout_type:'freeform',title,background_color:bg,elements,speaker_notes:s.speaker_notes,render_metadata:{reference_family:family,layout,source_role:role}};
});
return [{json:{presentation_spec:{presentation:{title:plan.presentation_title},slides},slides,design_audit:audit}}];
