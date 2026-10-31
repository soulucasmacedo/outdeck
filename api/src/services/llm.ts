export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export class LlmError extends Error {
  constructor(public code: string, message: string) {
    super(message);
  }
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function responseContent(body: any): string | undefined {
  if (body?.result?.choices?.[0]?.finish_reason === 'length' || body?.choices?.[0]?.finish_reason === 'length') {
    throw new LlmError('AI_LENGTH', 'A resposta do modelo foi interrompida pelo limite de tamanho.');
  }
  const value = body?.result?.choices?.[0]?.message?.content ?? body?.choices?.[0]?.message?.content
    ?? body?.result?.response ?? body?.response ?? body?.result?.output_text;
  return typeof value === 'string' ? value : value ? JSON.stringify(value) : undefined;
}

/** Cloudflare Workers AI chat completion (same model and limits as the generation pipeline). */
export async function completeChat(messages: ChatMessage[], options: { maxTokens?: number; temperature?: number; json?: boolean } = {}): Promise<string> {
  const account = process.env.WORKERS_AI_ACCOUNT_ID;
  const token = process.env.WORKERS_AI_API_TOKEN;
  const model = process.env.WORKERS_AI_MODEL || '@cf/openai/gpt-oss-120b';
  if (!account || !token) throw new LlmError('AI_NOT_CONFIGURED', 'O agente ainda não está conectado ao modelo de IA.');

  for (let attempt = 1; attempt <= 3; attempt += 1) {
    const response = await fetch(`https://api.cloudflare.com/client/v4/accounts/${account}/ai/run/${model}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messages, temperature: options.temperature ?? 0.2, max_tokens: options.maxTokens ?? 6000, stream: false,
        // JSON mode makes the model escape quotes/newlines inside strings.
        ...(options.json ? { response_format: { type: 'json_object' } } : {}),
      }),
      signal: AbortSignal.timeout(180_000),
    }).catch((err: unknown) => {
      if (err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError')) throw new LlmError('AI_TIMEOUT', 'O modelo de IA demorou demais para responder.');
      throw new LlmError('AI_NETWORK', 'Não foi possível falar com o modelo de IA.');
    });
    const body = await response.json().catch(() => ({})) as any;
    const codes = (Array.isArray(body?.errors) ? body.errors : []).map((error: any) => Number(error.code));
    const providerText = JSON.stringify(body?.errors ?? '');
    if (codes.includes(3036) || /daily free allocation|daily.*(?:quota|limit).*(?:exceed|exhaust)|(?:exceed|exhaust).*daily.*(?:quota|limit)/i.test(providerText)) throw new LlmError('AI_QUOTA', 'A cota diária do modelo de IA foi esgotada. Ela é renovada às 21h (horário de Brasília).');
    if (response.status === 401 || response.status === 403) throw new LlmError('AI_ACCESS', 'O provedor de IA recusou o acesso. Confira a credencial do agente.');
    if (response.status === 429 || response.status >= 500 || codes.includes(3040)) {
      if (attempt === 3) throw new LlmError('AI_BUSY', 'O modelo de IA está indisponível no momento. Tente novamente em instantes.');
      const retryAfter = Number(response.headers.get('retry-after'));
      await sleep(Math.min(30, Math.max(attempt * 5, Number.isFinite(retryAfter) ? retryAfter : 0)) * 1000);
      continue;
    }
    if (!response.ok || body?.success === false) throw new LlmError('AI_RESPONSE', `O provedor de IA não concluiu a solicitação (HTTP ${response.status}).`);
    const content = responseContent(body);
    if (!content) throw new LlmError('AI_EMPTY', 'O modelo de IA respondeu vazio.');
    return content;
  }
  throw new LlmError('AI_BUSY', 'O modelo de IA está indisponível no momento.');
}

/** Tolerant JSON decoding for model output (code fences, raw control chars, surrounding prose). */
export function decodeJsonObject(value: string): Record<string, any> {
  const clean = value.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  let quoted = false;
  let escaped = false;
  let safe = '';
  for (const ch of clean) {
    if (quoted && escaped) { safe += ch; escaped = false; continue; }
    if (quoted && ch === '\\') { safe += ch; escaped = true; continue; }
    if (ch === '"') { quoted = !quoted; safe += ch; continue; }
    safe += quoted && ch.charCodeAt(0) < 32 ? JSON.stringify(ch).slice(1, -1) : ch;
  }
  try {
    const parsed = JSON.parse(safe);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
  } catch { /* fall through to the outermost object */ }
  const start = safe.indexOf('{');
  const end = safe.lastIndexOf('}');
  try {
    if (start >= 0 && end > start) return JSON.parse(safe.slice(start, end + 1));
  } catch { /* reported below */ }
  throw new LlmError('AI_JSON', 'O modelo não respondeu no formato esperado.');
}
