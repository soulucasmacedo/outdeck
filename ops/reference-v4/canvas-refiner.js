// A separate refinement stage verifies the generated canvas, rather than asking another LLM to draw it.
const result=$input.first().json;
const brief=$('Normalizar Briefing').item.json;
const slides=result.slides;
if(!Array.isArray(slides) || slides.length!==brief.slide_count) throw new Error('Canvas sem todos os slides.');
const flatten=s=>String(s??'').replace(/\s+/g,' ').trim();
const luminance=hex=>[0,2,4].map(i=>parseInt(hex.replace('#','').slice(i,i+2),16)/255).reduce((n,c,i)=>n+(c<=0.04045?c/12.92:((c+0.055)/1.055)**2.4)*[0.2126,0.7152,0.0722][i],0);
const contrast=(a,b)=>{const x=luminance(a),y=luminance(b);return (Math.max(x,y)+0.05)/(Math.min(x,y)+0.05);};
let adjusted=0;
for(const slide of slides){
  if(slide.elements.length>65) throw new Error('Canvas passou do orçamento de 65 elementos por slide.');
  const title=slide.elements.find(e=>e.id==='slide-title');
  if(!title || flatten(title.text)!==flatten(slide.title)) throw new Error('Título foi cortado ou ausente no slide '+slide.slide_index);
  const ids=new Set();
  for(const e of slide.elements){
    if(ids.has(e.id)) throw new Error('ID de elemento duplicado: '+e.id);ids.add(e.id);
    const f=e.frame;
    if(!f || !Object.values(f).every(Number.isFinite) || f.x<0 || f.y<0 || f.width<=0 || f.height<=0 || f.x+f.width>1.001 || f.y+f.height>1.001) throw new Error('Frame inválido: '+e.id);
    if(e.type==='image' && !['cover','contain'].includes(e.fit)) throw new Error('Imagem precisa preservar proporção.');
    if(e.type==='texture' && (e.fit!=='tile' || !e.tile_width_in)) throw new Error('Textura deve repetir em escala física.');
    if(e.type!=='text') continue;
    let bg=e.fill_color??slide.background_color;
    if(!e.fill_color){
      const underlying=slide.elements.filter(a=>a.type==='shape' && a.style.z_index<e.style.z_index && a.fill_transparency===0 && a.frame.x<=f.x && a.frame.y<=f.y && a.frame.x+a.frame.width>=f.x+f.width-0.001 && a.frame.y+a.frame.height>=f.y+f.height-0.001).sort((a,b)=>b.style.z_index-a.style.z_index)[0];
      if(underlying) bg=underlying.fill_color;
    }
    if(contrast(e.color,bg)<4.5){e.color=contrast('000000',bg)>contrast('FFFFFF',bg)?'000000':'FFFFFF';adjusted++;}
    if(contrast(e.color,bg)<4.5)throw new Error('Contraste insuficiente após refinamento: '+e.id);
  }
  // Text boxes must never overlap other text boxes. Photo/callout layering remains intentional.
  const texts=slide.elements.filter(e=>e.type==='text');
  for(let i=0;i<texts.length;i++)for(let j=i+1;j<texts.length;j++){
    const a=texts[i].frame,b=texts[j].frame;
    const w=Math.min(a.x+a.width,b.x+b.width)-Math.max(a.x,b.x),h=Math.min(a.y+a.height,b.y+b.height)-Math.max(a.y,b.y);
    if(w>0.002 && h>0.002) throw new Error('Textos sobrepostos: '+texts[i].id+' / '+texts[j].id+' no slide '+slide.slide_index);
  }
}
const photoIds=new Set(slides.flatMap(s=>s.elements.filter(e=>e.type==='image' && e.pexels_photo_id).map(e=>e.pexels_photo_id)));
if(photoIds.size>6)throw new Error('Orçamento de fotos violado.');
result.design_audit.canvas={checked_slides:slides.length,adjusted_contrast:adjusted,distinct_photos:photoIds.size,text_overlap:'passed',bounds:'passed',titles:'complete'};
return [{json:result}];
