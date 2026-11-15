import { useEffect, useRef, useState } from 'react';
import { ArrowRight, ArrowUp, Clock3, Folder, Layers3, LogOut, Menu, MessageSquarePlus, Paperclip, Sparkles, X } from 'lucide-react';
import { api, ApiError } from '../api';
import { MAX_DESIGN_MESSAGE_CHARACTERS } from '@outdeck/design-model';
import BrandMark from '../BrandMark';
import type { StudioConfig } from '../types';
import { readReferenceImages } from './reference-files';
import type { AgentStart, DesignState, PendingReference } from './types';
import './agent-home.css';

type ListedDesign = { id: string; title: string; artboard_count: number; updated_at?: string };
type Availability = 'loading' | 'ready' | 'disabled' | 'error';

export default function AgentHome({ userLabel, onStart, onSignOut, onSessionExpired }: {
  userLabel: string;
  onStart: (request: AgentStart) => void;
  onSignOut: () => void;
  onSessionExpired: () => void;
}) {
  const [availability, setAvailability] = useState<Availability>('loading');
  const [items, setItems] = useState<ListedDesign[]>([]);
  const [listError, setListError] = useState('');
  const [error, setError] = useState('');
  const [draft, setDraft] = useState('');
  const [references, setReferences] = useState<PendingReference[]>([]);
  const [busy, setBusy] = useState(false);
  const [reading, setReading] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const composer = useRef<HTMLTextAreaElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const createRequest = useRef<AbortController | null>(null);
  const creating = useRef(false);
  const readingReference = useRef(false), referenceGeneration = useRef(0);
  const initials = userLabel.split('@')[0].split(/\s+/).filter(Boolean).map(part => part[0]).join('').slice(0, 2).toUpperCase() || 'OD';

  useEffect(() => {
    const controller = new AbortController();
    setAvailability('loading');setListError('');
    void (async () => {
      try {
        const config = await api<StudioConfig>('/studio/config', { signal: controller.signal });
        if (controller.signal.aborted) return;
        if (!config.designStudioEnabled) { setAvailability('disabled');return; }
        setAvailability('ready');
        try {
          const result = await api<{ items: ListedDesign[] }>('/designs', { signal: controller.signal });
          if (!controller.signal.aborted) setItems(result.items);
        } catch (err) {
          if (!controller.signal.aborted) {
            if (err instanceof ApiError && err.status === 401) onSessionExpired();
            else setListError('Não foi possível carregar seus designs.');
          }
        }
      } catch (err) {
        if (controller.signal.aborted) return;
        if (err instanceof ApiError && err.status === 401) { onSessionExpired();return; }
        setAvailability('error');
        setError(err instanceof Error ? err.message : 'Não foi possível conectar ao estúdio.');
      }
    })();
    return () => controller.abort();
  }, [refresh]);
  useEffect(() => () => {referenceGeneration.current++;createRequest.current?.abort();}, []);

  async function chooseReferences(files: File[]) {
    if (busy || readingReference.current || !files.length) return;
    const generation = ++referenceGeneration.current;readingReference.current = true;setReading(true);
    try { const images = await readReferenceImages(files, references);if (generation === referenceGeneration.current) {setReferences(images);setError('');} }
    catch (err) { if (generation === referenceGeneration.current) setError(err instanceof Error ? err.message : 'Não foi possível abrir a imagem.'); }
    finally { if (generation === referenceGeneration.current) {readingReference.current = false;setReading(false);} }
  }
  async function start() {
    const message = draft.trim();
    if(message.length>MAX_DESIGN_MESSAGE_CHARACTERS){setError(`A mensagem tem ${message.length.toLocaleString('pt-BR')} caracteres; o limite é ${MAX_DESIGN_MESSAGE_CHARACTERS.toLocaleString('pt-BR')}. Seu texto foi preservado para edição.`);return;}
    if ((!message && !references.length) || availability !== 'ready' || creating.current || readingReference.current) return;
    creating.current = true;setBusy(true);setError('');
    const controller = new AbortController();createRequest.current = controller;
    const timeout = window.setTimeout(() => controller.abort(), 15000);
    try {
      const created = await api<DesignState>('/designs', { method: 'POST', body: JSON.stringify({ title: 'Nova ideia' }), signal: controller.signal });
      if (!created.document?.id) throw new Error('Não foi possível abrir a nova conversa.');
      if (!controller.signal.aborted) onStart({ requestId: crypto.randomUUID(), designId: created.document.id, message, references });
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) onSessionExpired();
      else setError(controller.signal.aborted ? 'A criação demorou demais. Tente novamente.' : err instanceof Error ? err.message : 'Não foi possível iniciar a conversa.');
    } finally {
      window.clearTimeout(timeout);if (createRequest.current === controller) createRequest.current = null;
      creating.current = false;setBusy(false);
    }
  }
  function newConversation() { referenceGeneration.current++;readingReference.current=false;setReading(false);setDraft('');setReferences([]);setError('');setMenuOpen(false);composer.current?.focus(); }
  function prompt(value: string) { setDraft(value);composer.current?.focus(); }
  return <div className="agent-home">
    <header className="agent-home-mobile-bar">
      <button type="button" aria-label={menuOpen ? 'Fechar navegação' : 'Abrir navegação'} aria-expanded={menuOpen} onClick={() => setMenuOpen(value => !value)}>{menuOpen ? <X size={20}/> : <Menu size={20}/>}</button>
      <a href="#/agent" aria-label="OutDeck · agente"><BrandMark/><strong>outdeck</strong></a>
      <button type="button" aria-label="Nova conversa" disabled={busy} onClick={newConversation}><MessageSquarePlus size={20}/></button>
    </header>
    {menuOpen && <button className="agent-home-scrim" aria-label="Fechar navegação" onClick={() => setMenuOpen(false)}/>}
    <aside className={`agent-home-sidebar${menuOpen ? ' is-open' : ''}`} aria-label="Navegação do OutDeck">
      <a className="agent-home-brand" href="#/agent"><BrandMark/><span>outdeck<small>STUDIO</small></span></a>
      <button type="button" className="agent-home-new" disabled={busy} onClick={newConversation}><MessageSquarePlus size={17}/><span>Nova conversa</span><span>+</span></button>
      <div className="agent-home-recent"><div className="agent-home-section-label"><span>RECENTES</span><Clock3 size={14}/></div>
        {items.slice(0, 12).map(item => <a key={item.id} href={`#/design/${item.id}`} title={item.title}><span className="agent-home-recent-dot"/><span>{item.title || 'Sem título'}</span></a>)}
        {availability === 'loading' && <p>Carregando conversas…</p>}
        {availability !== 'loading' && !items.length && !listError && <p>Suas criações aparecerão aqui.</p>}
        {listError && <p role="status">{listError}</p>}
      </div>
      <nav className="agent-home-links" aria-label="Bibliotecas e projetos">
        <a href="#/design/library"><Layers3 size={17}/><span>Todos os designs</span><ArrowRight size={15}/></a>
        <a href="#/projects"><Folder size={17}/><span>Projetos e apresentações</span><ArrowRight size={15}/></a>
      </nav>
      <div className="agent-home-account"><span className="agent-home-avatar">{initials}</span><span><strong title={userLabel}>{userLabel}</strong><small>Sua conta</small></span><button type="button" aria-label="Sair do estúdio" title="Sair" onClick={onSignOut}><LogOut size={17}/></button></div>
    </aside>
    <main className="agent-home-main">
      <div className="agent-home-top"><span><Sparkles size={15}/> SEU ESPAÇO DE CRIAÇÃO</span><a href="#/design/library">Abrir designs <ArrowRight size={15}/></a></div>
      <div className="agent-home-center">
        <div className="agent-home-intro"><span className="agent-home-emblem"><BrandMark/></span><span className="agent-home-kicker">CRIE COM O OUTDECK</span><h1>O que vamos criar <em>hoje?</em></h1><p>Comece com uma ideia. Vamos dar forma a ela juntos.</p></div>
        <form className="agent-home-composer" aria-busy={busy || reading} onSubmit={event => { event.preventDefault();void start(); }} onDragOver={event => { if (event.dataTransfer.types.includes('Files')) event.preventDefault(); }} onDrop={event => { if (event.dataTransfer.files.length) { event.preventDefault();void chooseReferences(Array.from(event.dataTransfer.files)); } }}>
          <textarea ref={composer} aria-label="Mensagem para o agente" placeholder="Conte sua ideia, seu objetivo ou o que você precisa criar..." value={draft} disabled={busy} onChange={event => setDraft(event.target.value)} onPaste={event => { const files = Array.from(event.clipboardData.files).filter(file => file.type.startsWith('image/'));if (files.length) { event.preventDefault();void chooseReferences(files); } }} onKeyDown={event => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault();void start(); } }}/>
          {references.length > 0 && <div className="agent-home-references">{references.map((reference, index) => <div className="agent-home-reference" key={`${reference.name}-${index}`}><img src={reference.data_url} alt="Referência pronta para enviar"/><span title={reference.name}>{reference.name}</span><button type="button" aria-label={`Remover referência ${reference.name}`} disabled={busy} onClick={() => setReferences(items => items.filter((_, i) => i !== index))}><X size={14}/></button></div>)}</div>}
          <input ref={fileInput} type="file" hidden multiple aria-label="Imagens de referência" accept="image/png,image/jpeg,image/webp" onChange={event => { void chooseReferences(Array.from(event.target.files ?? []));event.target.value = ''; }}/>
          <div className="agent-home-composer-footer"><button type="button" className="agent-home-attach" aria-label="Anexar referência visual" disabled={busy || reading || availability !== 'ready'} onClick={() => fileInput.current?.click()}><Paperclip size={17}/><span>Anexar</span></button><span>{reading ? 'Preparando referência…' : 'Enter para enviar · Shift + Enter para quebrar a linha'}</span><button type="submit" className="agent-home-send" aria-label="Enviar mensagem" disabled={busy || reading || availability !== 'ready' || (!draft.trim() && !references.length)}>{busy ? <span className="agent-home-spinner"/> : <ArrowUp size={19}/>}</button></div>
        </form>
        {availability === 'disabled' && <p className="agent-home-status" role="status">O novo estúdio ainda não está habilitado neste ambiente.</p>}
        {availability === 'loading' && <p className="agent-home-status" role="status">Preparando seu espaço…</p>}
        {error && <div className="agent-home-error" role="alert"><span>{error}</span>{availability === 'error' && <button type="button" onClick={() => {setError('');setRefresh(value => value + 1);}}>Tentar novamente</button>}</div>}
        <div className="agent-home-suggestions" aria-label="Sugestões para começar"><span>COMECE POR AQUI</span><div><button type="button" onClick={() => prompt('Quero criar uma apresentação sobre ')}>Uma apresentação <ArrowRight size={14}/></button><button type="button" onClick={() => prompt('Quero criar um post para redes sociais sobre ')}>Um post para redes sociais <ArrowRight size={14}/></button><button type="button" onClick={() => prompt('Quero explorar uma direção visual para ')}>Uma direção visual <ArrowRight size={14}/></button></div></div>
      </div>
      <p className="agent-home-footnote">Ideias ganham forma quando você começa.</p>
    </main>
  </div>;
}
