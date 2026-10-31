import { ChevronLeft, ChevronRight, Plus } from 'lucide-react';
import { StudioStore, useStudio } from './store';

function chartValues(value: unknown): number[] {
  if (!Array.isArray(value)) return [];
  const values = value[0]?.values;
  return Array.isArray(values) ? values.filter((item: unknown): item is number => typeof item === 'number' && Number.isFinite(item)) : [];
}

export default function SlideStrip({ store }: { store: StudioStore }) {
  const deck = useStudio(store, (s) => s.deck);
  const selection = useStudio(store, (s) => s.selection);
  if (!deck) return <nav className="studio-strip" />;
  const move = (index: number, to: number) => {
    store.dispatch([{ type: 'slide.move', args: { slide_id: deck.slides[index].id, to_index: to } }], 'Reordenar slides');
    store.select({ slide: to, elementId: null });
  };
  return (
    <nav className="studio-strip" aria-label="Slides">
      <div className="studio-strip-label"><span>ROTEIRO</span><strong>{deck.slides.length}<small> slides</small></strong></div>
      {deck.slides.map((slide, index) => {
        const active = selection?.slide === index;
        return (
          <div key={slide.id} className={`studio-strip-item${active ? ' active' : ''}`}>
            <button className="studio-strip-card" onClick={() => store.select({ slide: index, elementId: null }, true)}
              aria-label={`Slide ${index + 1}: ${slide.title || 'Sem título'}`} aria-current={active}>
              <span className="studio-thumb-art" aria-hidden="true" style={{ background: `#${slide.background_color ?? deck.theme.background_color ?? 'FFFFFF'}` }}>
                {slide.elements.slice(0,30).map((element) => {
                  const frame = { left:`${element.frame.x/deck.size.w*100}%`,top:`${element.frame.y/deck.size.h*100}%`,width:`${element.frame.w/deck.size.w*100}%`,height:`${element.frame.h/deck.size.h*100}%`,transform:`rotate(${element.style.rotation || 0}deg)`,opacity:element.style.opacity };
                  if(element.type === 'text') return <span key={element.id} className="studio-thumb-text" style={{...frame,color:`#${element.color}`,fontSize:Math.max(2.5,element.font_size*0.135),fontWeight:element.bold ? 700 : 400,fontFamily:element.font_face || String(deck.theme.font_body || 'Manrope'),textAlign:element.align}}>{element.text}</span>;
                  if(element.type === 'shape') return <span key={element.id} className="studio-thumb-shape" style={{...frame,background:`#${element.fill_color || 'E6E6E6'}`,borderRadius:element.shape === 'ellipse' ? '50%' : element.shape === 'round_rect' ? 3 : 0}}/>;
                  if(element.type === 'chart') { const values=chartValues(element.series);const max=Math.max(1,...values);return <span key={element.id} className="studio-thumb-chart" style={frame}>{values.slice(0,12).map((value,i)=><i key={i} style={{height:`${Math.max(4,value/max*86)}%`,background:`#${deck.theme.primary_color || '5D6943'}`}}/>)}</span>; }
                  return <span key={element.id} className="studio-thumb-visual" style={frame}/>;
                })}
              </span>
              <span className="studio-thumb-caption"><b>{String(index + 1).padStart(2, '0')}</b><span>{slide.title || 'Sem título'}</span></span>
            </button>
            {active && (
              <div className="studio-strip-move">
                <button disabled={index === 0} onClick={() => move(index, index - 1)} aria-label="Mover para a esquerda"><ChevronLeft size={14} /></button>
                <button disabled={index === deck.slides.length - 1} onClick={() => move(index, index + 1)} aria-label="Mover para a direita"><ChevronRight size={14} /></button>
              </div>
            )}
          </div>
        );
      })}
      <button className="studio-strip-add" onClick={() => {
        const at = selection ? selection.slide + 1 : deck.slides.length;
        store.dispatch([{ type: 'slide.add', args: { index: at, slide: { title: 'Novo slide', elements: [] } } }], 'Novo slide');
        store.select({ slide: at, elementId: null }, true);
      }} aria-label="Adicionar slide"><Plus size={16} /></button>
    </nav>
  );
}
