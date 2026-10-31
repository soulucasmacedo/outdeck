import { ChevronLeft, ChevronRight, Plus } from 'lucide-react';
import { StudioStore, useStudio } from './store';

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
      {deck.slides.map((slide, index) => {
        const active = selection?.slide === index;
        return (
          <div key={slide.id} className={`studio-strip-item${active ? ' active' : ''}`}>
            <button className="studio-strip-card" onClick={() => store.select({ slide: index, elementId: null }, true)}
              style={{ background: `#${slide.background_color ?? deck.theme.background_color ?? 'FFFFFF'}` }} aria-current={active}>
              <b>{String(index + 1).padStart(2, '0')}</b><span>{slide.title || 'Sem título'}</span>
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
