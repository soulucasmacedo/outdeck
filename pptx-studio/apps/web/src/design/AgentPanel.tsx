import { useEffect, useRef, useState } from "react";
import { ArrowUp, ChevronDown, Sparkles, Square } from "lucide-react";
import { api, apiBase, getApiToken } from "../api";
import { ChatEventParser } from "../studio/chat-stream";
import type { DesignState } from "./types";
import "./agent.css";

type Message = {
  id: string;
  role: "user" | "assistant";
  text: string;
  error?: boolean;
};
type Task = {
  id: string;
  status: string;
  context?: { pending_chart?: unknown; generation_pending?: unknown;edit_scope?:string;proposal?:{id:string;revision:number;status:string;title:string;summary:string;slides:Array<{title:string;layout:string}>;references:Array<{id:string;title:string;revision:number}>} };
};
type ProposalAction={action:'approve'|'revise'|'discard';proposal_id:string;revision:number};
type Activity = {
  phase: string;
  label: string;
  receipt?: { changed: boolean; version: number };
};
export default function AgentPanel({
  designId,
  selected,
  activeArtboard,
  adopt,
  onComplete,
}: {
  designId: string;
  selected: string[];
  activeArtboard?: string;
  adopt: (state: DesignState) => void;
  onComplete?: () => void;
}) {
  const [messages, setMessages] = useState<Message[]>([]),
    [draft, setDraft] = useState(""),
    [busy, setBusy] = useState(false),
    [task, setTask] = useState<Task | null>(null),
    [activity, setActivity] = useState<Activity[]>([]),
    [error, setError] = useState("");
  const abort = useRef<AbortController | null>(null),
    bottom = useRef<HTMLDivElement>(null),
    messageHost=useRef<HTMLDivElement>(null);
  const [scope,setScope]=useState<'auto'|'selection'|'page'|'document'>('auto');
  useEffect(()=>{if(!messageHost.current)return;const observer=new ResizeObserver(()=>bottom.current?.scrollIntoView({block:'nearest'}));observer.observe(messageHost.current);return()=>observer.disconnect();},[]);
  useEffect(() => {
    const controller = new AbortController();
    setMessages([]);
    setError("");
    setTask(null);
    setActivity([]);
    setScope('auto');
    void api<{
      tasks: Task[];
      messages: Array<{
        id: string;
        message: string;
        reply: string;
        error_code?: string;
      }>;
    }>(`/designs/${designId}/agent/tasks`, { signal: controller.signal })
      .then((value) => {
        setTask(value.tasks[0] ?? null);
        setMessages(
          value.messages.flatMap((m) => [
            { id: `${m.id}:user`, role: "user" as const, text: m.message },
            ...(m.reply
              ? [
                  {
                    id: `${m.id}:reply`,
                    role: "assistant" as const,
                    text: m.reply,
                    error: !!m.error_code,
                  },
                ]
              : []),
          ]),
        );
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(e.message);
      });
    return () => {
      controller.abort();
      abort.current?.abort();
    };
  }, [designId]);
  useEffect(() => {
    bottom.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [messages, activity, task?.context?.proposal?.id, task?.context?.proposal?.status]);
  async function send(message = draft,proposal_action?:ProposalAction) {
    if (!message.trim() || busy) return;
    setDraft("");
    setBusy(true);
    setError("");
    setActivity([]);
    const messageId = crypto.randomUUID(),
      replyId = `${messageId}:reply`,
      controller = new AbortController();
    abort.current = controller;
    setMessages((items) => [
      ...items,
      { id: messageId, role: "user", text: message },
    ]);
    let done = false,
      publicReply = false;
    const handle = (event: string, data: string) => {
      const value = JSON.parse(data);
      if (event === "document") adopt(value);
      if (event === "task") setTask(value);
      if (event === "activity")
        setActivity((items) => [...items.slice(-60), value]);
      if (event === "message") {
        publicReply = true;
        setMessages((items) => [
          ...items.filter((m) => m.id !== replyId),
          { id: replyId, role: "assistant", text: value.text },
        ]);
      }
      if (event === "error") {
        setError(value.message);
        if (!publicReply)
          setMessages((items) => [
            ...items.filter((m) => m.id !== replyId),
            {
              id: replyId,
              role: "assistant",
              text: value.message,
              error: true,
            },
          ]);
      }
      if (event === "done") done = true;
    };
    try {
      const response = await fetch(
        `${apiBase}/designs/${designId}/agent/messages`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${getApiToken()}`,
            "Content-Type": "application/json",
            Accept: "text/event-stream",
          },
          body: JSON.stringify({
            message_id: messageId,
            message,
            selection_ids: selected,
            artboard_id: activeArtboard,
            task_id: task?.id,
            ...(scope!=='auto'?{scope}:{}),
            ...(proposal_action?{proposal_action}:{}),
          }),
          signal: controller.signal,
        },
      );
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        throw new Error(body.message || "Não foi possível iniciar o agente.");
      }
      if (
        !response.body ||
        !response.headers.get("Content-Type")?.includes("text/event-stream")
      )
        throw new Error("A conexão do agente não retornou um fluxo válido.");
      const reader = response.body.getReader(),
        parser = new ChatEventParser(),
        decoder = new TextDecoder();
      while (true) {
        const part = await reader.read();
        for (const frame of parser.push(
          decoder.decode(part.value, { stream: !part.done }),
          part.done,
        ))
          handle(frame.event, frame.data);
        if (part.done) break;
      }
      if (!done)
        throw new Error(
          "A conexão terminou antes da confirmação. O documento será recarregado para conferir as etapas salvas.",
        );
      onComplete?.();
    } catch (e) {
      setError(
        controller.signal.aborted
          ? "Pedido interrompido. As etapas já confirmadas foram preservadas."
          : e instanceof Error
            ? e.message
            : "Conexão interrompida.",
      );
      try {
        adopt(await api<DesignState>(`/designs/${designId}`));
      } catch {
        /* Existing document stays visible. */
      }
    } finally {
      if (abort.current === controller) abort.current = null;
      setBusy(false);
    }
  }
  const receipts = activity.filter((a) => a.receipt?.changed);
  return (
    <aside className="design-agent-panel" aria-label="Agente de design">
      <header>
        <Sparkles size={18} />
        <strong>Vamos criar juntos.</strong>
        <span className="design-agent-live">{busy ? 'Em andamento' : 'OutDeck'}</span>
      </header>
      <div className="design-agent-messages" ref={messageHost}>
        {!messages.length && (
          <div className="design-agent-welcome">
            <span>SEU PARCEIRO DE CRIAÇÃO</span>
            <h2>
              O que vamos
              <br />
              criar hoje?
            </h2>
            <p>
              Conte sua ideia. Eu organizo o conteúdo, componho as páginas e
              ajusto o design com você.
            </p>
            <button
              disabled={busy}
              onClick={() =>
                void send(
                  "Crie uma apresentação moderna para apresentar o OutDeck a novos clientes.",
                )
              }
            >
              Apresentar o OutDeck ↗
            </button>
            <button disabled={busy} onClick={()=>setDraft('Quero criar um post para Instagram sobre ')}>Criar um post ↗</button>
          </div>
        )}
        {messages.map((m) => (
          <div
            key={m.id}
            className={`design-agent-message ${m.role}${m.error ? " failed" : ""}`}
          >
            <small>{m.role === "user" ? "VOCÊ" : "OUTDECK"}</small>
            <p>{m.text}</p>
          </div>
        ))}

        {busy && <div className="design-agent-working" role="status"><span />{[...activity].reverse().find(a=>a.phase!=='rejected')?.label || 'Entendendo sua ideia…'}</div>}
        {activity.length > 0 && !busy && (
          <details className="design-agent-activity">
            <summary>
              <ChevronDown size={13} />
              {receipts.length ? 'Ver o que mudou' : 'Detalhes desta tentativa'}
            </summary>
            {activity.map((a, i) => (
              <div key={i} className={a.phase}>
                <i />
                {a.label}
                {a.receipt?.changed && <span>v{a.receipt.version}</span>}
              </div>
            ))}
          </details>
        )}
        {error && (
          <p className="design-agent-error" role="alert">
            {error}
          </p>
        )}
        <div ref={bottom} />
      </div>
        {task?.context?.proposal?.status==='proposed'&&<section className="design-proposal" aria-label="Aprovar direção de arte"><span>DIREÇÃO DE ARTE · V{task.context.proposal.revision}</span><h3>{task.context.proposal.title}</h3><p>O plano está salvo. A construção começa quando você aprovar esta versão.</p><details><summary>Ver plano de {task.context.proposal.slides.length} páginas</summary><ol>{task.context.proposal.slides.map((slide,i)=><li key={i}>{slide.title}</li>)}</ol>{task.context.proposal.references.length>0&&<p>Referências: {task.context.proposal.references.map(r=>r.title).join(' · ')}</p>}</details><div><button type="button" className="proposal-approve" disabled={busy} onClick={()=>void send('Aprovar e criar',{action:'approve',proposal_id:task.context!.proposal!.id,revision:task.context!.proposal!.revision})}>Aprovar e criar</button><button type="button" disabled={busy} onClick={()=>void send('Quero revisar a direção',{action:'revise',proposal_id:task.context!.proposal!.id,revision:task.context!.proposal!.revision})}>Revisar direção</button><button type="button" disabled={busy} onClick={()=>void send('Descartar proposta',{action:'discard',proposal_id:task.context!.proposal!.id,revision:task.context!.proposal!.revision})}>Descartar</button></div></section>}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void send();
        }}
      >
        <label className="design-agent-scope">Alcance<select aria-label="Alcance da edição" value={scope} onChange={e=>setScope(e.target.value as typeof scope)} disabled={busy}><option value="auto">Pela conversa</option><option value="selection">Seleção</option><option value="page">Página</option><option value="document">Apresentação</option></select></label>
        <span>
          {scope==='document'||(scope==='auto'&&task?.context?.edit_scope==='document')
            ? 'Último alcance: apresentação inteira'
            : selected.length
            ? `${selected.length} elemento${selected.length>1?'s':''} como contexto`
            : activeArtboard
              ? "Conversando sobre a página atual"
              : "Documento completo"}
        </span>
        <textarea
          aria-label="Mensagem para o agente"
          placeholder="Peça uma mudança ou conte uma ideia…"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              void send();
            }
          }}
        />
        <footer>
          <small>
            {task?.status === "waiting"
              ? "Seu pedido ficou salvo"
              : "Enter envia · Shift + Enter quebra a linha"}
          </small>
          {busy ? (
            <button
              type="button"
              aria-label="Interromper agente"
              onClick={() => abort.current?.abort()}
            >
              <Square size={14} />
            </button>
          ) : (
            <button aria-label="Enviar mensagem" disabled={!draft.trim()}>
              <ArrowUp size={17} />
            </button>
          )}
        </footer>
      </form>
    </aside>
  );
}
