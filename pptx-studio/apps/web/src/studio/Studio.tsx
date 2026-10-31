import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Check, ChevronRight, Download, Layers3, LayoutDashboard, LoaderCircle, MousePointer2, PanelLeftClose, PanelLeftOpen, Redo2, SlidersHorizontal, Sparkles, Undo2, X } from 'lucide-react';
import BrandMark from '../BrandMark';
import Canvas from './Canvas';
import ChatPanel from './ChatPanel';
import Inspector from './Inspector';
import SlideStrip from './SlideStrip';
import { createStudioStore, useStudio } from './store';
import './editor.css';

export default function Studio({ presentationId }: { presentationId: string }) {
  const store = useMemo(() => createStudioStore(presentationId), [presentationId]);
  useEffect(() => { void store.load(); return () => store.dispose(); }, [store]);
  const status = useStudio(store, (s) => s.status);
  const deck = useStudio(store, (s) => s.deck);
  const saving = useStudio(store, (s) => s.saving);
  const saveFailure = useStudio(store, (s) => s.saveFailure);
  const recoverableDraft = useStudio(store, (s) => s.recoverableDraft);
  const canUndo = useStudio(store, (s) => s.canUndo);
  const canRedo = useStudio(store, (s) => s.canRedo);
  const error = useStudio(store, (s) => s.error);
  const notice = useStudio(store, (s) => s.notice);
  const job = useStudio(store, (s) => s.job);
  const editTextRequest = useStudio(store, (s) => s.editTextRequest);
  const [chatOpen, setChatOpen] = useState(true);
  const [inspectorOpen, setInspectorOpen] = useState(() => window.innerWidth >= 1240);
  const [activePanel, setActivePanel] = useState<'canvas' | 'chat' | 'properties'>('canvas');
  const focusedPresentation = useRef<string | null>(null);
  useEffect(() => {
    if (status !== 'ready' || !deck?.slides.length || focusedPresentation.current === presentationId) return;
    focusedPresentation.current = presentationId;
    store.select({ slide: 0, elementId: null }, true);
  }, [status, deck, presentationId, store]);
  const jobActive = Boolean(job && !['COMPLETED', 'FAILED', 'CANCELLED', 'TIMED_OUT'].includes(job.status));
  useEffect(() => { if (status === 'empty' && window.innerWidth <= 760) setActivePanel('chat'); }, [status]);
  useEffect(() => {
    if (!editTextRequest) return;
    setInspectorOpen(true); setActivePanel('properties');
    const frame = requestAnimationFrame(() => { const input = document.querySelector<HTMLTextAreaElement>('.studio-inspector textarea'); input?.focus(); input?.select(); });
    return () => cancelAnimationFrame(frame);
  }, [editTextRequest]);
  const showChat = () => { setChatOpen(true); setActivePanel('chat'); requestAnimationFrame(() => document.querySelector<HTMLTextAreaElement>('.studio-chat-input textarea')?.focus()); };
  const showProperties = () => { setInspectorOpen(!inspectorOpen); setActivePanel(activePanel === 'properties' ? 'canvas' : 'properties'); };
  const savedLabel = saving ? 'Salvando…' : saveFailure ? 'Falha ao salvar' : recoverableDraft ? 'Rascunho pendente' : status === 'ready' ? 'Salvo' : '';

  return (
    <div className="studio-shell">
      <aside className="studio-rail" aria-label="Ferramentas do estúdio">
        <a className="studio-rail-brand" href="#/overview" aria-label="OutDeck — visão geral" title="OutDeck"><BrandMark /></a>
        <div className="studio-rail-nav">
          <a href="#/overview" title="Visão geral" aria-label="Visão geral"><LayoutDashboard size={20} /></a>
          <span className="studio-rail-divider" />
          <button className={chatOpen ? 'active' : ''} onClick={() => { setChatOpen(!chatOpen); setActivePanel(chatOpen ? 'canvas' : 'chat'); }} title={chatOpen ? 'Ocultar agente' : 'Abrir agente'} aria-label={chatOpen ? 'Ocultar agente' : 'Abrir agente'} aria-pressed={chatOpen}><Sparkles size={21} /></button>
          <button className={activePanel === 'canvas' ? 'current' : ''} onClick={() => setActivePanel('canvas')} aria-label="Ver canvas" title="Canvas"><MousePointer2 size={21} /></button>
          <button className={inspectorOpen ? 'active' : ''} onClick={showProperties} title="Propriedades" aria-label="Mostrar propriedades" aria-pressed={inspectorOpen}><SlidersHorizontal size={21} /></button>
        </div>
        <div className="studio-rail-bottom"><a href="#/presentations" title="Apresentações" aria-label="Apresentações"><Layers3 size={21} /></a><span className="studio-rail-avatar" title="OutDeck Studio">O</span></div>
      </aside>
      <div className={`studio-workspace panel-${activePanel}${!chatOpen ? ' chat-collapsed' : ''}${!inspectorOpen ? ' inspector-collapsed' : ''}`}>
      <header className="studio-top">
        <a className="studio-back" href={`#/presentations/${presentationId}`} aria-label="Voltar à apresentação" title="Voltar à apresentação"><ArrowLeft size={18} /></a>
        <div className="studio-document-heading"><div className="studio-breadcrumb"><span>Workspace</span><ChevronRight size={12}/><span>Estúdio</span></div><strong className="studio-title">{deck?.title ?? 'Nova apresentação'}</strong></div>
        <span className={`studio-saving${saving ? ' is-saving' : saveFailure || recoverableDraft ? ' has-error' : ''}`} role="status">{savedLabel && (saving ? <LoaderCircle className="spin" size={13}/> : <Check size={13}/>)}{savedLabel}</span>
        <div className="studio-top-actions">
          <button className="studio-layout-toggle" onClick={() => { setChatOpen(!chatOpen); setActivePanel(chatOpen ? 'canvas' : 'chat'); }} aria-label={chatOpen ? 'Recolher conversa' : 'Expandir conversa'} title={chatOpen ? 'Recolher conversa' : 'Expandir conversa'}>{chatOpen ? <PanelLeftClose size={18}/> : <PanelLeftOpen size={18}/>}</button>
          <span className="studio-top-divider"/>
          <button className="icon-button" disabled={!canUndo} onClick={() => store.undo()} aria-label="Desfazer" title="Desfazer (Ctrl+Z)"><Undo2 size={17} /></button>
          <button className="icon-button" disabled={!canRedo} onClick={() => store.redo()} aria-label="Refazer" title="Refazer (Ctrl+Shift+Z)"><Redo2 size={17} /></button>
          <button className="button primary" disabled={status !== 'ready' || jobActive || recoverableDraft} onClick={() => void store.exportDeck()}>
            {jobActive && job?.kind === 'export' ? <LoaderCircle className="spin" size={16} /> : <Download size={16} />}<span>Exportar<span className="studio-export-formats"> PPTX e PDF</span></span>
          </button>
        </div>
      </header>
      <nav className="studio-mobile-tabs" aria-label="Painéis do estúdio">
        <button className={activePanel === 'chat' ? 'active' : ''} onClick={showChat}><Sparkles size={15}/>Agente</button>
        <button className={activePanel === 'canvas' ? 'active' : ''} onClick={() => setActivePanel('canvas')}><Layers3 size={15}/>Canvas</button>
        <button className={activePanel === 'properties' ? 'active' : ''} onClick={() => { setInspectorOpen(true); setActivePanel('properties'); }}><SlidersHorizontal size={15}/>Ajustes</button>
      </nav>
      {(error || notice || recoverableDraft || job?.status === 'FAILED') && (
        <div className={`studio-banner${error || job?.status === 'FAILED' ? ' error' : ''}`} role={error ? 'alert' : 'status'}>
          <span>{error || (job?.status === 'FAILED' ? job.error || 'A operação falhou.' : notice || 'Há alterações locais para recuperar.')}</span>
          {recoverableDraft && <><button onClick={() => store.recoverDraft()}>Recuperar alterações</button><button onClick={() => store.discardDraft()}>Descartar rascunho</button></>}
          <button onClick={() => store.clearMessages()} aria-label="Fechar"><X size={15} /></button>
        </div>
      )}
      <ChatPanel store={store} onClose={() => { setChatOpen(false); setActivePanel('canvas'); }} />
      <main className="studio-stage">
        {status === 'loading' && <div className="studio-placeholder"><LoaderCircle className="spin" size={22} />Abrindo o deck…</div>}
        {status === 'error' && <div className="studio-placeholder">{error}</div>}
        {status === 'empty' && <div className="studio-placeholder studio-empty-canvas"><span className="studio-empty-art"><Layers3 size={40} strokeWidth={1}/></span><span className="studio-empty-eyebrow">UM ESPAÇO PARA SUAS IDEIAS</span><h2>Sua próxima história<br/>começa aqui.</h2><p>Converse com o agente para transformar<br/>sua ideia em uma apresentação.</p><button onClick={showChat}><Sparkles size={15}/>Começar uma conversa<ChevronRight size={15}/></button></div>}
        {status === 'ready' && <Canvas store={store} />}
      </main>
      <Inspector store={store} onClose={() => { setInspectorOpen(false); setActivePanel('canvas'); }} />
      <SlideStrip store={store} />
      </div>
    </div>
  );
}
