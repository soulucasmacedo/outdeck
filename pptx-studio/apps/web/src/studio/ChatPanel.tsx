import { useEffect, useRef, useState } from 'react';
import { ArrowUp, ArrowUpRight, Check, ChevronDown, CircleAlert, LoaderCircle, MessageCircle, PanelLeftClose, Sparkles, Square, Undo2 } from 'lucide-react';
import ChatContent from './ChatContent';
import { StudioStore, useStudio } from './store';
import type { AgentActivity } from './store';

const EDIT_SUGGESTIONS = [
  'Deixe o título deste slide mais direto e impactante',
  'Reduza o texto deste slide pela metade, sem perder a ideia',
  'Use a cor de destaque da paleta no título deste slide',
];
const CREATE_SUGGESTIONS = [
  'Quero um deck de 8 slides apresentando nosso novo serviço para clientes',
  'Preciso de uma apresentação de resultados do trimestre para a diretoria',
];
const DISCUSS_SUGGESTIONS = [
  'O que podemos melhorar na narrativa desta apresentação?',
  'Me ajude a escolher uma direção visual para este público',
];

function ActivitySteps({ activities, active = false, label }: { activities: AgentActivity[]; active?: boolean; label?: string }) {
  const [expanded, setExpanded] = useState(active);
  const failed = activities.some((item) => item.status === 'error');
  const title = label || (failed ? 'Atividade interrompida' : `${activities.length} ${activities.length === 1 ? 'etapa concluída' : 'etapas concluídas'}`);
  if (!activities.length) return null;
  return (
    <div className={`studio-agent-activity${active ? ' active' : ''}`}>
      <button type="button" className="studio-activity-toggle" onClick={() => setExpanded(!expanded)} aria-expanded={expanded}>
        {active ? <LoaderCircle className="spin" size={13} /> : failed ? <CircleAlert size={13} /> : <Check size={13} />}
        <span>{title}</span><ChevronDown size={13} className={expanded ? 'expanded' : ''} />
      </button>
      {expanded && <ol>{activities.map((item) => (
        <li key={item.id} className={item.status}>
          {item.status === 'running' ? <LoaderCircle className="spin" size={12} /> : item.status === 'error' ? <CircleAlert size={12} /> : <Check size={12} />}
          <div><span>{item.label}</span>{item.detail && <small>{item.detail}</small>}</div>
        </li>
      ))}</ol>}
    </div>
  );
}

export default function ChatPanel({ store, onClose }: { store: StudioStore; onClose?: () => void }) {
  const chat = useStudio(store, (s) => s.chat);
  const busy = useStudio(store, (s) => s.agentBusy);
  const status = useStudio(store, (s) => s.agentStatus);
  const documentStatus = useStudio(store, (s) => s.status);
  const agentMode = useStudio(store, (s) => s.agentMode);
  const activities = useStudio(store, (s) => s.agentActivities);
  const canUndo = useStudio(store, (s) => s.canUndo);
  const job = useStudio(store, (s) => s.job);
  const selection = useStudio(store, (s) => s.selection);
  const [draft, setDraft] = useState('');
  const listRef = useRef<HTMLDivElement>(null);
  const followLatest = useRef(true);

  useEffect(() => {
    if (!followLatest.current) return;
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: busy ? 'auto' : 'smooth' });
  }, [chat, status, activities, busy]);

  const lastTurn = [...chat].reverse().find((item) => item.role === 'assistant' && item.turnId)?.turnId;
  const creating = documentStatus === 'empty';
  const discussing = agentMode === 'discuss';
  const suggestions = discussing ? DISCUSS_SUGGESTIONS : creating ? CREATE_SUGGESTIONS : EDIT_SUGGESTIONS;
  const jobActive = job && !['COMPLETED', 'FAILED', 'CANCELLED', 'TIMED_OUT'].includes(job.status);
  const generationActive = Boolean(jobActive && job?.kind === 'generate');
  const send = (text: string) => {
    if (!text.trim() || busy || generationActive) return;
    followLatest.current = true; void store.sendChat(text); setDraft('');
  };

  return (
    <section className="studio-chat" aria-label="Conversa com o agente">
      <header><span className="studio-agent-symbol"><Sparkles size={18} /></span><div className="studio-agent-heading"><span>DIREÇÃO CRIATIVA</span><strong>Agente OutDeck</strong></div>{onClose && <button className="studio-panel-close" onClick={onClose} aria-label="Ocultar agente" title="Ocultar agente"><PanelLeftClose size={17}/></button>}</header>
      <div className="studio-chat-context"><span className="studio-agent-dot"/>Seu parceiro de criação<small>{creating ? 'Novo deck' : selection ? `Slide ${selection.slide + 1}` : 'Deck inteiro'}</small></div>
      <div className="studio-chat-list" ref={listRef} role="log" aria-live={busy ? 'off' : 'polite'} aria-label="Mensagens"
        onScroll={() => { const list = listRef.current; if (list) followLatest.current = list.scrollHeight - list.scrollTop - list.clientHeight < 90; }}>
        {!chat.length && (
          <div className="studio-chat-empty">
            <span className="studio-chat-greeting"><Sparkles size={27} strokeWidth={1.5}/></span>
            <h3>{creating ? 'Vamos dar forma à sua ideia?' : 'Vamos melhorar este deck?'}</h3>
            <p>{discussing ? 'Explore a narrativa, compare caminhos e tire dúvidas. Neste modo, conversamos antes de mudar a apresentação.' : creating
              ? 'Conte o que você quer comunicar e para quem. Podemos pensar na narrativa e no visual juntos antes de criar.'
              : 'Converse sobre a apresentação ou peça uma mudança. O slide selecionado ajuda a dar contexto ao pedido.'}</p>
            <span className="studio-suggestion-label">UM PONTO DE PARTIDA</span><div className="studio-suggestions">{suggestions.map((text) => <button type="button" key={text} onClick={() => send(text)}><span>{text}</span><ArrowUpRight size={15}/></button>)}</div>
          </div>
        )}
        {chat.map((item) => (
          (!item.content && !item.streaming && !item.activities?.length) ? null :
          <article key={item.id} className={`studio-msg ${item.role}${item.error ? ' error' : ''}${item.streaming ? ' streaming' : ''}`}>
            {item.activities && <ActivitySteps activities={item.activities} />}
            {item.streaming && <small className="studio-message-draft">Resposta em preparação</small>}
            {item.role === 'assistant' ? <ChatContent text={item.content} /> : <p>{item.content}</p>}
            {item.streaming && <span className="studio-stream-cursor" aria-hidden="true" />}
            {item.interrupted && <small className="studio-message-interrupted">Resposta interrompida</small>}
            {item.planId && !busy && <button type="button" className="studio-undo-turn" onClick={() => void store.sendChat('Retomar o plano pendente.', item.planId)}>Retomar pendências</button>}
            {item.turnId && item.turnId === lastTurn && canUndo && !busy && (
              <button type="button" className="studio-undo-turn" onClick={() => store.undo()}><Undo2 size={13} />Desfazer este turno</button>
            )}
          </article>
        ))}
        {busy && <div className="studio-agent-working" role="status" aria-live="polite">
          {activities.length ? <ActivitySteps activities={activities} active label={status || 'Pensando no design…'} />
            : <div className="studio-msg assistant pending"><LoaderCircle className="spin" size={14} /><span>{status || 'Pensando no design…'}</span></div>}
        </div>}
        {jobActive && (
          <div className="studio-job" role="status">
            <span>{job.kind === 'generate' ? 'Criando o deck' : 'Exportando'} · {job.step}</span>
            <span className="progress"><span style={{ width: `${Math.max(5, Math.min(100, job.progress))}%` }} /></span>
          </div>
        )}
      </div>
      <div className="studio-chat-composer">
        <div className="studio-chat-mode" role="group" aria-label="Modo do agente">
          <button type="button" aria-pressed={!discussing} disabled={busy} onClick={() => store.setAgentMode('auto')}><Sparkles size={12} />Criar e editar</button>
          <button type="button" aria-pressed={discussing} disabled={busy} onClick={() => store.setAgentMode('discuss')}><MessageCircle size={12} />Conversar</button>
        </div>
        <form className="studio-chat-input" onSubmit={(event) => { event.preventDefault(); send(draft); }}>
          <textarea value={draft} rows={3} maxLength={8000} aria-label="Mensagem para o agente"
            placeholder={discussing ? 'Vamos pensar na apresentação…' : creating ? 'Conte sua ideia ou peça para criar…' : 'Pergunte ou peça uma alteração…'}
            onChange={(event) => setDraft(event.target.value)} disabled={generationActive}
            onKeyDown={(event) => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); send(draft); } }} />
          {busy ? <button className="button studio-stop" type="button" onClick={() => store.stopChat()} aria-label="Interromper resposta" title="Interromper resposta"><Square size={14} fill="currentColor" /></button>
            : <button className="button primary" type="submit" disabled={!draft.trim() || generationActive} aria-label="Enviar mensagem"><ArrowUp size={16} /></button>}
        </form>
        <div className="studio-composer-footer"><small className="studio-chat-mode-hint">{discussing ? 'Conversamos sem alterar o deck.' : 'Sua ideia, nossa próxima direção.'}</small><span><kbd>↵</kbd> enviar</span></div>
      </div>
    </section>
  );
}
