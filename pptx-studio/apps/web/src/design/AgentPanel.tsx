import { useEffect, useRef, useState } from "react";
import { ArrowUp, ChevronDown, Download, Paperclip, Sparkles, Square, X } from "lucide-react";
import { api, apiBase, downloadBlob, getApiToken } from "../api";
import { ChatEventParser } from "../studio/chat-stream";
import type { AgentStart, DesignState, PendingReference } from "./types";
import { readReferenceImages } from './reference-files';
import { MAX_DESIGN_MESSAGE_CHARACTERS } from '@outdeck/design-model';
import "./agent.css";

type Attachment={id:string;name:string;mime:string;size:number;preview?:string};
type ExportArtifact={id:string;message_id:string;filename:string;format:string;source_version:number;bytes:number;expires_at:string;warnings:Array<{message?:string}|string>};
type EditReport={id:string;request:string;status:string;verified:number;total:number;targets:Array<{artboard_id:string;name:string;status:string;reason?:string;preview?:ProposalImage;review?:{summary:string;issues:string[]}}>};
type ProposalImage={artboard_id:string;title:string;width:number;height:number;artifact:ExportArtifact};
function ProposalPreview({designId,preview}:{designId:string;preview:ProposalImage}){
  const [source,setSource]=useState(''),[error,setError]=useState('');
  const dialog=useRef<HTMLDialogElement>(null);
  useEffect(()=>{
    const controller=new AbortController();let url='';setSource('');setError('');
    void downloadBlob(`${apiBase}/designs/${designId}/exports/${preview.artifact.id}`,controller.signal).then(blob=>{if(controller.signal.aborted)return;url=URL.createObjectURL(blob);setSource(url);}).catch(()=>{if(!controller.signal.aborted)setError('Não foi possível abrir esta prévia.');});
    return()=>{controller.abort();if(url)URL.revokeObjectURL(url);};
  },[designId,preview.artifact.id]);
  return <figure className="design-proposal-image">
    <figcaption>{preview.title}</figcaption>
    {source?<><button type="button" aria-label={`Ampliar prévia: ${preview.title}`} onClick={()=>dialog.current?.showModal()}><img src={source} alt={`Prévia da composição: ${preview.title}`}/><span>Ampliar</span></button><dialog ref={dialog} className="design-proof-dialog" aria-label={`Prévia: ${preview.title}`}><button type="button" onClick={()=>dialog.current?.close()}>Fechar</button><img src={source} alt={`Composição proposta: ${preview.title}`}/></dialog></>:<p role="status">{error||'Abrindo a composição…'}</p>}
  </figure>;
}
function ArtifactDownload({designId,artifact}:{designId:string;artifact:ExportArtifact}){
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  const expired=Date.parse(artifact.expires_at)<=Date.now();
  async function save(){
    setBusy(true);setError('');
    try{
      const blob=await downloadBlob(`${apiBase}/designs/${designId}/exports/${artifact.id}`,AbortSignal.timeout(180000));
      const url=URL.createObjectURL(blob),link=document.createElement('a');link.href=url;link.download=artifact.filename;link.click();setTimeout(()=>URL.revokeObjectURL(url),30000);
    }catch(e){setError(e instanceof Error?e.message:'Não foi possível baixar.');}finally{setBusy(false);}
  }
  return <div className="design-chat-download"><button type="button" disabled={busy||expired} onClick={()=>void save()}><Download size={16}/>{busy?'Baixando…':expired?'Download expirado':`Baixar ${artifact.format.toUpperCase()}`}</button><small>Versão {artifact.source_version} · {Math.ceil(artifact.bytes/1024)} KB · disponível por 24 horas</small>{artifact.warnings.length>0&&<details><summary>Avisos de exportação</summary>{artifact.warnings.map((warning,i)=><p key={i}>{typeof warning==='string'?warning:warning.message}</p>)}</details>}{error&&<p role="alert">{error}</p>}</div>;
}
function ReferenceThumbnail({designId,image}:{designId:string;image:Attachment}){
  const [source,setSource]=useState(image.preview??'');
  useEffect(()=>{
    if(image.preview){setSource(image.preview);return;}
    const controller=new AbortController();let url='';
    void downloadBlob(`${apiBase}/designs/${designId}/agent/attachments/${image.id}`,controller.signal).then(blob=>{if(controller.signal.aborted)return;url=URL.createObjectURL(blob);setSource(url);}).catch(()=>{});
    return()=>{controller.abort();if(url)URL.revokeObjectURL(url);};
  },[designId,image.id,image.preview]);
  return <figure className="design-chat-reference">{source&&<img src={source} alt={`Referência: ${image.name}`} />}<figcaption><strong>Referência visual</strong><span>{image.name}</span></figcaption></figure>;
}
type Message = {
  id: string;
  role: "user" | "assistant";
  text: string;
  error?: boolean;
  attachments?:Attachment[];
};
type Task = {
  id: string;
  status: string;
  context?: { edit_contract?:EditReport; artifacts?:ExportArtifact[]; pending_chart?: unknown; pending_visual_reference?:string; generation_pending?: unknown;edit_scope?:string;creative_draft?:{title:string;previews:ProposalImage[];issues:Array<{code:string;message:string}>};proposal?:{id:string;revision:number;status:string;title:string;summary:string;slides:Array<{title:string;layout:string}>;references:Array<{id:string;title:string;revision:number}>;previews?:ProposalImage[]} };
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
  initialRequest,
  onInitialConsumed,
}: {
  designId: string;
  selected: string[];
  activeArtboard?: string;
  adopt: (state: DesignState) => void;
  onComplete?: () => void;
  initialRequest?: AgentStart | null;
  onInitialConsumed?: (requestId: string) => void;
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
  const [editProofsOpen,setEditProofsOpen]=useState(false);
  const [artifacts,setArtifacts]=useState<ExportArtifact[]>([]);
  const [references,setReferences]=useState<PendingReference[]>([]),[vision,setVision]=useState<{enabled:boolean;licenseAccepted:boolean;licenseReady?:boolean}|null>(null);
  const [loadState,setLoadState]=useState<'loading'|'ready'|'failed'>('loading');
  const initialHandled=useRef<string|null>(null);
  const visionReady=!!vision?.enabled&&(vision.licenseReady??vision.licenseAccepted);
  const fileInput=useRef<HTMLInputElement>(null),activeDesign=useRef(designId);
  useEffect(()=>{if(!messageHost.current)return;const observer=new ResizeObserver(()=>bottom.current?.scrollIntoView({block:'nearest'}));observer.observe(messageHost.current);return()=>observer.disconnect();},[]);
  useEffect(() => {
    const controller = new AbortController();
    const timeout = window.setTimeout(() => {
      setError('A conversa demorou para abrir. Tente novamente.');setLoadState('failed');controller.abort();
    }, 15000);
    activeDesign.current=designId;
    setLoadState('loading');
    setDraft('');setReferences([]);setVision(null);setBusy(false);
    setMessages([]);
    setArtifacts([]);
    setError("");
    setTask(null);
    setActivity([]);
    setScope('auto');
    void api<{
      tasks: Task[];
      attachments?:Attachment[];
      vision?:{enabled:boolean;licenseAccepted:boolean;licenseReady?:boolean};
      messages: Array<{
        id: string;
        message: string;
        reply: string;
        error_code?: string;
        attachment_ids?:string[];
      }>;
    }>(`/designs/${designId}/agent/tasks`, { signal: controller.signal })
      .then((value) => {
        if(controller.signal.aborted)return;
        setLoadState('ready');
        setVision(value.vision??null);
        setTask(value.tasks[0] ?? null);
        setArtifacts([...new Map(value.tasks.flatMap(task=>task.context?.artifacts??[]).map(item=>[item.id,item])).values()].sort((a,b)=>Date.parse(a.expires_at)-Date.parse(b.expires_at)).slice(-20));
        setMessages(
          value.messages.flatMap((m) => [
            { id: `${m.id}:user`, role: "user" as const, text: m.message,attachments:(m.attachment_ids??[]).flatMap(id=>value.attachments?.filter(a=>a.id===id)??[]) },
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
        if (!controller.signal.aborted) {setError(e.message);setLoadState('failed');}
      }).finally(() => window.clearTimeout(timeout));
    return () => {
      window.clearTimeout(timeout);
      controller.abort();
      abort.current?.abort();
    };
  }, [designId]);
  useEffect(() => {
    bottom.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [messages, activity, task?.context?.proposal?.id, task?.context?.proposal?.status]);
  async function chooseReferences(files:File[]){
    if(!files.length||busy)return;
    const current=designId;
    try{
      const chosen=await readReferenceImages(files,references);
      if(activeDesign.current===current){setReferences(chosen);setError('');}
    }catch(e){setError(e instanceof Error?e.message:'Não foi possível abrir a imagem.');}
  }
  async function send(message = draft,proposal_action?:ProposalAction,retryReferenceId?:string,initialReferences?:PendingReference[]) {
    if(proposal_action&&references.length){setError('Envie as novas referências para revisar a direção ou remova os anexos antes de aprovar.');return;}
    const attached=proposal_action||retryReferenceId?[]:(initialReferences??references);
    if ((!message.trim()&&!attached.length&&!retryReferenceId) || busy) return;
    message=message.trim()||'Use esta referência visual para orientar o briefing e a direção de arte.';
    if(message.length>MAX_DESIGN_MESSAGE_CHARACTERS){setDraft(message);if(attached.length)setReferences(attached);setError(`A mensagem tem ${message.length.toLocaleString('pt-BR')} caracteres; o limite é ${MAX_DESIGN_MESSAGE_CHARACTERS.toLocaleString('pt-BR')}. Seu texto foi preservado para edição.`);return;}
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
    let accepted=false;
    const handle = (event: string, data: string) => {
      if(activeDesign.current!==designId)return;
      const value = JSON.parse(data);
      if (event === "document") adopt(value);
      if (event === "artifact") setArtifacts(items=>[...items.filter(item=>item.id!==value.id),value].slice(-20));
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
      const attachments:Attachment[]=[];
      if(attached.length){
        setActivity([{phase:'uploading',label:'Anexando referências visuais'}]);
        for(const reference of attached){
          const attachment=(await api<{attachment:Attachment}>(`/designs/${designId}/agent/attachments`,{method:'POST',body:JSON.stringify(reference),signal:controller.signal})).attachment;
          attachments.push({...attachment,preview:reference.data_url});
        }
        setMessages(items=>items.map(item=>item.id===messageId?{...item,attachments}:item));
      }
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
            ...(attachments.length?{attachment_ids:attachments.map(item=>item.id)}:retryReferenceId?{attachment_ids:[retryReferenceId]}:{}),
          }),
          signal: controller.signal,
        },
      );
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        throw new Error(body.message || "Não foi possível iniciar o agente.");
      }
      accepted=true;if(attached.length)setReferences([]);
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
      if(activeDesign.current!==designId)return;
      if(!accepted){setDraft(message);if(attached.length)setReferences(attached);setMessages(items=>items.filter(item=>item.id!==messageId));}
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
      if(activeDesign.current===designId)setBusy(false);
    }
  }
  useEffect(() => {
    if (!initialRequest || initialRequest.designId !== designId || loadState === 'loading' || initialHandled.current === initialRequest.requestId) return;
    const timer = window.setTimeout(() => {
      initialHandled.current = initialRequest.requestId;
      onInitialConsumed?.(initialRequest.requestId);
      if (loadState === 'failed' || (initialRequest.references.length > 0 && !visionReady)) {
        setDraft(initialRequest.message);setReferences(initialRequest.references);
        if (loadState !== 'failed') setError('A leitura de referências está indisponível. Remova as imagens para enviar sua ideia em texto.');
        return;
      }
      void send(initialRequest.message, undefined, undefined, initialRequest.references);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [initialRequest, designId, loadState, visionReady]);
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
            {m.attachments?.map(image=><ReferenceThumbnail key={image.id} designId={designId} image={image}/>)}
          </div>
        ))}

        {task?.context?.edit_contract&&(()=>{
          const report=task.context.edit_contract,uncertain=report.targets.some(target=>target.status==='uncertain');
          return <section className="design-edit-report" aria-label="Verificação da edição">
            <h3>{report.verified} de {report.total} páginas verificadas</h3>
            <progress aria-label="Páginas verificadas" max={report.total} value={report.verified}/>
            <p>{report.status==='verified'?'Todas as páginas deste pedido foram conferidas.':'O pedido ainda tem páginas pendentes.'}</p>
            {report.status!=='verified'&&!busy&&<><button type="button" onClick={()=>void send(uncertain?'reanalisar capturas':'continue')}>{uncertain?'Reanalisar capturas':'Concluir páginas pendentes'}</button>{uncertain&&<p>Reanalisar solicita uma nova leitura visual das páginas não confirmadas.</p>}</>}
            <details onToggle={event=>setEditProofsOpen(event.currentTarget.open)}><summary>Conferir capturas e pendências</summary>{report.targets.map(target=><article key={target.artboard_id}>
              <strong>{target.name}</strong><span>{{verified:'Verificada',pending:'Pendente',changed:'Aguardando captura',rejected:'Precisa de ajuste',blocked:'Bloqueada',uncertain:'Não confirmada'}[target.status]??target.status}</span>
              {target.reason&&<p>{target.reason}</p>}{target.review&&<p>{target.review.summary}</p>}{editProofsOpen&&target.preview&&<ProposalPreview designId={designId} preview={target.preview}/>}</article>)}</details>
          </section>;
        })()}
        {artifacts.map(artifact=><ArtifactDownload key={artifact.id} designId={designId} artifact={artifact}/>)}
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
        {task?.context?.pending_visual_reference&&!busy&&<div className="design-reference-recovery" role="status"><p>Não consegui interpretar a última referência. Você pode tentar novamente ou seguir com o que já contou.</p><div><button type="button" onClick={()=>void send('continue',undefined,task.context!.pending_visual_reference)}>Tentar novamente</button><button type="button" onClick={()=>void send('continuar sem essa imagem')}>Continuar sem imagem</button></div></div>}
        {task?.context?.proposal?.status==='proposed'&&!!task.context.proposal.previews?.length&&<section className="design-proposal-images" aria-label="Revisar composições propostas"><h3>Veja a direção ganhar forma</h3><p>Amplie as páginas e diga o que precisa mudar antes de aprovar.</p>{task.context.proposal.previews.map(preview=><ProposalPreview key={preview.artboard_id+preview.artifact.id} designId={designId} preview={preview}/>)}</section>}
        {task?.context?.creative_draft&&task.context.proposal?.status!=='proposed'&&<section className="design-proposal-images" aria-label="Rascunho em revisão"><h3>{task.context.creative_draft.title}</h3><p>Rascunho em revisão. A composição ainda precisa de ajustes.</p><ul>{task.context.creative_draft.issues.map((issue,index)=><li key={index}>{issue.code==='COMPOSITION_VISIBLE_OVERLAP_MISSING'?'A imagem e o título ainda não se cruzam como a direção propõe.':issue.message}</li>)}</ul>{task.context.creative_draft.previews.map(preview=><ProposalPreview key={preview.artboard_id+preview.artifact.id} designId={designId} preview={preview}/>)}</section>}
        <div ref={bottom} />
      </div>
        {task?.context?.proposal?.status==='proposed'&&<section className="design-proposal" aria-label="Aprovar direção de arte"><span>DIREÇÃO DE ARTE · V{task.context.proposal.revision}</span><h3>{task.context.proposal.title}</h3><p>O plano está salvo. A construção começa quando você aprovar esta versão.</p><details><summary>Ver plano de {task.context.proposal.slides.length} páginas</summary><ol>{task.context.proposal.slides.map((slide,i)=><li key={i}>{slide.title}</li>)}</ol>{task.context.proposal.references.length>0&&<p>Referências: {task.context.proposal.references.map(r=>r.title).join(' · ')}</p>}</details><div><button type="button" className="proposal-approve" disabled={busy} onClick={()=>void send('Aprovar e criar',{action:'approve',proposal_id:task.context!.proposal!.id,revision:task.context!.proposal!.revision})}>Aprovar e criar</button><button type="button" disabled={busy} onClick={()=>void send('Quero revisar a direção',{action:'revise',proposal_id:task.context!.proposal!.id,revision:task.context!.proposal!.revision})}>Revisar direção</button><button type="button" disabled={busy} onClick={()=>void send('Descartar proposta',{action:'discard',proposal_id:task.context!.proposal!.id,revision:task.context!.proposal!.revision})}>Descartar</button></div></section>}
      <form
        onDragOver={e=>{if(e.dataTransfer.types.includes('Files'))e.preventDefault();}}
        onDrop={e=>{if(!e.dataTransfer.files.length)return;e.preventDefault();if(visionReady)void chooseReferences(Array.from(e.dataTransfer.files));}}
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
          disabled={!!initialRequest}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onPaste={e=>{const files=Array.from(e.clipboardData.files).filter(file=>file.type.startsWith('image/'));if(files.length&&visionReady){e.preventDefault();void chooseReferences(files);}}}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void send();
            }
          }}
        />
        {references.map((reference,index)=><div className="design-reference-pending" key={`${reference.name}-${index}`}><img src={reference.data_url} alt="Referência pronta para enviar"/><div><strong>{reference.name}</strong><small>Será analisada ao enviar a mensagem.</small></div><button type="button" aria-label={`Remover referência ${reference.name}`} disabled={busy} onClick={()=>setReferences(items=>items.filter((_,i)=>i!==index))}><X size={14}/></button></div>)}
        <input ref={fileInput} type="file" hidden multiple aria-label="Imagens de referência" accept="image/png,image/jpeg,image/webp" onChange={e=>{void chooseReferences(Array.from(e.target.files??[]));e.target.value='';}}/>
        <footer>
          <button type="button" className="design-attach-reference" aria-label="Anexar referência visual" disabled={busy||!!initialRequest||!visionReady} title={visionReady?'PNG, JPG ou WebP · até 8 MB por imagem':'Leitura visual indisponível neste momento'} onClick={()=>fileInput.current?.click()}><Paperclip size={16}/></button>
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
            <button aria-label="Enviar mensagem" disabled={!!initialRequest||(!draft.trim()&&!references.length)}>
              <ArrowUp size={17} />
            </button>
          )}
        </footer>
        {visionReady&&<small className="design-vision-notice">Até 8 referências por mensagem · PNG, JPG ou WebP · até 8 MB cada</small>}
      </form>
    </aside>
  );
}
