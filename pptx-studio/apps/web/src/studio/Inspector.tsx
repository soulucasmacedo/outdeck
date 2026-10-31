import { useEffect, useRef, useState } from 'react';
import { AlignCenter, AlignLeft, AlignRight, ArrowDownToLine, ArrowUpToLine, Bold, Copy, Lock, MousePointer2, Plus, SlidersHorizontal, Trash2, Unlock, X } from 'lucide-react';
import type { Command, Deck, DeckElement, Slide } from '@outdeck/deck-model';
import { StudioStore, useStudio } from './store';

const FONT_FAMILIES = ['Anton', 'Barlow Condensed', 'DM Serif Display', 'Manrope', 'Montserrat', 'Poppins'];
const TYPE_LABELS: Record<string, string> = {
  text: 'Texto', shape: 'Forma', image: 'Imagem', texture: 'Textura', svg_asset: 'Ícone', chart: 'Gráfico', d3_visual: 'Visual de dados', three_scene: 'Cena 3D',
};

function palette(deck: Deck): string[] {
  const colors = [
    ...Object.values((deck.theme.brand_palette as Record<string, string>) ?? {}),
    ...Object.values(((deck.design_direction as any)?.color_hierarchy?.roles as Record<string, string>) ?? {}),
    String(deck.theme.primary_color ?? ''), String(deck.theme.secondary_color ?? ''), String(deck.theme.accent_color ?? ''),
    'FFFFFF', '000000',
  ];
  return [...new Set(colors.map((c) => c.replace('#', '').toUpperCase()).filter((c) => /^[0-9A-F]{6}$/.test(c)))];
}

/** Text/number input that commits on blur or Enter, so typing does not create one edit per key. */
function Field({ label, value, onCommit, type = 'text', step }: { label: string; value: string | number; onCommit: (value: string) => void; type?: string; step?: number }) {
  const [draft, setDraft] = useState(String(value));
  useEffect(() => setDraft(String(value)), [value]);
  const commit = () => { if (draft !== String(value)) onCommit(draft); };
  return (
    <label className="studio-field"><span>{label}</span>
      <input type={type} step={step} value={draft} onChange={(e) => setDraft(e.target.value)} onBlur={commit}
        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); commit(); (e.target as HTMLInputElement).blur(); } }} />
    </label>
  );
}

function Swatches({ deck, value, onPick, label }: { deck: Deck; value?: string; onPick: (hex: string) => void; label: string }) {
  return (
    <div className="studio-field"><span>{label}</span>
      <div className="studio-swatches">
        {palette(deck).map((hex) => (
          <button key={hex} className={value?.toUpperCase() === hex ? 'active' : ''} style={{ background: `#${hex}` }} title={`#${hex}`} aria-label={`Cor #${hex}`} onClick={() => onPick(hex)} />
        ))}
        <input aria-label={`${label} (hex)`} type="color" value={`#${(value ?? '000000').slice(0, 6)}`} onChange={(e) => onPick(e.target.value.slice(1).toUpperCase())} />
      </div>
    </div>
  );
}

function ElementInspector({ store, deck, slide, slideIndex, element }: { store: StudioStore; deck: Deck; slide: Slide; slideIndex: number; element: DeckElement }) {
  const editTextRequest = useStudio(store, (s) => s.editTextRequest);
  const textRef = useRef<HTMLTextAreaElement>(null);
  const [text, setText] = useState(element.type === 'text' ? element.text : '');
  useEffect(() => { if (element.type === 'text') setText(element.text); }, [element]);
  useEffect(() => { if (editTextRequest) { textRef.current?.focus(); textRef.current?.select(); } }, [editTextRequest]);

  const run = (commands: Command[], summary: string) => store.dispatch(commands, summary);
  const update = (patch: Record<string, unknown>, summary: string) =>
    run([{ type: 'element.update', args: { slide_id: slide.id, element_id: element.id, patch } }], summary);
  const pct = (value: number, total: number) => Math.round((value / total) * 1000) / 10;
  const setFrame = (key: 'x' | 'y' | 'w' | 'h', raw: string) => {
    const value = Number(raw.replace(',', '.'));
    if (!Number.isFinite(value)) return;
    const total = key === 'x' || key === 'w' ? deck.size.w : deck.size.h;
    update({ frame: { ...element.frame, [key]: Math.round((value / 100) * total) } }, 'Ajustar posição');
  };
  const locked = Boolean(element.locked);

  return (
    <div className="studio-inspector-body">
      <div className="studio-inspector-title">
        <strong>{TYPE_LABELS[element.type] ?? element.type}</strong>
        {element.user_edited && <span className="tag" title="O agente preserva elementos ajustados à mão">ajustado à mão</span>}
      </div>
      {locked && <p className="studio-hint">Elemento travado: nem você nem o agente podem movê-lo até destravar.</p>}

      {element.type === 'text' && (
        <>
          <h3 className="studio-section-label">Conteúdo e tipografia</h3>
          <label className="studio-field"><span>Texto</span>
            <textarea ref={textRef} rows={5} value={text} disabled={locked} onChange={(e) => setText(e.target.value)}
              onBlur={() => { if (text !== element.text) run([{ type: 'text.set', args: { slide_id: slide.id, element_id: element.id, text } }], 'Editar texto'); }}
              onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) (e.target as HTMLTextAreaElement).blur(); }} />
          </label>
          <label className="studio-field"><span>Fonte</span>
            <select value={element.font_face ?? ''} disabled={locked} onChange={(e) => update({ font_face: e.target.value || null }, 'Trocar fonte')}>
              <option value="">Do tema ({element.font_role ?? 'body'})</option>
              {FONT_FAMILIES.map((family) => <option key={family} value={family}>{family}</option>)}
            </select>
          </label>
          <div className="studio-row">
            <Field label="Tamanho (pt)" type="number" step={0.5} value={Math.round(element.font_size * 10) / 10} onCommit={(v) => update({ font_size: Number(v) }, 'Tamanho do texto')} />
            <div className="studio-field"><span>Estilo</span>
              <div className="studio-toggle-row">
                <button className={element.bold ? 'active' : ''} disabled={locked} onClick={() => update({ bold: !element.bold }, 'Negrito')} aria-label="Negrito"><Bold size={15} /></button>
                {(['left', 'center', 'right'] as const).map((align) => {
                  const Icon = align === 'left' ? AlignLeft : align === 'center' ? AlignCenter : AlignRight;
                  return <button key={align} className={element.align === align ? 'active' : ''} disabled={locked} onClick={() => update({ align }, 'Alinhamento')} aria-label={`Alinhar ${align}`}><Icon size={15} /></button>;
                })}
              </div>
            </div>
          </div>
          <Swatches deck={deck} label="Cor do texto" value={element.color} onPick={(color) => update({ color }, 'Cor do texto')} />
        </>
      )}

      {element.type === 'shape' && (
        <>
          <Swatches deck={deck} label="Preenchimento" value={element.fill_color} onPick={(fill_color) => update({ fill_color }, 'Cor da forma')} />
          <Field label="Transparência (%)" type="number" value={element.fill_transparency ?? 0} onCommit={(v) => update({ fill_transparency: Math.max(0, Math.min(100, Number(v))) }, 'Transparência')} />
        </>
      )}

      {(element.type === 'image' || element.type === 'texture') && <p className="studio-hint">Para trocar a foto, peça ao agente ou use a busca de imagens na criação.</p>}
      {element.type === 'chart' && <p className="studio-hint">O gráfico usa os dados do documento. Peça ao agente para ajustar valores, categorias ou acabamento.</p>}
      {['d3_visual', 'three_scene'].includes(element.type) && <p className="studio-hint">Este visual aparece no PPTX e no PDF; no canvas ele é mostrado como área reservada por enquanto.</p>}

      <h3 className="studio-section-label">Posição e dimensões</h3>
      <div className="studio-grid4">
        <Field label="X %" value={pct(element.frame.x, deck.size.w)} onCommit={(v) => setFrame('x', v)} />
        <Field label="Y %" value={pct(element.frame.y, deck.size.h)} onCommit={(v) => setFrame('y', v)} />
        <Field label="L %" value={pct(element.frame.w, deck.size.w)} onCommit={(v) => setFrame('w', v)} />
        <Field label="A %" value={pct(element.frame.h, deck.size.h)} onCommit={(v) => setFrame('h', v)} />
      </div>
      <div className="studio-row">
        <Field label="Rotação (°)" type="number" value={element.style.rotation} onCommit={(v) => update({ style: { rotation: Number(v) || 0 } }, 'Rotação')} />
        <Field label="Opacidade (%)" type="number" value={Math.round(element.style.opacity * 100)} onCommit={(v) => update({ style: { opacity: Math.max(0, Math.min(100, Number(v))) / 100 } }, 'Opacidade')} />
      </div>
      <h3 className="studio-section-label">Organização</h3>
      <div className="studio-actions">
        <button onClick={() => run([{ type: 'element.reorder', args: { slide_id: slide.id, element_id: element.id, to: 'front' } }], 'Trazer para frente')} title="Trazer para frente"><ArrowUpToLine size={15} />Frente</button>
        <button onClick={() => run([{ type: 'element.reorder', args: { slide_id: slide.id, element_id: element.id, to: 'back' } }], 'Enviar para trás')} title="Enviar para trás"><ArrowDownToLine size={15} />Trás</button>
        <button onClick={() => update({ locked: !locked }, locked ? 'Destravar' : 'Travar')}>{locked ? <Unlock size={15} /> : <Lock size={15} />}{locked ? 'Destravar' : 'Travar'}</button>
        <button className="danger" disabled={locked} onClick={() => { run([{ type: 'element.delete', args: { slide_id: slide.id, element_id: element.id } }], 'Apagar elemento'); store.select({ slide: slideIndex, elementId: null }); }}><Trash2 size={15} />Apagar</button>
      </div>
    </div>
  );
}

function SlideInspector({ store, deck, slide, slideIndex }: { store: StudioStore; deck: Deck; slide: Slide; slideIndex: number }) {
  const run = (commands: Command[], summary: string) => store.dispatch(commands, summary);
  const update = (patch: Record<string, unknown>, summary: string) => run([{ type: 'slide.update', args: { slide_id: slide.id, patch } }], summary);
  const [notes, setNotes] = useState(slide.speaker_notes);
  useEffect(() => setNotes(slide.speaker_notes), [slide]);
  return (
    <div className="studio-inspector-body">
      <div className="studio-inspector-title"><strong>Slide {slideIndex + 1}</strong><span>{slide.elements.length} elementos</span></div>
      <Field label="Título (referência)" value={slide.title} onCommit={(title) => update({ title }, 'Título do slide')} />
      <h3 className="studio-section-label">Aparência</h3>
      <Swatches deck={deck} label="Fundo" value={slide.background_color} onPick={(background_color) => update({ background_color }, 'Fundo do slide')} />
      <h3 className="studio-section-label">Apresentação</h3>
      <label className="studio-field"><span>Notas do apresentador</span>
        <textarea rows={4} value={notes} onChange={(e) => setNotes(e.target.value)} onBlur={() => { if (notes !== slide.speaker_notes) update({ speaker_notes: notes }, 'Notas do slide'); }} />
      </label>
      <h3 className="studio-section-label">Organizar slide</h3>
      <div className="studio-actions">
        <button onClick={() => run([{ type: 'slide.duplicate', args: { slide_id: slide.id } }], 'Duplicar slide')}><Copy size={15} />Duplicar</button>
        <button onClick={() => { run([{ type: 'slide.add', args: { index: slideIndex + 1, slide: { title: 'Novo slide', elements: [] } } }], 'Novo slide'); store.select({ slide: slideIndex + 1, elementId: null }, true); }}><Plus size={15} />Slide vazio</button>
        <button className="danger" disabled={deck.slides.length < 2} onClick={() => { run([{ type: 'slide.delete', args: { slide_id: slide.id } }], 'Apagar slide'); store.select(null); }}><Trash2 size={15} />Apagar</button>
      </div>
    </div>
  );
}

export default function Inspector({ store, onClose }: { store: StudioStore; onClose?: () => void }) {
  const deck = useStudio(store, (s) => s.deck);
  const selection = useStudio(store, (s) => s.selection);
  const slide = deck && selection ? deck.slides[selection.slide] : undefined;
  const element = slide && selection?.elementId ? slide.elements.find((e) => e.id === selection.elementId) : undefined;
  return (
    <aside className="studio-inspector" aria-label="Propriedades">
      <header className="studio-inspector-header"><div><span>AJUSTE FINO</span><h2>Propriedades</h2></div>{onClose ? <button className="studio-panel-close" onClick={onClose} aria-label="Ocultar propriedades" title="Ocultar propriedades"><X size={17}/></button> : <SlidersHorizontal size={19}/>}</header>
      {element && slide && deck ? <ElementInspector store={store} deck={deck} slide={slide} slideIndex={selection!.slide} element={element} />
        : slide && deck ? <SlideInspector store={store} deck={deck} slide={slide} slideIndex={selection!.slide} />
          : <div className="studio-inspector-empty"><span><MousePointer2 size={27} strokeWidth={1.3}/></span><h3>Cada detalhe conta.</h3><p>Selecione um slide ou elemento para ajustar cores, tipografia e composição.</p><div><kbd>⌘ / Ctrl</kbd> + <kbd>Z</kbd><small>desfazer uma alteração</small></div></div>}
    </aside>
  );
}
