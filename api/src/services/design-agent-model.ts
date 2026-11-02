import { DesignError } from "./design-core.js";
import { decodeJsonObject, type ChatMessage } from "./llm.js";

export type DesignModelKind = "chat" | "generation";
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
        temperature: 0.25,
        max_tokens: 10000,
        stream: false,
        response_format: { type: "json_object" },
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
  const content = choice?.message?.content ?? body.result?.response;
  if (typeof content !== "string" || content.length > 600_000)
    throw new DesignError(
      502,
      "DESIGN_AI_RESPONSE",
      "O modelo não retornou uma proposta completa.",
    );
  return decodeJsonObject(
    content.replace(/<(think|analysis)>[\s\S]*?<\/\1>/gi, ""),
  );
}
