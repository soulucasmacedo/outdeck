import { DesignError } from "./design-core.js";
import { decodeJsonObject, type ChatMessage } from "./llm.js";
import { designFunctions } from "./design-agent-functions.js";
import {designReadOnlyExtensions} from './design-tool-extensions.js';
import { mkdir, writeFile } from "node:fs/promises";
import { resolve, sep } from "node:path";
import {publicDesignModelText} from './design-model-public-text.js';
import {reserveAcceptanceCall} from './design-ai-budget.js';
import { randomUUID } from "node:crypto";
import {workerFailovers,availableAiProviders,recordAiRejection,classifyAiRejection,type AiProvider} from './ai-account-router.js';

export type DesignModelKind = "chat" | "generation";
type DesignProvider = AiProvider;

function externalProvider(kind:DesignModelKind,fallback=false):DesignProvider|undefined {
  const prefix=`DESIGN_AI_${kind.toUpperCase()}_${fallback?'FALLBACK_':''}`;
  const url=process.env[`${prefix}URL`]?.trim(),token=process.env[`${prefix}API_KEY`]?.trim(),model=process.env[`${prefix}MODEL`]?.trim();
  if(!url&&!token&&!model)return;
  if(!url||!token||!model)throw new DesignError(503,'DESIGN_AI_CONFIG','A configuração alternativa de IA precisa de endereço, chave e modelo.');
  let parsed:URL;
  try{parsed=new URL(url);}catch{throw new DesignError(503,'DESIGN_AI_CONFIG','O endereço configurado para a IA é inválido.');}
  if(parsed.protocol!=='https:'||parsed.username||parsed.password||parsed.search||parsed.hash)
    throw new DesignError(503,'DESIGN_AI_CONFIG','O endereço alternativo de IA deve usar HTTPS sem credenciais na URL.');
  return {url:parsed.toString(),token,model,workspace:process.env[`${prefix}WORKSPACE_ID`]?.trim()||undefined,workers:false};
}

function designProviders(kind:DesignModelKind):DesignProvider[]{
  const primary=externalProvider(kind),fallback=externalProvider(kind,true);
  if(primary)return fallback?[primary,fallback]:[primary];
  const prefix=kind==='generation'?'WORKERS_AI_GENERATION_':'WORKERS_AI_';
  const account=process.env[`${prefix}ACCOUNT_ID`],token=process.env[`${prefix}API_TOKEN`]||(kind==='chat'?process.env.TOKEN_WORKERAI:undefined);
  const model=process.env[`${prefix}MODEL`]||process.env.WORKERS_AI_MODEL||'@cf/openai/gpt-oss-120b';
  if(!account||!token)throw new DesignError(503,'DESIGN_AI_NOT_CONFIGURED',kind==='generation'?'A conta de geração ainda não foi configurada. O briefing foi preservado.':'A conta de conversa ainda não foi configurada.');
  const workers={url:`https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(account)}/ai/v1/chat/completions`,token,model,workers:true,account,label:kind==='generation'?'GENERATION':'PRIMARY'};
  return [workers,...workerFailovers(kind,workers),...(fallback?[fallback]:[])];
}

/** Keep the public explanation useful without exposing provider payloads or credentials. */
export function designProviderFailure(status: number, body: any): DesignError {
  if(status===401||status===403)return new DesignError(503,'DESIGN_AI_ACCESS','O provedor recusou o acesso da conta de IA. É necessário revisar a configuração de acesso.');
  const errors = Array.isArray(body?.errors) ? body.errors : body?.error ? [body.error] : [];
  const codes = new Set(errors.map((error: any) => String(error?.code ?? "")));
  const message = errors.map((error: any) => String(error?.message ?? "")).join(" ").toLowerCase();
  if (codes.has("3036") || /\bquota\b|\bcota\b|daily free allocation|daily.*(?:limit|exhaust)/.test(message))
    return new DesignError(503, "DESIGN_AI_QUOTA", "A conta de IA atingiu seu limite de uso. Seu pedido foi preservado para continuar quando houver disponibilidade.");
  if (codes.has("3040") || /out of capacity|at capacity|model.*busy/.test(message))
    return new DesignError(503, "DESIGN_AI_BUSY", "O modelo de IA está sem capacidade no momento. Seu pedido foi preservado para tentar novamente.");
  if (status === 429)
    return new DesignError(429, "DESIGN_AI_RATE_LIMIT", "O provedor recebeu muitas solicitações em pouco tempo. Aguarde um momento e continue o pedido.");
  if (status === 401 || status === 403)
    return new DesignError(503, "DESIGN_AI_ACCESS", "O provedor recusou o acesso da conta de IA. É necessário revisar a configuração de acesso.");
  if (status >= 400 && status < 500)
    return new DesignError(502, "DESIGN_AI_REQUEST", "O provedor não aceitou o formato da solicitação. Seu pedido e as alterações confirmadas foram preservados.");
  return new DesignError(503, "DESIGN_AI_UNAVAILABLE", "O serviço de IA está indisponível no momento. Seu pedido e as alterações confirmadas foram preservados.");
}
/** Bounded failover only after explicit rejection; never replay uncertain requests. */
export async function designAgentModel(
  messages: ChatMessage[],
  kind: DesignModelKind,
  signal?: AbortSignal,
): Promise<Record<string, unknown>> {
  if(signal?.aborted)throw new DesignError(499,'DESIGN_CANCELLED','Pedido interrompido. As alterações confirmadas foram preservadas.');
  const configured=designProviders(kind),providers=await availableAiProviders(configured);
  const context=[...messages].reverse().flatMap(message=>{
    if(message.role!=='user')return[];
    try{const value=JSON.parse(message.content);return typeof value.text_edit_only==='boolean'?[value]:[];}catch{return[];}
  })[0];
  let availableFunctions=context?.text_edit_only?designFunctions.filter(tool=>tool.function.name==='edit_text'):designFunctions;
  if(context?.discussion_only)availableFunctions=availableFunctions.filter(tool=>['inspect_scene','search_images',...designReadOnlyExtensions].includes(tool.function.name));
  if(context?.creation_request)availableFunctions=availableFunctions.filter(tool=>tool.function.name!=='start_creation');
  else availableFunctions=availableFunctions.filter(tool=>tool.function.name!=='plan_creation');
  if(context?.free_composition_required)availableFunctions=availableFunctions.filter(tool=>!['compose_deck','compose_slide'].includes(tool.function.name));
  if(kind==='generation'&&context?.free_composition_required&&context?.creation_request&&!context?.discussion_only){
    // Scene creation needs resources and composition, not tools for modifying
    // objects that do not exist yet. Editing keeps the full original toolbox.
    const creationTools=new Set(['compose_scene','compose_reference_scene','search_images','use_image','remove_background','search_svgs','search_fonts','search_palettes','search_textures','list_reference_images','create_chartjs']);
    availableFunctions=availableFunctions.filter(tool=>creationTools.has(tool.function.name));
    if(context?.planning_required)availableFunctions=designFunctions.filter(tool=>tool.function.name==='plan_creation');
    // Reference graphs are optional aids. Complex masks, photo layers and
    // original editorial systems keep the unrestricted native scene route.
  }
  if(context?.approval_required)availableFunctions=availableFunctions.map(tool=>tool.function.name==='compose_deck'?{...tool,function:{...tool.function,parameters:{...tool.function.parameters,required:[...new Set([...tool.function.parameters.required,'direction'])]}}}:tool);
  let body:any,model='';
  for(let index=0;index<providers.length;index++){
    const provider=providers[index],timeout=AbortSignal.timeout(120_000);
    model=provider.model;
    if(signal?.aborted)throw new DesignError(499,'DESIGN_CANCELLED','Pedido interrompido. As alterações confirmadas foram preservadas.');
    await reserveAcceptanceCall(kind,model);
    const response=await fetch(provider.url,{
      method:'POST',
      headers:{Authorization:`Bearer ${provider.token}`,'Content-Type':'application/json',...(provider.workspace?{'anthropic-workspace-id':provider.workspace}:{})},
      body:JSON.stringify({
        model,messages,
        ...(provider.workers?{temperature:kind==='generation'?0.55:0.25}:{}),
        max_tokens:context?.planning_required?4000:kind==='generation'?(context?.creation_progress?10000:8000):4000,
        ...(provider.workers&&model.includes('gpt-oss')?{reasoning_effort:context?.planning_required?'low':process.env.WORKERS_AI_REASONING_EFFORT||(kind==='generation'?'medium':'low')}:{}),
        stream:false,tools:availableFunctions,tool_choice:'auto',
      }),
      signal:signal?AbortSignal.any([signal,timeout]):timeout,
    }).catch((error:unknown)=>{
      if(signal?.aborted)throw new DesignError(499,'DESIGN_CANCELLED','Pedido interrompido. As alterações confirmadas foram preservadas.');
      if(timeout.aborted||(error instanceof Error&&error.name==='TimeoutError'))throw new DesignError(504,'DESIGN_AI_TIMEOUT','O modelo demorou demais para responder. Seu pedido e as alterações confirmadas foram preservados.');
      throw new DesignError(502,'DESIGN_AI_NETWORK','Não foi possível conectar ao serviço de IA. Seu pedido e as alterações confirmadas foram preservados.');
    });
    try{body=await response.json();}
    catch{
      if(signal?.aborted)throw new DesignError(499,'DESIGN_CANCELLED','Pedido interrompido. As alterações confirmadas foram preservadas.');
      if(timeout.aborted)throw new DesignError(504,'DESIGN_AI_TIMEOUT','O modelo demorou demais para responder. Seu pedido e as alterações confirmadas foram preservados.');
      if(!response.ok){const error=designProviderFailure(response.status,{}),reason=classifyAiRejection(response.status,{});if(configured.length>1&&reason&&['quota','rate_limit','busy','unavailable'].includes(reason)){await recordAiRejection(provider,reason,response.headers.get('retry-after'));if(index<providers.length-1)continue;}throw error;}
      throw new DesignError(502,'DESIGN_AI_PROTOCOL','O provedor retornou uma resposta incompleta. Nenhum comando foi aplicado; o briefing foi preservado.');
    }
    if(!body||typeof body!=='object')throw new DesignError(502,'DESIGN_AI_PROTOCOL','O provedor retornou uma resposta incompleta. Nenhum comando foi aplicado; o briefing foi preservado.');
    if(!response.ok||body.success===false||body.error||body.errors?.length){
      const error=designProviderFailure(response.status,body);
      const reason=classifyAiRejection(response.status,body);if(configured.length>1&&reason&&['quota','rate_limit','busy','unavailable'].includes(reason))await recordAiRejection(provider,reason,response.headers.get('retry-after'));
      if(index<providers.length-1&&['DESIGN_AI_QUOTA','DESIGN_AI_RATE_LIMIT','DESIGN_AI_BUSY','DESIGN_AI_UNAVAILABLE'].includes(error.code))continue;
      throw error;
    }
    break;
  }
  const choice = body.choices?.[0] ?? body.result?.choices?.[0];
  if(!choice&&!body.result?.response&&!body.result?.content)
    throw new DesignError(502,'DESIGN_AI_PROTOCOL','O provedor retornou uma resposta incompleta. Nenhum comando foi aplicado; o briefing foi preservado.');
  if (choice?.finish_reason === "length")
    throw new DesignError(
      502,
      "DESIGN_AI_LENGTH",
      "A resposta ficou incompleta e nenhum comando parcial foi aplicado.",
    );
  const message = choice?.message ?? body.result ?? {};
  const content = message.content ?? message.response ?? "";
  const calls = message.tool_calls ?? [];
  const publicContent=publicDesignModelText(content);
  // Acceptance captures only final output/tool proposals, never tokens or private reasoning.
  const capture = process.env.DESIGN_AI_CAPTURE_DIR;
  if (process.env.DESIGN_STUDIO_ACCEPTANCE === "1" && capture) {
    const storage = resolve(process.env.OUTDECK_STORAGE_ROOT ?? "/app/storage");
    const directory = resolve(capture);
    if (directory.startsWith(storage + sep))
      try {
        await mkdir(directory, { recursive: true, mode: 0o700 });
        await writeFile(
          resolve(directory, `${Date.now()}-${kind}-${randomUUID()}.json`),
          JSON.stringify({
            model,
            kind,
            content:publicContent,
            tool_calls: calls,
            finish_reason: choice?.finish_reason,
            usage: body.usage ?? body.result?.usage,
          }),
          { mode: 0o600, flag: "wx" },
        );
      } catch {
        /* Optional private diagnostics must not break an otherwise valid turn. */
      }
  }
  if (
    typeof content !== "string" ||
    content.length > 600_000 ||
    !Array.isArray(calls) ||
    calls.length > 16
  )
    throw new DesignError(
      502,
      "DESIGN_AI_RESPONSE",
      "O modelo não retornou uma proposta completa.",
    );
  const reply = publicContent;
  if(!reply&&!calls.length&&/<\|(?:channel|meta_sep|start|im_start|call|ghissue)\|>/.test(content))
    throw new DesignError(502,'DESIGN_AI_PROTOCOL','O provedor retornou uma resposta de protocolo incompleta. Nenhum comando foi aplicado; o briefing foi preservado.');
  if (calls.length) {
    const tools = calls.map((call: any) => {
      const fn = call?.function ?? call;
      if (!availableFunctions.some((tool) => tool.function.name === fn?.name))
        throw new DesignError(
          422,
          "DESIGN_TOOL_DENIED",
          "O modelo pediu uma ferramenta indisponível.",
        );
      let args: any;
      try {
        args =
          typeof fn.arguments === "string"
            ? JSON.parse(fn.arguments)
            : fn.arguments;
      } catch {
        throw new DesignError(
          422,
          "DESIGN_TOOL_ARGUMENTS",
          "Os argumentos da ferramenta ficaram incompletos; nada foi executado.",
        );
      }
      if (
        !args ||
        typeof args !== "object" ||
        Array.isArray(args) ||
        Object.hasOwn(args, "name")
      )
        throw new DesignError(
          422,
          "DESIGN_TOOL_ARGUMENTS",
          "A ferramenta retornou argumentos inválidos.",
        );
      return { name: fn.name, ...args };
    });
    return {
      reply:reply.length<=12000?reply:'',
      tools,
      call_ids: calls.map((call:any,index:number)=>typeof call.id==='string'?call.id:`call_${index}`),
      done: !tools.some((tool) =>
        ["start_creation", "inspect_scene", "search_images",...designReadOnlyExtensions].includes(tool.name),
      ),
    };
  }
  // Accept the old validated envelope during migration; ordinary conversation is text.
  if (reply.startsWith("{") || reply.startsWith("```"))
    try {
      const parsed = decodeJsonObject(reply);
      if (
        Object.keys(parsed).every((key) =>
          ["reply", "tools", "done"].includes(key),
        ) &&
        (typeof parsed.reply === "string" || Array.isArray(parsed.tools))
      )
        return {...parsed,...(typeof parsed.reply==='string'?{reply:publicDesignModelText(parsed.reply)}:{})};
    } catch {
      /* A conversational answer does not need to be JSON. */
    }
  if(reply.length>12000)throw new DesignError(502,'DESIGN_AI_RESPONSE','O modelo retornou uma resposta inválida para este turno. Nenhum comando foi aplicado; o briefing foi preservado para continuar.');
  return { reply, tools: [], done: true };
}
