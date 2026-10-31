import { useEffect, useRef, useState } from 'react';
import { Focus, Hand, Maximize2, Minus, Plus } from 'lucide-react';
import { toEngineScene } from '@outdeck/deck-model';
import type { ChartPreviewRequest, Frame } from '@outdeck/deck-model';
import { BACKGROUND_ELEMENT, OutdeckEngine } from '@outdeck/engine';
import type { EngineScene } from '@outdeck/engine';
import { apiBase, getApiToken } from '../api';
import { StudioStore, useStudio } from './store';

type Drag = {
  slide: number; index: number; elementId: string; mode: 'move' | 'resize'; handle: number;
  start: [number, number]; frame: Frame; current: Frame; moved: boolean;
};

const MIN_SIZE = 60000; // EMU (~0.17 cm)
const SNAP = 0.012; // fraction of the slide width/height
const HANDLE_CURSORS = ['nwse-resize', 'ns-resize', 'nesw-resize', 'ew-resize', 'nwse-resize', 'ns-resize', 'nesw-resize', 'ew-resize'];

/** Snaps an edge/center coordinate to the slide edges and center. */
function snap(value: number, size: number, total: number): number {
  const threshold = total * SNAP;
  for (const target of [0, total / 2 - size / 2, total - size]) if (Math.abs(value - target) < threshold) return target;
  return value;
}

function resizeFrame(frame: Frame, handle: number, dx: number, dy: number): Frame {
  let { x, y, w, h } = frame;
  if ([0, 6, 7].includes(handle)) { x += dx; w -= dx; }
  if ([2, 3, 4].includes(handle)) w += dx;
  if ([0, 1, 2].includes(handle)) { y += dy; h -= dy; }
  if ([4, 5, 6].includes(handle)) h += dy;
  if (w < MIN_SIZE) { if ([0, 6, 7].includes(handle)) x -= MIN_SIZE - w; w = MIN_SIZE; }
  if (h < MIN_SIZE) { if ([0, 1, 2].includes(handle)) y -= MIN_SIZE - h; h = MIN_SIZE; }
  return { x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h) };
}

async function authorizedBlob(path: string): Promise<Blob> {
  const response = await fetch(`${apiBase}${path}`, { headers: { Authorization: `Bearer ${getApiToken()}` } });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.blob();
}

/** SVG blobs cannot go straight to createImageBitmap everywhere; rasterize through an <img>. */
async function svgBitmap(blob: Blob): Promise<ImageBitmap> {
  const url = URL.createObjectURL(blob);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = 512; canvas.height = 512;
    canvas.getContext('2d')!.drawImage(image, 0, 0, 512, 512);
    return await createImageBitmap(canvas, { premultiplyAlpha: 'premultiply' });
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function chartBitmap(request: ChartPreviewRequest): Promise<ImageBitmap> {
  const response = await fetch(`${apiBase}/design/chart`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${getApiToken()}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(request),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return createImageBitmap(await response.blob(), { premultiplyAlpha: 'premultiply' });
}

async function loadTexture(key: string, chart?: ChartPreviewRequest): Promise<ImageBitmap> {
  if (key.startsWith('chart:')) {
    if (!chart) throw new Error('Gráfico sem dados.');
    return chartBitmap(chart);
  }
  if (key.startsWith('svg:')) {
    // svg:<library>:<name>:<variant>:<color>:<secondary> (asset ids carry their own ':')
    const [, library, name, variant, color, secondary] = key.split(':');
    const assetId = `${library}:${name}`;
    const qs = new URLSearchParams({ asset_id: assetId, variant, color, secondary });
    return svgBitmap(await authorizedBlob(`/design/svg?${qs}`));
  }
  const assetId = key.replace(/^assets\//, '').replace(/\.[a-z]+$/i, '');
  return createImageBitmap(await authorizedBlob(`/media/assets/${assetId}`), { premultiplyAlpha: 'premultiply' });
}

export default function Canvas({ store }: { store: StudioStore }) {
  const deck = useStudio(store, (s) => s.deck);
  const selection = useStudio(store, (s) => s.selection);
  const focusRequest = useStudio(store, (s) => s.focusRequest);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const engineRef = useRef<OutdeckEngine | null>(null);
  const textures = useRef(new Map<string, number>());
  const pending = useRef(new Set<string>());
  const failed = useRef(new Set<string>());
  const drag = useRef<Drag | null>(null);
  const [ready, setReady] = useState(false);
  const [engineError, setEngineError] = useState('');
  const [assetError, setAssetError] = useState('');
  const [texturesVersion, setTexturesVersion] = useState(0);
  const [cursor, setCursor] = useState('default');

  useEffect(() => {
    const canvas = canvasRef.current!;
    let engine: OutdeckEngine | null = null;
    let cancelled = false;
    OutdeckEngine.create(canvas, '/engine/outdeck_engine.wasm?v=workspace-2', '/fonts/')
      .then((created) => { if (cancelled) { created.destroy(); return; } engine = created; engineRef.current = created; setReady(true); })
      .catch((err) => setEngineError(err instanceof Error ? err.message : 'O canvas não pôde ser iniciado.'));
    const observer = new ResizeObserver(() => {
      if (!engine || canvas.clientWidth < 1 || canvas.clientHeight < 1) return;
      engine.resize();
      const current = store.getState().selection;
      if (current) engine.focusSlide(current.slide); else engine.fitAll();
      engine.render();
    });
    observer.observe(canvas);
    return () => { cancelled = true; observer.disconnect(); engine?.destroy(); engineRef.current = null; };
  }, []);

  // Scene: rebuilt from the deck; textures are loaded lazily and trigger a rebuild when ready.
  useEffect(() => {
    const engine = engineRef.current;
    if (!ready || !engine || !deck) return;
    const { scene, missing, charts } = toEngineScene(deck, (key) => textures.current.get(key));
    try { engine.setScene(scene as unknown as EngineScene); } catch (err) { setEngineError(err instanceof Error ? err.message : String(err)); return; }
    for (const key of missing) {
      if (pending.current.has(key) || failed.current.has(key)) continue;
      pending.current.add(key);
      loadTexture(key, charts[key]).then((bitmap) => {
        if (engineRef.current !== engine) { bitmap.close(); return; }
        const id = textures.current.size + 1;
        engine.setImage(id, bitmap);
        bitmap.close();
        textures.current.set(key, id);
        setTexturesVersion((v) => v + 1);
      }).catch(() => { failed.current.add(key); setAssetError('Não foi possível carregar um visual. Tente novamente.'); }).finally(() => pending.current.delete(key));
    }
    engine.render();
  }, [ready, deck, texturesVersion]);

  useEffect(() => {
    const engine = engineRef.current;
    if (!ready || !engine || !deck) return;
    if (!selection) engine.clearSelection();
    else {
      const index = selection.elementId ? deck.slides[selection.slide]?.elements.findIndex((e) => e.id === selection.elementId) ?? -1 : -1;
      engine.select(selection.slide, index);
    }
    engine.render();
  }, [ready, deck, selection, texturesVersion]);

  useEffect(() => {
    const engine = engineRef.current;
    if (ready && engine && selection && focusRequest) { engine.focusSlide(selection.slide); engine.render(); }
    // Only explicit focus requests move the camera.
  }, [focusRequest, ready]);

  // Keyboard shortcuts while focus is not in a form field.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) || target.isContentEditable) return;
      const { deck: current, selection: sel } = store.getState();
      const mod = event.ctrlKey || event.metaKey;
      if (mod && event.key.toLowerCase() === 'z') { event.preventDefault(); if (event.shiftKey) store.redo(); else store.undo(); return; }
      if (mod && event.key.toLowerCase() === 'y') { event.preventDefault(); store.redo(); return; }
      if (!current || !sel?.elementId) { if (event.key === 'Escape') store.select(null); return; }
      const slide = current.slides[sel.slide];
      const element = slide?.elements.find((e) => e.id === sel.elementId);
      if (!slide || !element) return;
      if (event.key === 'Escape') store.select({ slide: sel.slide, elementId: null });
      else if ((event.key === 'Delete' || event.key === 'Backspace') && !element.locked) {
        event.preventDefault();
        store.dispatch([{ type: 'element.delete', args: { slide_id: slide.id, element_id: element.id } }], 'Apagar elemento');
        store.select({ slide: sel.slide, elementId: null });
      } else if (event.key.startsWith('Arrow') && !element.locked) {
        event.preventDefault();
        const step = (event.shiftKey ? 0.05 : 0.01) * current.size.w;
        const dx = event.key === 'ArrowLeft' ? -step : event.key === 'ArrowRight' ? step : 0;
        const dy = event.key === 'ArrowUp' ? -step : event.key === 'ArrowDown' ? step : 0;
        const frame = { ...element.frame, x: Math.round(element.frame.x + dx), y: Math.round(element.frame.y + dy) };
        store.dispatch([{ type: 'element.set_frame', args: { slide_id: slide.id, element_id: element.id, frame } }], 'Mover elemento');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [store]);

  const point = (event: React.PointerEvent | React.MouseEvent): [number, number] => {
    const rect = canvasRef.current!.getBoundingClientRect();
    return [event.clientX - rect.left, event.clientY - rect.top];
  };

  function onPointerDown(event: React.PointerEvent<HTMLCanvasElement>) {
    const engine = engineRef.current;
    const current = store.getState().deck;
    if (!engine || !current || event.button !== 0 || engine.panning) return;
    const [x, y] = point(event);
    const sel = store.getState().selection;
    const handle = sel?.elementId ? engine.handleHit(x, y) : -1;
    if (sel?.elementId && handle >= 0) {
      const slide = current.slides[sel.slide];
      const index = slide.elements.findIndex((e) => e.id === sel.elementId);
      if (index >= 0 && !slide.elements[index].locked) {
        drag.current = { slide: sel.slide, index, elementId: sel.elementId, mode: 'resize', handle, start: engine.screenToWorld(x, y), frame: slide.elements[index].frame, current: slide.elements[index].frame, moved: false };
        canvasRef.current!.setPointerCapture(event.pointerId);
      }
      return;
    }
    const hit = engine.hitTest(x, y);
    if (!hit) { store.select(null); return; }
    if (hit.element === BACKGROUND_ELEMENT) { store.select({ slide: hit.slide, elementId: null }); return; }
    const element = current.slides[hit.slide]?.elements[hit.element];
    if (!element) return;
    store.select({ slide: hit.slide, elementId: element.id });
    if (element.locked) return;
    drag.current = { slide: hit.slide, index: hit.element, elementId: element.id, mode: 'move', handle: -1, start: engine.screenToWorld(x, y), frame: element.frame, current: element.frame, moved: false };
    canvasRef.current!.setPointerCapture(event.pointerId);
  }

  function onPointerMove(event: React.PointerEvent<HTMLCanvasElement>) {
    const engine = engineRef.current;
    const current = store.getState().deck;
    if (!engine || !current) return;
    const [x, y] = point(event);
    const active = drag.current;
    if (!active) {
      const sel = store.getState().selection;
      const handle = sel?.elementId ? engine.handleHit(x, y) : -1;
      if (handle >= 0) setCursor(HANDLE_CURSORS[handle]);
      else { const hit = engine.hitTest(x, y); setCursor(hit && hit.element !== BACKGROUND_ELEMENT ? 'move' : 'default'); }
      return;
    }
    const [wx, wy] = engine.screenToWorld(x, y);
    const dx = wx - active.start[0];
    const dy = wy - active.start[1];
    if (!active.moved && Math.hypot(dx, dy) < current.size.w * 0.002) return;
    active.moved = true;
    const { w: W, h: H } = current.size;
    let frame: Frame;
    if (active.mode === 'move') {
      frame = { ...active.frame, x: Math.round(snap(active.frame.x + dx, active.frame.w, W)), y: Math.round(snap(active.frame.y + dy, active.frame.h, H)) };
    } else {
      frame = resizeFrame(active.frame, active.handle, dx, dy);
    }
    active.current = frame;
    engine.previewFrame(active.slide, active.index, frame.x, frame.y, frame.w, frame.h);
    engine.render();
  }

  function onPointerUp(event: React.PointerEvent<HTMLCanvasElement>) {
    const active = drag.current;
    drag.current = null;
    if (canvasRef.current?.hasPointerCapture(event.pointerId)) canvasRef.current.releasePointerCapture(event.pointerId);
    const current = store.getState().deck;
    if (!active?.moved || !current) return;
    const slide = current.slides[active.slide];
    store.dispatch([{ type: 'element.set_frame', args: { slide_id: slide.id, element_id: active.elementId, frame: active.current } }],
      active.mode === 'move' ? 'Mover elemento' : 'Redimensionar elemento');
  }

  function onDoubleClick(event: React.MouseEvent<HTMLCanvasElement>) {
    const engine = engineRef.current;
    const current = store.getState().deck;
    if (!engine || !current) return;
    const hit = engine.hitTest(...point(event));
    if (!hit || hit.element === BACKGROUND_ELEMENT) { if (hit) engine.focusSlide(hit.slide); engine.render(); return; }
    const element = current.slides[hit.slide]?.elements[hit.element];
    if (element?.type === 'text') store.requestTextEdit();
  }

  return (
    <div className="studio-canvas">
      <canvas ref={canvasRef} style={{ cursor }} onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp}
        data-loaded-textures={textures.current.size}
        onPointerCancel={onPointerUp} onDoubleClick={onDoubleClick} aria-label="Canvas do deck" role="application" tabIndex={0} />
      {engineError && <div className="studio-canvas-error" role="alert">{engineError}</div>}
      {assetError && <div className="studio-canvas-error" role="alert">{assetError} <button onClick={() => { failed.current.clear(); setAssetError(''); setTexturesVersion((v) => v + 1); }}>Tentar novamente</button></div>}
      <div className="studio-canvas-context"><span className="studio-canvas-dot"/><strong>{selection ? `Slide ${selection.slide + 1}` : 'Canvas livre'}</strong><span>{deck?.slides.length} slides</span></div>
      <div className="studio-canvas-hint"><Hand size={13}/><kbd>Espaço</kbd> + arrastar para mover</div>
      <div className="studio-canvas-tools">
        <button aria-label="Diminuir zoom" title="Diminuir zoom" onClick={() => { const c=canvasRef.current;if(c){engineRef.current?.zoom(1/1.2,c.clientWidth/2,c.clientHeight/2);engineRef.current?.render();} }}><Minus size={16}/></button>
        <button aria-label="Aumentar zoom" title="Aumentar zoom" onClick={() => { const c=canvasRef.current;if(c){engineRef.current?.zoom(1.2,c.clientWidth/2,c.clientHeight/2);engineRef.current?.render();} }}><Plus size={16}/></button>
        <span/>
        <button onClick={() => { engineRef.current?.fitAll(); engineRef.current?.render(); }}><Maximize2 size={15}/>Ver tudo</button>
        <button disabled={!selection} onClick={() => { const s = store.getState().selection; if (s) { engineRef.current?.focusSlide(s.slide); engineRef.current?.render(); } }}><Focus size={15}/>Focar slide</button>
      </div>
    </div>
  );
}
