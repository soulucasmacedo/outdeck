import { setTimeout as delay } from 'node:timers/promises';
import {workerFailovers,availableAiProviders,recordAiRejection,classifyAiRejection} from './ai-account-router.js';
import {reserveAcceptanceCall} from './design-ai-budget.js';

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string;
  tool_call_id?: string;
  tool_calls?: Array<{id:string;type:'function';function:{name:string;arguments:string}}>;
}

export class LlmError extends Error {
  constructor(public code: string, message: string) {
    super(message);
  }
}

export interface ChatOptions {
  maxTokens?: number;
  temperature?: number;
  json?: boolean;
  signal?: AbortSignal;
  onDelta?: (text: string) => void;
  onThinking?: () => void;
}

export function checkCancelled(signal?: AbortSignal): void {
  if (signal?.aborted) throw new LlmError('AI_CANCELLED', 'Pedido interrompido. As alterações já confirmadas foram preservadas.');
}

/** Public answer text only. Some providers put private reasoning inside XML tags. */
class AnswerFilter {
  private pending = '';
  private closing = '';
  constructor(private emit: (text: string) => void) {}
  push(text: string) {
    this.pending += text;
    for (;;) {
      const markers = this.closing ? [this.closing] : ['<think>', '<analysis>'];
      const found = markers.map((marker) => ({ marker, index: this.pending.indexOf(marker) })).filter((item) => item.index >= 0).sort((a,b) => a.index-b.index)[0];
      if (found) {
        if (!this.closing && found.index) this.emit(this.pending.slice(0,found.index));
        this.pending = this.pending.slice(found.index+found.marker.length);
        this.closing = this.closing ? '' : found.marker === '<think>' ? '</think>' : '</analysis>';
        continue;
      }
      let keep = 0;
      for (const marker of markers) for (let n = 1; n < marker.length; n++) if (this.pending.endsWith(marker.slice(0,n))) keep = Math.max(keep,n);
      if (!this.closing) this.emit(this.pending.slice(0,this.pending.length-keep));
      this.pending = keep ? this.pending.slice(-keep) : '';
      return;
    }
  }
  finish() { if (!this.closing && this.pending && !this.pending.startsWith('<')) this.emit(this.pending); this.pending = ''; }
}

function responseContent(body: any): string | undefined {
  if (body?.result?.choices?.[0]?.finish_reason === 'length' || body?.choices?.[0]?.finish_reason === 'length') {
    throw new LlmError('AI_LENGTH', 'A resposta do modelo foi interrompida pelo limite de tamanho.');
  }
  const value = body?.result?.choices?.[0]?.message?.content ?? body?.choices?.[0]?.message?.content
    ?? body?.result?.response ?? body?.response ?? body?.result?.output_text;
  return typeof value === 'string' ? value : value ? JSON.stringify(value) : undefined;
}

function providerError(status: number, body: any): LlmError {
  const errors = Array.isArray(body?.errors) ? body.errors : [body?.error ?? {}];
  const codes = errors.map((error: any) => Number(error.code));
  const providerText = JSON.stringify(errors);
  if (codes.includes(3036) || /daily free allocation|daily.*(?:quota|limit).*(?:exceed|exhaust)|(?:exceed|exhaust).*daily.*(?:quota|limit)/i.test(providerText)) return new LlmError('AI_QUOTA', 'A cota diária do modelo de IA foi esgotada. Ela é renovada às 21h (horário de Brasília).');
  if (status === 401 || status === 403) return new LlmError('AI_ACCESS', 'O provedor de IA recusou o acesso. Confira a credencial do agente.');
  if (status === 429 || status >= 500 || codes.includes(3040)) return new LlmError('AI_BUSY', 'O modelo de IA está indisponível no momento. Tente novamente em instantes.');
  return new LlmError('AI_RESPONSE', `O provedor de IA não concluiu a solicitação (HTTP ${status}).`);
}

/** Real provider streaming; structured commands remain private until the full response validates. */
export async function completeChat(messages: ChatMessage[], options: ChatOptions = {}): Promise<string> {
  checkCancelled(options.signal);
  const account = process.env.WORKERS_AI_ACCOUNT_ID;
  const token = process.env.WORKERS_AI_API_TOKEN || process.env.TOKEN_WORKERAI;
  const primaryModel = process.env.WORKERS_AI_MODEL || '@cf/openai/gpt-oss-120b';
  if (!account || !token) throw new LlmError('AI_NOT_CONFIGURED', 'O agente ainda não está conectado ao modelo de IA.');
  const primary={account,token,model:primaryModel,workers:true,label:'PRIMARY',url:`https://api.cloudflare.com/client/v4/accounts/${account}/ai/v1/chat/completions`};
  const configured=[primary,...workerFailovers('chat',primary)];
  let providers;
  try{providers=await availableAiProviders(configured);}catch(error){throw new LlmError((error as any).code==='DESIGN_AI_QUOTA'?'AI_QUOTA':'AI_BUSY',error instanceof Error?error.message:'As contas estão indisponíveis.');}
  // GPT-OSS /ai/run silently falls back to a non-streaming answer. The compatible endpoint streams.
  const native = process.env.WORKERS_AI_API_STYLE === 'native';
  const effort = process.env.WORKERS_AI_REASONING_EFFORT || (primaryModel.includes('gpt-oss') ? 'medium' : undefined);
  if (effort && !['low','medium','high','none','max'].includes(effort)) throw new LlmError('AI_CONFIGURATION', 'Esforço de raciocínio inválido na configuração do agente.');
  const maxAttempts=configured.length>1?providers.length:3;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const provider=providers[configured.length>1?attempt-1:0],model=provider.model;
    checkCancelled(options.signal);
    const timeout = AbortSignal.timeout(180_000);
    const signal = options.signal ? AbortSignal.any([options.signal,timeout]) : timeout;
    await reserveAcceptanceCall('chat',model);
    const response = await fetch(`https://api.cloudflare.com/client/v4/accounts/${provider.account}/ai/${native ? `run/${model}` : 'v1/chat/completions'}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${provider.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...(!native ? { model } : {}),
        messages, temperature: options.temperature ?? 0.3, max_tokens: options.maxTokens ?? 6000, stream: true,
        ...(effort ? { reasoning_effort: effort } : {}),
        ...(options.json ? { response_format: { type: 'json_object' } } : {}),
      }),
      signal,
    }).catch((err: unknown) => {
      checkCancelled(options.signal);
      if (err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError')) throw new LlmError('AI_TIMEOUT', 'O modelo de IA demorou demais para responder.');
      throw new LlmError('AI_NETWORK', 'Não foi possível falar com o modelo de IA.');
    });
    const isStream = response.headers.get('content-type')?.includes('text/event-stream');
    if (!response.ok || !isStream) {
      const body = await response.json().catch(() => ({})) as any;
      checkCancelled(options.signal);
      if (response.ok && body?.success !== false && !body?.error && !body?.errors?.length) {
        const content = responseContent(body);
        if (!content) throw new LlmError('AI_EMPTY', 'O modelo de IA respondeu vazio.');
        let answer = '';
        const filter = new AnswerFilter((text) => { answer += text; if(text) options.onDelta?.(text); });
        filter.push(content); filter.finish();
        if (!answer.trim()) throw new LlmError('AI_EMPTY', 'O modelo de IA não concluiu uma resposta.');
        return answer;
      }
      const error = providerError(response.status,body);
      const reason=classifyAiRejection(response.status,body);
      if(configured.length>1&&reason&&['quota','rate_limit','busy','unavailable'].includes(reason)){await recordAiRejection(provider,reason,response.headers.get('retry-after'));if(attempt<maxAttempts)continue;throw error;}
      if (error.code !== 'AI_BUSY' || attempt === 3) throw error;
      const retryAfter = Number(response.headers.get('retry-after'));
      await delay(Math.min(30, Math.max(attempt * 5, Number.isFinite(retryAfter) ? retryAfter : 0))*1000, undefined, { signal: options.signal }).catch(() => { checkCancelled(options.signal); });
      continue;
    }
    if (!response.body) throw new LlmError('AI_EMPTY', 'O modelo de IA respondeu vazio.');
    let content = '', buffer = '', completed = false, done = false, thinking = false;
    const filter = new AnswerFilter((text) => {
      content += text;
      if (content.length > 2_000_000) throw new LlmError('AI_LENGTH', 'A resposta do agente excedeu o tamanho permitido.');
      if (text) options.onDelta?.(text);
    });
    const frame = (value: string) => {
      const data = value.split('\n').filter((line) => line.startsWith('data:')).map((line) => line.slice(5).trimStart()).join('\n').trim();
      if (!data) return;
      if (data === '[DONE]') { completed = true; done = true; return; }
      let chunk: any;
      try { chunk = JSON.parse(data); } catch { throw new LlmError('AI_STREAM_INVALID', 'O provedor enviou uma resposta incompleta. Tente novamente.'); }
      if (chunk.error || chunk.errors?.length || chunk.success === false) throw providerError(502,chunk);
      for (const choice of chunk.choices ?? []) {
        if (choice.finish_reason === 'length') throw new LlmError('AI_LENGTH', 'A resposta do modelo foi interrompida pelo limite de tamanho.');
        if (choice.finish_reason === 'content_filter') throw new LlmError('AI_RESPONSE', 'O provedor não concluiu esta resposta.');
        if (choice.finish_reason === 'stop' || choice.finish_reason === 'tool_calls') completed = true;
        if (!thinking && (choice.delta?.reasoning_content || choice.delta?.reasoning)) { thinking = true; options.onThinking?.(); }
        if (typeof choice.delta?.content === 'string') filter.push(choice.delta.content);
      }
      if (typeof chunk.response === 'string') filter.push(chunk.response);
    };
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    try {
      while (!done) {
        checkCancelled(options.signal);
        const part = await reader.read();
        buffer += decoder.decode(part.value,{ stream: !part.done }).replace(/\r\n/g,'\n');
        // A CRLF may itself be split between network chunks.
        buffer = buffer.replace(/\r\n/g,'\n');
        let boundary: number;
        while ((boundary = buffer.indexOf('\n\n')) >= 0) { frame(buffer.slice(0,boundary)); buffer = buffer.slice(boundary+2); if (done) break; }
        if (buffer.length > 512_000) throw new LlmError('AI_LENGTH', 'O provedor enviou um evento grande demais.');
        if (part.done) { if (buffer.trim()) frame(buffer); break; }
      }
      checkCancelled(options.signal);
      if (!completed) throw new LlmError('AI_STREAM_INTERRUPTED', 'A conexão com o modelo foi interrompida. Nenhuma proposta incompleta foi aplicada.');
      filter.finish();
      if (!content.trim()) throw new LlmError('AI_EMPTY', 'O modelo de IA não concluiu uma resposta.');
      return content;
    } catch (err) {
      checkCancelled(options.signal);
      if (err instanceof LlmError) throw err;
      if (timeout.aborted) throw new LlmError('AI_TIMEOUT', 'O modelo de IA demorou demais para responder.');
      throw new LlmError('AI_STREAM_INTERRUPTED', 'A conexão com o modelo foi interrompida. Nenhuma proposta incompleta foi aplicada.');
    } finally {
      await reader.cancel().catch(() => undefined);
      reader.releaseLock();
    }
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
