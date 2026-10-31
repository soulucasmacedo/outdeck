import { useEffect, useMemo } from 'react';
import { ArrowLeft, Download, LoaderCircle, Redo2, Undo2, X } from 'lucide-react';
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
  const jobActive = Boolean(job && !['COMPLETED', 'FAILED', 'CANCELLED', 'TIMED_OUT'].includes(job.status));

  return (
    <div className="studio-shell">
      <header className="studio-top">
        <a className="studio-back" href={`#/presentations/${presentationId}`}><ArrowLeft size={16} />Apresentação</a>
        <strong className="studio-title">{deck?.title ?? 'Estúdio'}</strong>
        <span className="studio-saving" role="status">{saving ? 'Salvando…' : saveFailure ? 'Falha ao salvar' : recoverableDraft ? 'Rascunho pendente' : status === 'ready' ? 'Salvo' : ''}</span>
        <div className="studio-top-actions">
          <button className="icon-button" disabled={!canUndo} onClick={() => store.undo()} aria-label="Desfazer" title="Desfazer (Ctrl+Z)"><Undo2 size={17} /></button>
          <button className="icon-button" disabled={!canRedo} onClick={() => store.redo()} aria-label="Refazer" title="Refazer (Ctrl+Shift+Z)"><Redo2 size={17} /></button>
          <button className="button primary" disabled={status !== 'ready' || jobActive || recoverableDraft} onClick={() => void store.exportDeck()}>
            {jobActive && job?.kind === 'export' ? <LoaderCircle className="spin" size={16} /> : <Download size={16} />}Exportar PPTX e PDF
          </button>
        </div>
      </header>
      {(error || notice || recoverableDraft || job?.status === 'FAILED') && (
        <div className={`studio-banner${error || job?.status === 'FAILED' ? ' error' : ''}`} role={error ? 'alert' : 'status'}>
          <span>{error || (job?.status === 'FAILED' ? job.error || 'A operação falhou.' : notice || 'Há alterações locais para recuperar.')}</span>
          {recoverableDraft && <><button onClick={() => store.recoverDraft()}>Recuperar alterações</button><button onClick={() => store.discardDraft()}>Descartar rascunho</button></>}
          <button onClick={() => store.clearMessages()} aria-label="Fechar"><X size={15} /></button>
        </div>
      )}
      <ChatPanel store={store} />
      <main className="studio-stage">
        {status === 'loading' && <div className="studio-placeholder"><LoaderCircle className="spin" size={22} />Abrindo o deck…</div>}
        {status === 'error' && <div className="studio-placeholder">{error}</div>}
        {status === 'empty' && <div className="studio-placeholder">Este deck ainda não existe. Converse com o agente ao lado para criá-lo.</div>}
        {status === 'ready' && <Canvas store={store} />}
      </main>
      <Inspector store={store} />
      <SlideStrip store={store} />
    </div>
  );
}
