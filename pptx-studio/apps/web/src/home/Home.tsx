import { useEffect, useRef, useState } from 'react';
import { ArrowUp, ArrowUpRight, ChevronDown, Layers, LayoutDashboard, LoaderCircle, LogOut, Presentation, RectangleVertical, Square, Sparkles, FileText, Wand2 } from 'lucide-react';
import BrandMark from '../BrandMark';
import { FIRST_MESSAGE_KEY } from './first-message';
import './home.css';


export type HomeDesign = { id: string; title: string; artboard_count: number; version: number; updated_at?: string };
type Format = { id: string; label: string; hint?: string; size?: [number, number]; icon: typeof Square };
const formats: Format[] = [
  { id: 'auto', label: 'Formato livre', icon: Wand2 },
  { id: 'deck', label: 'Apresentação', hint: 'apresentação em slides', size: [1600, 900], icon: Presentation },
  { id: 'post', label: 'Post quadrado', hint: 'post quadrado', size: [1080, 1080], icon: Square },
  { id: 'story', label: 'Story', hint: 'story vertical', size: [1080, 1920], icon: RectangleVertical },
  { id: 'a4', label: 'Documento A4', hint: 'documento A4', size: [794, 1123], icon: FileText },
];
const ideas = [
  { label: 'Apresentação de resultados', prompt: 'Crie uma apresentação de resultados do trimestre para a diretoria, com visão geral, destaques, desafios e próximos passos.' },
  { label: 'Post de inauguração', prompt: 'Crie um post para anunciar a inauguração da nossa nova unidade, com um visual acolhedor e um convite claro para visitar.' },
  { label: 'Guia para a equipe', prompt: 'Crie um guia visual e objetivo para a equipe, com as etapas antes, durante e depois do atendimento e um checklist final.' },
  { label: 'Story de lançamento', prompt: 'Crie um story para lançar um novo serviço, com uma chamada forte e um convite para saber mais.' },
];
const placeholders = ['Descreva o que você quer criar…', 'Uma apresentação para a reunião de segunda…', 'Um post para divulgar o novo serviço…', 'Um guia visual para a equipe de atendimento…'];

/** The message the agent receives: the user's words plus an explicit size when a format was chosen. */
export function composeFirstMessage(prompt: string, formatId: string) {
  const format = formats.find(item => item.id === formatId);
  const text = prompt.trim();
  return format?.size ? `${text}\n\nFormato: ${format.hint} (${format.size[0]} × ${format.size[1]} px).` : text;
}
function titleFrom(prompt: string) {
  const words = prompt.trim().replace(/\s+/g, ' ').replace(/^(?:crie|criar|fa[cç]a|gere|monte|quero|preciso de)\s+/i, '').split(' ').slice(0, 7).join(' ');
  const title = words.replace(/[.,;:!?]+$/, '');
  return title ? title[0].toLocaleUpperCase('pt-BR') + title.slice(1) : 'Nova ideia';
}
function when(value?: string) {
  if (!value) return '';
  const minutes = Math.round((Date.now() - Date.parse(value)) / 60000);
  if (minutes < 1) return 'agora';
  if (minutes < 60) return `há ${minutes} min`;
  if (minutes < 1440) return `há ${Math.round(minutes / 60)} h`;
  return new Intl.DateTimeFormat('pt-BR', { day: 'numeric', month: 'short' }).format(new Date(value));
}

export default function Home({ userLabel, loadDesigns, createDesign, onLogout }: {
  userLabel: string;
  loadDesigns: (signal: AbortSignal) => Promise<HomeDesign[]>;
  createDesign: (title: string, size?: [number, number]) => Promise<string>;
  onLogout: () => void;
}) {
  const [prompt, setPrompt] = useState('');
  const [format, setFormat] = useState('auto');
  const [formatOpen, setFormatOpen] = useState(false);
  const [designs, setDesigns] = useState<HomeDesign[] | null>(null);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState('');
  const [placeholder, setPlaceholder] = useState(0);
  const input = useRef<HTMLTextAreaElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const firstName = userLabel.split('@')[0].split(/[.\s_-]+/)[0];
  const greeting = firstName ? firstName[0].toLocaleUpperCase('pt-BR') + firstName.slice(1) : '';
  const initials = userLabel.split('@')[0].split(/[.\s_-]+/).filter(Boolean).map(part => part[0]).join('').slice(0, 2).toUpperCase() || 'OD';
  const selected = formats.find(item => item.id === format)!;

  useEffect(() => { const c = new AbortController(); loadDesigns(c.signal).then(items => { if (!c.signal.aborted) setDesigns(items); }).catch(() => { if (!c.signal.aborted) setDesigns([]); }); return () => c.abort(); }, [loadDesigns]);
  useEffect(() => { if (prompt) return; const timer = window.setInterval(() => setPlaceholder(value => (value + 1) % placeholders.length), 3800); return () => window.clearInterval(timer); }, [prompt]);
  useEffect(() => { const el = input.current; if (!el) return; el.style.height = 'auto'; el.style.height = `${Math.min(el.scrollHeight, 260)}px`; }, [prompt]);
  useEffect(() => { if (!formatOpen) return; const close = (event: MouseEvent) => { if (!menu.current?.contains(event.target as Node)) setFormatOpen(false); }; document.addEventListener('mousedown', close); return () => document.removeEventListener('mousedown', close); }, [formatOpen]);

  async function submit() {
    if (!prompt.trim() || creating) return;
    setCreating(true); setError('');
    try {
      const id = await createDesign(titleFrom(prompt), selected.size);
      try { sessionStorage.setItem(FIRST_MESSAGE_KEY(id), composeFirstMessage(prompt, format)); } catch { /* The editor still opens; the user can resend. */ }
      location.hash = `/design/${id}`;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível começar agora. Tente novamente.');
      setCreating(false);
    }
  }

  return <div className="home-shell">
    <header className="home-top">
      <a className="home-brand" href="#/" aria-label="OutDeck Studio · Início"><BrandMark /><span>outdeck<small>STUDIO</small></span></a>
      <nav className="home-nav" aria-label="Navegação">
        <a href="#/design"><Layers size={17} />Meus projetos</a>
        <a href="#/overview"><LayoutDashboard size={17} />Workspace</a>
      </nav>
      <div className="home-account">
        <span className="home-avatar" title={userLabel}>{initials}</span>
        <button className="home-icon" onClick={onLogout} aria-label="Sair" title="Sair"><LogOut size={18} /></button>
      </div>
    </header>

    <main className="home-main">
      <section className="home-hero" aria-labelledby="home-title">
        <span className="home-pill"><Sparkles size={14} />Agente de design do OutDeck</span>
        <h1 id="home-title">{greeting ? <>O que vamos criar hoje, <em>{greeting}</em>?</> : <>O que vamos <em>criar</em> hoje?</>}</h1>
        <p>Descreva sua ideia. O agente propõe a direção, você aprova, e tudo vira design editável no OutDeck Design.</p>

        <form className={`home-prompt${creating ? ' is-busy' : ''}`} onSubmit={event => { event.preventDefault(); void submit(); }}>
          <label className="sr-only" htmlFor="home-input">Descreva o que você quer criar</label>
          <textarea id="home-input" ref={input} rows={3} value={prompt} disabled={creating} autoFocus
            placeholder={placeholders[placeholder]} onChange={event => setPrompt(event.target.value)}
            onKeyDown={event => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); void submit(); } }} />
          <div className="home-prompt-bar">
            <div className="home-format" ref={menu}>
              <button type="button" className="home-chip" aria-haspopup="listbox" aria-expanded={formatOpen} disabled={creating} onClick={() => setFormatOpen(open => !open)}>
                <selected.icon size={16} />{selected.label}<ChevronDown size={15} />
              </button>
              {formatOpen && <ul role="listbox" aria-label="Formato">{formats.map(item => <li key={item.id}>
                <button type="button" role="option" aria-selected={item.id === format} onClick={() => { setFormat(item.id); setFormatOpen(false); input.current?.focus(); }}>
                  <item.icon size={16} /><span>{item.label}</span>{item.size && <small>{item.size[0]} × {item.size[1]}</small>}
                </button></li>)}</ul>}
            </div>
            <span className="home-hint">Enter para criar · Shift+Enter para nova linha</span>
            <button className="home-send" type="submit" disabled={!prompt.trim() || creating} aria-label="Criar com o agente">
              {creating ? <LoaderCircle className="spin" size={20} /> : <ArrowUp size={20} />}
            </button>
          </div>
        </form>
        {error && <p className="home-error" role="alert">{error}</p>}

        <div className="home-ideas" aria-label="Sugestões">
          {ideas.map(idea => <button key={idea.label} type="button" disabled={creating} onClick={() => { setPrompt(idea.prompt); input.current?.focus(); }}>{idea.label}<ArrowUpRight size={14} /></button>)}
        </div>
      </section>

      <section className="home-recent" aria-labelledby="home-recent-title">
        <div className="home-recent-head">
          <div><span className="home-eyebrow">CONTINUE DE ONDE PAROU</span><h2 id="home-recent-title">Seus projetos</h2></div>
          <a href="#/design">Ver todos<ArrowUpRight size={16} /></a>
        </div>
        {designs === null ? <div className="home-recent-grid">{[0, 1, 2, 3].map(i => <div className="home-card is-loading" key={i} aria-hidden="true" />)}</div>
          : designs.length ? <div className="home-recent-grid">{designs.slice(0, 8).map((item, index) => <a className="home-card" key={item.id} href={`#/design/${item.id}`}>
            <span className={`home-card-cover tone-${index % 4}`} aria-hidden="true"><BrandMark /><b>{item.title.trim()[0]?.toLocaleUpperCase('pt-BR') ?? 'O'}</b></span>
            <span className="home-card-body"><strong>{item.title}</strong><small>{item.artboard_count} {item.artboard_count === 1 ? 'página' : 'páginas'}{item.updated_at ? ` · ${when(item.updated_at)}` : ''}</small></span>
          </a>)}</div>
          : <p className="home-empty">Seus projetos aparecem aqui assim que você criar o primeiro.</p>}
      </section>
    </main>
  </div>;
}
