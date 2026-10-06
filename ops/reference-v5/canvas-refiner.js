const result=$input.first().json,brief=$('Resolver direção visual').first(0,0).json;
const slides=result.slides,P=brief.brand_palette;
if(!Array.isArray(slides)||slides.length!==brief.slide_count)throw new Error('Canvas incompleto.');
const flat=s=>String(s??'').replace(/\s+/g,' ').trim();
const contains=(a,b)=>a.x<=b.x+0.001&&a.y<=b.y+0.001&&a.x+a.width>=b.x+b.width-0.001&&a.y+a.height>=b.y+b.height-0.001;
const blend=(foreground,background,alpha)=>[0,2,4].map(i=>Math.round(parseInt(foreground.slice(i,i+2),16)*alpha+parseInt(background.slice(i,i+2),16)*(1-alpha)).toString(16).padStart(2,'0')).join('').toUpperCase();
let adjusted=0,replacedLegacy=0,neutralText=0;
const brandColors=new Set(Object.values(P));
const hierarchy=brief.design_direction?.color_hierarchy,hierarchySlides=[];
for(const slide of slides){
  const distribution=applyColorHierarchy(slide,P,hierarchy);
  distribution.adjusted_surfaces+=(result.design_audit?.color_hierarchy?.slides?.find(previous=>previous.slide===slide.slide_index)?.adjusted_surfaces??0);
  hierarchySlides.push({slide:slide.slide_index,...distribution});
  if(slide.elements.length>65)throw new Error('Limite de elementos excedido.');
  const title=slide.elements.find(e=>e.id==='slide-title');
  if(!title||flat(title.text)!==flat(slide.title))throw new Error('Título incompleto no slide '+slide.slide_index);
  const ids=new Set();
  for(const e of slide.elements){
    if(ids.has(e.id))throw new Error('ID duplicado: '+e.id);ids.add(e.id);
    const f=e.frame;
    if(!f||![f.x,f.y,f.width,f.height].every(Number.isFinite)||f.x<0||f.y<0||f.width<=0||f.height<=0||f.x+f.width>1.001||f.y+f.height>1.001)throw new Error('Frame inválido: '+e.id);
    if(e.type==='image'&&!['cover','contain'].includes(e.fit))throw new Error('Foto sem preservação de proporção.');
    if(e.type==='texture'&&(e.fit!=='tile'||!e.tile_width_in))throw new Error('Pattern sem repetição em escala física.');
    if(e.type!=='text')continue;
    let background=slide.background_color;
    const layers=slide.elements.filter(a=>a.type==='shape'&&(a.style?.z_index??0)<(e.style?.z_index??0)&&contains(a.frame,f)&&a.fill_color).sort((a,b)=>(a.style?.z_index??0)-(b.style?.z_index??0));
    for(const layer of layers)background=blend(layer.fill_color,background,(1-(layer.fill_transparency??0)/100)*(layer.style?.opacity??1));
    if(e.fill_color)background=blend(e.fill_color,background,1-(e.fill_transparency??0)/100);
    const previous=e.color;
    if(!brandColors.has(previous)||paletteContrast(previous,background)<4.5)e.color=paletteText(background,P,previous);
    if(e.color!==previous){adjusted++;if(!brandColors.has(previous))replacedLegacy++;}
    if(!brandColors.has(e.color))neutralText++;
    if(paletteContrast(e.color,background)<4.5)throw new Error('Contraste insuficiente: '+e.id);
  }
  const texts=slide.elements.filter(e=>e.type==='text');
  for(let i=0;i<texts.length;i++)for(let j=i+1;j<texts.length;j++){
    const a=texts[i].frame,b=texts[j].frame,w=Math.min(a.x+a.width,b.x+b.width)-Math.max(a.x,b.x),h=Math.min(a.y+a.height,b.y+b.height)-Math.max(a.y,b.y);
    if(w>0.002&&h>0.002)throw new Error('Textos sobrepostos: '+texts[i].id+' / '+texts[j].id+' no slide '+slide.slide_index);
  }
}
const photoIds=new Set(slides.flatMap(s=>s.elements.filter(e=>e.type==='image'&&e.pexels_photo_id).map(e=>e.pexels_photo_id)));
if(photoIds.size>6)throw new Error('Orçamento de fotos excedido.');
result.design_audit??={};
result.design_audit.palette={...P};
if(hierarchy)result.design_audit.color_hierarchy={...hierarchy,slides:hierarchySlides,area_method:'conservative solid panel budget; overlaps are not subtracted'};
const previousAudit=result.design_audit.canvas;
result.design_audit.canvas={checked_slides:slides.length,adjusted_contrast:adjusted+(previousAudit?.adjusted_contrast??0),replaced_legacy_colors:replacedLegacy+(previousAudit?.replaced_legacy_colors??0),neutral_text_elements:neutralText,neutral_text_reason:neutralText?'Nenhuma cor da paleta atende ao contraste mínimo em alguns fundos.':null,distinct_photos:photoIds.size,text_overlap:'passed',bounds:'passed',titles:'complete',palette:'user',contrast_stage:'after_asset_validation'};
result.presentation_spec.slides=slides;
return [{json:result}];
