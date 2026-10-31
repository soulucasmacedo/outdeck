import { useEffect, useRef, useState } from 'react';
import { ArrowUp, LoaderCircle, Sparkles, Undo2 } from 'lucide-react';
import { StudioStore, useStudio } from './store';

const EDIT_SUGGESTIONS = [
  'Deixe o título deste slide mais direto e impactante',
  'Reduza o texto deste slide pela metade, sem perder a ideia',
  'Use a cor de destaque da paleta no título deste slide',
  'Crie um slide de fechamento com um convite à ação',
];
const CREATE_SUGGESTIONS = [
  'Quero um deck de 8 slides apresentando nosso novo serviço para clientes',
  'Preciso de uma apresentação de resultados do trimestre para a diretoria',
];

export default function ChatPanel({ store }: { store: StudioStore }) {
  const chat = useStudio(store, (s) => s.chat);
  const busy = useStudio(store, (s) => s.agentBusy);
  const status = useStudio(store, (s) => s.agentStatus);
  const mode = useStudio(store, (s) => s.status);
  const canUndo = useStudio(store, (s) => s.canUndo);
  const job = useStudio(store, (s) => s.job);
  const selection = useStudio(store, (s) => s.selection);
  const [draft, setDraft] = useState('');
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => { listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: 'smooth' }); }, [chat.length, status]);

  const lastTurn = [...chat].reverse().find((item) => item.role === 'assistant' && item.turnId)?.turnId;
  const creating = mode === 'empty';
  const suggestions = creating ? CREATE_SUGGESTIONS : EDIT_SUGGESTIONS;
  const send = (text: string) => { if (!text.trim() || busy) return; void store.sendChat(text); setDraft(''); };
  const jobActive = job && !['COMPLETED', 'FAILED', 'CANCELLED', 'TIMED_OUT'].includes(job.status);

  return (
    <section className="studio-chat" aria-label="Conversa com o agente">
      <header><Sparkles size={16} /><strong>Agente OutDeck</strong><small>{creating ? 'Criação' : selection ? `Slide ${selection.slide + 1}` : 'Deck inteiro'}</small></header>
      <div className="studio-chat-list" ref={listRef} aria-live="polite">
        {!chat.length && (
          <div className="studio-chat-empty">
            <p>{creating
              ? 'Conte a ideia da apresentação: objetivo, público, mensagem principal e o conteúdo que você já tem. Eu pergunto o que faltar e crio o deck.'
              : 'Peça ajustes em linguagem natural. Selecione um slide ou elemento no canvas para dar contexto ao pedido.'}</p>
            <div className="studio-suggestions">{suggestions.map((text) => <button key={text} onClick={() => send(text)}>{text}</button>)}</div>
          </div>
        )}
        {chat.map((item) => (
          <div key={item.id} className={`studio-msg ${item.role}${item.error ? ' error' : ''}`}>
            <p>{item.content}</p>
            {item.planId && !busy && <button className="studio-undo-turn" onClick={() => void store.sendChat('Retomar o plano pendente.', item.planId)}>Retomar pendências</button>}
            {item.turnId && item.turnId === lastTurn && canUndo && (
              <button className="studio-undo-turn" onClick={() => store.undo()}><Undo2 size={13} />Desfazer este turno</button>
            )}
          </div>
        ))}
        {busy && <div className="studio-msg assistant pending"><LoaderCircle className="spin" size={14} /><span>{status || 'Pensando…'}</span></div>}
        {jobActive && (
          <div className="studio-job" role="status">
            <span>{job.kind === 'generate' ? 'Criando o deck' : 'Exportando'} · {job.step}</span>
            <span className="progress"><span style={{ width: `${Math.max(5, Math.min(100, job.progress))}%` }} /></span>
          </div>
        )}
      </div>
      <form className="studio-chat-input" onSubmit={(event) => { event.preventDefault(); send(draft); }}>
        <textarea value={draft} rows={3} placeholder={creating ? 'Descreva a apresentação que você precisa…' : 'Peça uma alteração…'}
          onChange={(event) => setDraft(event.target.value)} disabled={Boolean(jobActive && job?.kind === 'generate')}
          onKeyDown={(event) => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); send(draft); } }} />
        <button className="button primary" type="submit" disabled={busy || !draft.trim()} aria-label="Enviar"><ArrowUp size={16} /></button>
      </form>
    </section>
  );
}
