import { DesignError } from "./design-core.js";
import { decodeJsonObject, type ChatMessage } from "./llm.js";
import { designFunctions } from "./design-agent-functions.js";
import {designReadOnlyExtensions} from './design-tool-extensions.js';
import { mkdir, writeFile } from "node:fs/promises";
import { resolve, sep } from "node:path";
import {publicDesignModelText} from './design-model-public-text.js';
import { randomUUID } from "node:crypto";

export type DesignModelKind = "chat" | "generation";
/** Optional durable acceptance cap: reserve before HTTP, including failed provider attempts. */
async function reserveAcceptanceCall(kind:DesignModelKind,model:string){
  if(process.env.DESIGN_STUDIO_ACCEPTANCE!=='1'||process.env.DESIGN_AI_ACCEPTANCE_MAX_CALLS===undefined)return;
  const limit=Number(process.env.DESIGN_AI_ACCEPTANCE_MAX_CALLS),storage=resolve(process.env.OUTDECK_STORAGE_ROOT??'/app/storage','private'),directory=resolve(process.env.DESIGN_AI_ACCEPTANCE_LEDGER??'');
  if(!Number.isInteger(limit)||limit<1||limit>10||!directory.startsWith(storage+sep))throw new DesignError(503,'DESIGN_AI_BUDGET_CONFIG','O orçamento de homologação precisa de um limite de 1 a 10 e um diretório privado válido.');
  await mkdir(directory,{recursive:true,mode:0o700});
  for(let index=1;index<=limit;index++)try{
    await writeFile(resolve(directory,`attempt-${index}.json`),JSON.stringify({kind,model,at:new Date().toISOString()}),{flag:'wx',mode:0o600});return;
  }catch(error){if((error as NodeJS.ErrnoException).code!=='EEXIST')throw new DesignError(503,'DESIGN_AI_BUDGET_STORE','Não foi possível reservar o orçamento privado da homologação.');}
  throw new DesignError(503,'DESIGN_AI_BUDGET_EXHAUSTED','O limite de requisições desta homologação foi atingido. Nenhuma nova chamada foi enviada.');
}
/** One bounded request. Generation never borrows the conversational account. */
export async function designAgentModel(
  messages: ChatMessage[],
  kind: DesignModelKind,
  signal?: AbortSignal,
): Promise<Record<string, unknown>> {
  const prefix =
    kind === "generation" ? "WORKERS_AI_GENERATION_" : "WORKERS_AI_";
  const account = process.env[`${prefix}ACCOUNT_ID`];
  const token =
    process.env[`${prefix}API_TOKEN`] ||
    (kind === "chat" ? process.env.TOKEN_WORKERAI : undefined);
  const model =
    process.env[`${prefix}MODEL`] ||
    process.env.WORKERS_AI_MODEL ||
    "@cf/openai/gpt-oss-120b";
  if (!account || !token)
    throw new DesignError(
      503,
      "DESIGN_AI_NOT_CONFIGURED",
      kind === "generation"
        ? "Configure a conta de geração em WORKERS_AI_GENERATION_ACCOUNT_ID e WORKERS_AI_GENERATION_API_TOKEN. O briefing foi preservado."
        : "A conta de conversa ainda não foi configurada.",
    );
  const timeout = AbortSignal.timeout(120_000);
  const context=[...messages].reverse().flatMap(message=>{
    if(message.role!=='user')return[];
    try{const value=JSON.parse(message.content);return typeof value.text_edit_only==='boolean'?[value]:[];}catch{return[];}
  })[0];
  let availableFunctions=context?.text_edit_only?designFunctions.filter(tool=>tool.function.name==='edit_text'):designFunctions;
  if(context?.discussion_only)availableFunctions=availableFunctions.filter(tool=>['inspect_scene','search_images',...designReadOnlyExtensions].includes(tool.function.name));
  if(context?.free_composition_required)availableFunctions=availableFunctions.filter(tool=>!['compose_deck','compose_slide'].includes(tool.function.name));
  if(kind==='generation'&&context?.free_composition_required&&context?.creation_request&&!context?.discussion_only){
    // Scene creation needs resources and composition, not tools for modifying
    // objects that do not exist yet. Editing keeps the full original toolbox.
    const creationTools=new Set(['compose_scene','compose_reference_scene','search_images','use_image','remove_background','search_svgs','search_fonts','search_palettes','search_textures','list_reference_images','create_chartjs']);
    availableFunctions=availableFunctions.filter(tool=>creationTools.has(tool.function.name));
    // Reference graphs are optional aids. Complex masks, photo layers and
    // original editorial systems keep the unrestricted native scene route.
  }
  if(context?.approval_required)availableFunctions=availableFunctions.map(tool=>tool.function.name==='compose_deck'?{...tool,function:{...tool.function,parameters:{...tool.function.parameters,required:[...new Set([...tool.function.parameters.required,'direction'])]}}}:tool);
  await reserveAcceptanceCall(kind,model);
  const response = await fetch(
    `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(account)}/ai/v1/chat/completions`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model,
        messages,
        temperature: kind === 'generation' ? 0.55 : 0.25,
        max_tokens: kind === 'generation' ? 8000 : 4000,
        ...(model.includes('gpt-oss') ? {reasoning_effort:process.env.WORKERS_AI_REASONING_EFFORT || (kind==='generation'?'medium':'low')} : {}),
        stream: false,
        tools: availableFunctions,
        tool_choice: "auto",
      }),
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    },
  ).catch(() => {
    throw new DesignError(
      signal?.aborted ? 499 : 502,
      signal?.aborted ? "DESIGN_CANCELLED" : "DESIGN_AI_NETWORK",
      "Não foi possível concluir a resposta da IA. As alterações confirmadas foram preservadas.",
    );
  });
  const body: any = await response.json().catch(() => ({}));
  if (
    !response.ok ||
    body.success === false ||
    body.error ||
    body.errors?.length
  ) {
    const code =
      response.status === 429
        ? "DESIGN_AI_QUOTA"
        : response.status === 401 || response.status === 403
          ? "DESIGN_AI_ACCESS"
          : "DESIGN_AI_UNAVAILABLE";
    throw new DesignError(
      503,
      code,
      "A conta de IA não concluiu o pedido. Não fiz novas tentativas automáticas; seu briefing e as alterações confirmadas foram preservados.",
    );
  }
  const choice = body.choices?.[0] ?? body.result?.choices?.[0];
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
    calls.length > 8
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
        ["inspect_scene", "search_images",...designReadOnlyExtensions].includes(tool.name),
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
