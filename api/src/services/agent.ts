import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { applyCommands, CATALOG_FONTS, COMMAND_DOCS, Command, CommandError, Deck, DeckElement, FAMILY_GUIDE, FAMILY_IDS, familyGuide, isKnownCommand } from '@outdeck/deck-model';
import type { OutdeckPrincipal } from '../auth.js';
import { getClient, query } from '../db/index.js';
import { applyToDocument, DocumentError, hasDocumentSource, loadDocument } from './documents.js';
import { ChatMessage, ChatOptions, checkCancelled, completeChat, decodeJsonObject, LlmError } from './llm.js';
import { createReplyDecoder } from './agent-stream.js';
import { advanceEmptyStep, createPlan, finishPlan, resumePlan, SavedPlan } from './plan-store.js';

export type AgentEvent = 'session' | 'status' | 'message' | 'document' | 'job' | 'error' | 'done' | 'assistant_delta' | 'assistant_reset' | 'activity';

interface TurnInput {
  fastify: FastifyInstance;
  presentationId: string;
  sessionId?: string;
  message: string;
  principal: OutdeckPrincipal;
  authorization: string;
  focusSlideId?: string;
  selectedElementId?: string;
  planId?: string;
  mode?: 'auto' | 'discuss';
  signal?: AbortSignal;
  emit: (event: AgentEvent, data: unknown) => void;
}

const MAX_REPAIRS = 3;
const publicReply = (value: unknown) => typeof value === 'string' ? value.trim().slice(0,12000) : '';
const clip = (value: unknown, max: number) => {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim();
  return text.length > max ? `${text.slice(0, max)}…` : text;
};

export function describeElement(element: DeckElement, detailed: boolean): Record<string, unknown> {
  const { x, y, w, h } = element.frame;
  const base: Record<string, unknown> = { id: element.id, type: element.type, frame: { x, y, w, h }, z: element.style.z_index };
  if (element.style.rotation) base.rotation = element.style.rotation;
  if (element.style.opacity !== 1) base.opacity = element.style.opacity;
  if (element.locked) base.locked = true;
  if (element.user_edited) base.user_edited = true;
  switch (element.type) {
    case 'text':
      return { ...base, text: clip(element.text, detailed ? 1200 : 220), font_role: element.font_role, font_face: element.font_face, font_size: element.font_size,
        color: element.color, bold: element.bold || undefined, align: element.align, valign: element.valign, fill_color: element.fill_color };
    case 'shape':
      return { ...base, shape: element.shape, fill_color: element.fill_color, fill_transparency: element.fill_transparency || undefined, stroke_color: element.stroke_color };
    case 'image':
    case 'texture':
      return { ...base, storage_key: element.storage_key, alt_text: clip(element.alt_text, 120) };
    case 'svg_asset':
      return { ...base, asset_id: element.asset_id, variant: element.variant, color: element.color };
    case 'chart': {
      const { frame: _frame, style: _style, ...chart } = element;
      return { ...chart, ...base };
    }
    default:
      return base;
  }
}

function deckBrief(deck: Deck, focusSlideId?: string) {
  return {
    title: deck.title,
    context_note: 'Descrição estruturada do documento, sem inspeção de pixels. As porcentagens de largura/altura são calculadas, não estimadas visualmente.',
    size_emu: deck.size,
    theme: {
      palette: deck.theme.brand_palette ?? { primary: deck.theme.primary_color, secondary: deck.theme.secondary_color, background: deck.theme.background_color },
      color_roles: (deck.design_direction as any)?.color_hierarchy?.roles,
      fonts: { display: deck.theme.font_display, heading: deck.theme.font_header, body: deck.theme.font_body },
      family: deck.theme.design_family,
    },
    images_available: [...new Set(deck.slides.flatMap((slide) => slide.elements
      .filter((element): element is Extract<DeckElement, { storage_key: string }> => element.type === 'image' || element.type === 'texture')
      .map((element) => element.storage_key)))],
    slides: deck.slides.map((slide, index) => ({
      number: index + 1,
      id: slide.id,
      title: slide.title,
      background_color: slide.background_color,
      locked: slide.locked || undefined,
      elements: slide.elements.map((element) => ({ ...describeElement(element, !focusSlideId || slide.id === focusSlideId),
        width_pct:Number((100*element.frame.w/deck.size.w).toFixed(1)),height_pct:Number((100*element.frame.h/deck.size.h).toFixed(1)) })),
    })),
  };
}

const ELEMENT_REFERENCE = `Formato de elementos novos (frame sempre em EMU inteiros, dentro de size_emu):
- texto: {"type":"text","frame":{"x","y","w","h"},"text":"...","font_role":"display|heading|body|caption","font_size":6-96,"color":"RRGGBB","bold":false,"align":"left|center|right","valign":"top|middle|bottom","style":{"z_index":10}}
- forma: {"type":"shape","shape":"rect|round_rect|ellipse|line|cut_rect","fill_color":"RRGGBB","fill_transparency":0-100,"frame":{...},"style":{"z_index":1}}
- ícone: {"type":"svg_asset","asset_id":"phosphor:<nome-do-icone>","variant":"duotone|regular|bold|fill","color":"RRGGBB","frame":{...}}
- imagem: {"type":"image","storage_key":"<um de images_available>","fit":"cover","frame":{...}}
- gráfico: {"type":"chart","chart_type":"<tipo>","frame":{...},"title":"","design":"auto|editorial|bold|minimal","show_values":true, ...dados}

Gráficos (o OutDeck desenha com acabamento de designer; o mesmo resultado aparece no canvas, PDF e PPTX):
- Escolha o tipo pela história dos dados:
  comparação → "bar" (vertical) ou "bar_horizontal" (rótulos longos); composição → "doughnut", "pie", "treemap", "bar_stacked";
  evolução no tempo → "line" ou "area"; duas medidas → "combo" (barras + linha, série com "kind":"line","axis":"right");
  ponte de valores (ex.: MRR inicial → ganhos → perdas → final) → "waterfall" (primeiro valor = total inicial, demais = variações, "waterfall_total":true);
  metas atingidas em % → "progress"; um único indicador vs. meta → "gauge" ("value","max");
  funil → "funnel"; perfil/maturidade → "radar"; correlação → "scatter"/"bubble" ("points":[{"x","y","size","label"}]);
  matriz → "heatmap" (uma série por linha); hierarquia → "treemap"/"sunburst" ("tree":[{"name","value","children"}]); fluxo → "sankey" ("nodes","links").
- Dados por categoria: "categories":["T2","T3"], "series":[{"name":"Receita","values":[1040,1185]}] (um valor por categoria).
  Cada período ou item comparado é uma CATEGORIA (nunca uma única categoria com várias séries). Realizado vs. meta: categories ["Realizado","Meta"] ou use "target_value".
- Layout: o gráfico precisa de área própria (mín. 35% da largura e 35% da altura). Se o slide não tiver espaço, refaça-o com slide.replace mantendo título e textos essenciais (mais curtos) e o gráfico grande ao lado ou abaixo.
- Acabamento: "highlight": índice ou nome da categoria a destacar; "target_value"+"target_label" para meta; "value_prefix":"R$ ", "value_suffix":"%", "decimals", "compact":true (mil/mi/bi);
  "center_label"/"center_caption" no doughnut; "show_legend" quando houver mais de uma série. "render":"native" só se o usuário pedir gráfico editável no PowerPoint.
- Tamanho: gráfico precisa de área livre de pelo menos 35% da largura e 35% da altura do slide. Nunca sobreponha textos: se não houver espaço, reposicione/encolha os textos ou refaça o slide com slide.replace.`;

function familyCatalog(): string {
  return FAMILY_GUIDE.map((f) => `- ${f.id} (${f.name}): ${f.look} Ideal para: ${f.best_for.join(', ')}. Evitar: ${f.avoid_for.join(', ')}. Dados: ${f.data}. Energia: ${f.energy}.`).join('\n');
}

function editSystemPrompt(deck: Deck, focusSlideId?: string, selectedElementId?: string) {
  const commands = Object.entries(COMMAND_DOCS).map(([name, args]) => `- ${name} ${args}`).join('\n');
  return `Você é o diretor de arte do OutDeck, um estúdio de apresentações. Você conversa em português do Brasil e edita o deck do usuário somente por comandos.

Regras:
1. Faça exatamente o que foi pedido; não altere slides ou elementos fora do pedido.
2. Elementos com "user_edited": true foram ajustados à mão: só mude se o pedido falar deles explicitamente. Elementos "locked" nunca podem ser alterados.
3. Use as cores da paleta e as fontes do tema. Mantenha contraste legível e margens de pelo menos 300000 EMU nas bordas.
4. Texto de slide é curto e concreto. Nunca invente números, clientes ou depoimentos.
5. Para refazer um slide inteiro use slide.replace com todos os elementos novos. Para ajustes, prefira element.update, text.set ou element.set_frame.
6. Se o pedido for ambíguo, responda com uma pergunta e sem comandos.
7. Os slides são citados pelo número para o usuário, mas os comandos usam o "id".
8. Gráfico é SEMPRE um elemento "chart". Nunca simule gráficos com formas, barras de retângulos ou textos soltos. Nunca invente números: use só dados do deck ou do usuário.
9. Não use theme.update nem troque fontes/cores do deck a menos que o usuário peça explicitamente. Fontes permitidas: ${CATALOG_FONTS.join(', ')}.
10. Se o pedido exigir mudanças de layout em 2 ou mais slides (ex.: colocar gráficos em vários slides, refazer vários slides), NÃO escreva os comandos desses slides agora: responda com "plan":[{"slide_id":"...","instruction":"tarefa completa e objetiva para aquele slide, incluindo os números a usar"}]. Ajustes globais pedidos pelo usuário (ex.: theme.update) vão em "commands". Cada slide do plano será editado em seguida, um por vez.
11. Para trocar o estilo visual do deck inteiro (família), não use comandos: responda com "restyle":{"design_family":"<id>","reason":"..."}. A recomposição usa o documento atual e preserva exatamente textos, dados e conteúdo protegido.

Conversa e decisões:
- Você é um parceiro de criação: pode analisar, discutir narrativa, explicar uma escolha visual, comparar direções e tirar dúvidas sem editar o deck.
- Perguntas como "o que você acha?", "como podemos melhorar?" e "por quê?" pedem conversa: use commands:[] e apresente uma leitura concreta do deck, opções e uma recomendação. Não transforme uma consulta em alterações.
- Quando houver pedido claro de execução, aja no escopo autorizado. Peça apenas a informação essencial que realmente falta, em uma pergunta por vez. Não faça o usuário repetir o briefing que já consta na conversa.
- Aproveite o histórico: "sim", "faça isso" e referências a uma proposta anterior devem considerar a proposta discutida.
- Explique decisões de design em linguagem simples. Pode usar parágrafos, listas curtas e negrito; evite respostas engessadas e resumos telegráficos. Nunca exponha raciocínio interno.
- Fundamente críticas nos elementos reais: use width_pct, height_pct, font_size e os textos recebidos. Não confunda o tamanho mínimo permitido de um gráfico com seu tamanho atual e não afirme ter visto pixels. Não diga que títulos estão em caixa alta se o texto fornecido não estiver.
- Separe fatos observados de hipóteses. Uma projeção sem premissas fornecidas não é evidência de retorno; peça os dados necessários antes de propor gráficos de resultados futuros. Prefira primeiro melhorias possíveis com o conteúdo existente.
- O campo reply é transmitido antes da execução: descreva sua proposta no futuro, sem afirmar que algo já foi salvo ou alterado. O sistema confirma o resultado depois da transação.

Comandos disponíveis:
${commands}

${ELEMENT_REFERENCE}

Famílias visuais disponíveis (família atual: ${String(deck.theme.design_family ?? deck.theme.resolved_design_family ?? 'desconhecida')}):
${familyCatalog()}

Responda APENAS com um objeto JSON. Escreva "reply" como primeiro campo para o usuário acompanhar a resposta; comandos e instruções internas vêm depois:
{"reply":"resposta natural, proposta de alteração ou pergunta","summary":"resumo de até 80 caracteres da alteração","commands":[{"type":"...","args":{...}}]}
ou, para trocar a família: {"reply":"...","restyle":{"design_family":"<id>","reason":"..."}}
ou, para trabalho em vários slides: {"reply":"o que será feito","summary":"...","commands":[ajustes globais opcionais],"plan":[{"slide_id":"...","instruction":"..."}]}

Deck atual${focusSlideId ? ` (o usuário está olhando o slide ${focusSlideId}${selectedElementId ? ` e selecionou o elemento ${selectedElementId}` : ''})` : ''}:
${JSON.stringify(deckBrief(deck, focusSlideId))}`;
}

const CREATE_SYSTEM_PROMPT = `Você é o diretor de criação do OutDeck. Conversa em português do Brasil como um parceiro de design: ajuda a estruturar a narrativa, compara direções visuais e cria quando o usuário pedir.

Antes de criar você precisa saber: objetivo, público, mensagem central e o conteúdo principal (ou material de referência). Tom, marca, cores e número de slides são opcionais.
- "reply" é uma resposta natural, com parágrafos e listas curtas quando ajudarem: explique propostas, responda dúvidas e faça uma pergunta essencial por vez. Não despeje o conteúdo completo dos slides na conversa. Não exponha raciocínio interno.
- Nunca invente números, resultados, clientes ou depoimentos; use só o que o usuário informar.
- Consulte o histórico antes de perguntar algo já informado. Para explorar ideias ou discutir design use generate:null; só dispare a criação diante de pedido ou aceite claro do usuário.
- Se o usuário pedir para criar logo, crie com o que tiver, sem inventar fatos. O campo reply é transmitido antes da criação: descreva a proposta no futuro; nunca afirme que um deck já está pronto.

Escolha a família visual pelo PROPÓSITO (tipo de apresentação, público, tom, quantidade de dados), não pelo nome. Pense em pelo menos 3 candidatas e escolha a de melhor encaixe; evite repetir sempre as mais neutras.
Se o usuário trouxer cores da marca, inclua "brand_palette":{"background","ink","primary","secondary"} (hex sem #) em "themeConfig".
No "reply" ao criar, diga em uma frase a família escolhida e por quê, e cite 2 alternativas que ele pode pedir depois.

Famílias:
${FAMILY_GUIDE.map((f) => `- ${f.id} (${f.name}): ${f.look} Ideal para: ${f.best_for.join(', ')}. Evitar: ${f.avoid_for.join(', ')}. Dados: ${f.data}.`).join('\n')}

Responda APENAS com um objeto JSON, escrevendo "reply" como primeiro campo para o usuário acompanhar a resposta:
{"reply":"mensagem para o usuário","generate":null}
ou, quando for criar:
{"reply":"mensagem dizendo que vai criar, a família escolhida e 2 alternativas","generate":{"title":"...","objective":"...","audience":"...","keyMessage":"...","tone":"...","sourceMaterial":"conteúdo e fatos fornecidos pelo usuário, sem inventar","callToAction":"...","slideCount":8,"prompt":"briefing completo em texto corrido","design_family":"<id>","design_reason":"...","themeConfig":{"brand_palette":{...}}}}`;

async function ensureSession(presentationId: string, userId: string, sessionId?: string): Promise<string> {
  if (sessionId) {
    const found = await query('SELECT id FROM chat_sessions WHERE id = $1 AND presentation_id = $2', [sessionId, presentationId]);
    if (found.rowCount) return sessionId;
  }
  const latest = await query('SELECT id FROM chat_sessions WHERE presentation_id = $1 ORDER BY updated_at DESC LIMIT 1', [presentationId]);
  if (latest.rowCount) return latest.rows[0].id;
  const created = await query('INSERT INTO chat_sessions (presentation_id, user_id) VALUES ($1, $2) RETURNING id', [presentationId, userId]);
  return created.rows[0].id;
}

async function saveMessage(sessionId: string, role: 'user' | 'assistant', content: string, turnId: string | null, metadata: Record<string, unknown> = {}) {
  const id = typeof metadata.messageId === 'string' ? metadata.messageId : randomUUID();
  await query('INSERT INTO chat_messages (id, session_id, role, content, turn_id, metadata) VALUES ($1, $2, $3, $4, $5, $6)',
    [id, sessionId, role, content.slice(0, 20000), turnId, JSON.stringify(metadata)]);
  await query('UPDATE chat_sessions SET updated_at = NOW() WHERE id = $1', [sessionId]);
}

interface Activity { id: string; label: string; status: 'running' | 'complete' | 'error'; detail?: string }

/** Only explicit public progress and the reply string leave the model boundary. */
function turnStream(input: TurnInput, sessionId: string) {
  const messageId = randomUUID();
  const activities = new Map<string,Activity>();
  const activity = (id: string,label: string,status: Activity['status'] = 'running',detail?: string) => {
    const item = { id: `${messageId}:${id}`,label,status,...(detail ? { detail } : {}) };
    activities.set(id,item); input.emit('activity',item);
  };
  return {
    messageId, activity,
    async propose(messages: ChatMessage[], options: ChatOptions) {
      checkCancelled(input.signal);
      input.emit('assistant_reset',{ messageId });
      let pending = '', timer: ReturnType<typeof setTimeout> | undefined;
      const flush = () => { clearTimeout(timer); timer = undefined; if (pending) { const delta = pending; pending = ''; input.emit('assistant_delta',{messageId,delta}); } };
      const decoder = createReplyDecoder((delta) => { pending += delta; timer ??= setTimeout(flush,35); });
      activity('reason','Preparando a resposta');
      try {
        const raw = await completeChat(messages,{ ...options,signal:input.signal,onDelta:(text) => decoder.push(text),
          onThinking:() => activity('reason','Analisando o pedido e o contexto') });
        activity('reason','Proposta preparada','complete');
        return raw;
      } finally { flush(); }
    },
    async finish(content: string,turnId: string | null = null,metadata: Record<string,unknown> = {}) {
      for (const [key,item] of activities) if (item.status === 'running') activity(key,item.label,metadata.error ? 'error' : 'complete');
      const details = { ...metadata,messageId,activities:[...activities.values()] };
      await saveMessage(sessionId,'assistant',content,turnId,details);
      input.emit('message',{ id:messageId,role:'assistant',content,...(turnId ? { turnId } : {}),...details });
    },
  };
}

type TurnStream = ReturnType<typeof turnStream>;

async function recentHistory(sessionId: string): Promise<ChatMessage[]> {
  const result = await query(
    `SELECT role, content FROM (SELECT role, content, created_at FROM chat_messages WHERE session_id = $1 ORDER BY created_at DESC LIMIT 14) t ORDER BY created_at`,
    [sessionId],
  );
  return result.rows.map((row) => ({ role: row.role, content: row.content }));
}

function parseCommands(value: unknown): Command[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw new DocumentError(422, 'AI_FORMAT', '"commands" precisa ser uma lista.');
  return value.map((command, index) => {
    if (!command || typeof command !== 'object' || !isKnownCommand(command.type)) {
      throw new DocumentError(422, 'UNKNOWN_COMMAND', `Comando ${index + 1} inválido ou desconhecido: ${JSON.stringify(command?.type)}.`);
    }
    return { type: command.type, args: command.args && typeof command.args === 'object' ? command.args : {} };
  });
}

const OVERLAP_TYPES = new Set(['text', 'image', 'svg_asset', 'chart', 'd3_visual', 'three_scene']);

/** Rejects turns whose new/changed charts cover other content, so the model has to lay the slide out properly. */
function checkChartLayout(before: Deck, commands: Command[]): void {
  let after: Deck;
  try { after = applyCommands(before, commands, 'agent').deck; }
  catch (err) { if (err instanceof CommandError) throw new DocumentError(422, err.code, err.message); throw err; }
  const problems: string[] = [];
  after.slides.forEach((slide, index) => {
    const previous = new Map((before.slides.find((s) => s.id === slide.id)?.elements ?? []).map((e) => [e.id, JSON.stringify(e)]));
    for (const chart of slide.elements) {
      if (chart.type !== 'chart' || previous.get(chart.id) === JSON.stringify(chart)) continue;
      const a = chart.frame;
      for (const other of slide.elements) {
        if (other.id === chart.id || !OVERLAP_TYPES.has(other.type)) continue;
        const b = other.frame;
        const overlap = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
        if (overlap > 0.04 * Math.min(a.w * a.h, b.w * b.h)) {
          problems.push(`slide ${index + 1}: gráfico ${chart.id} ${JSON.stringify(a)} cobre ${other.type} ${other.id} ${JSON.stringify(b)}`);
        }
      }
    }
  });
  if (problems.length) {
    throw new DocumentError(422, 'LAYOUT_OVERLAP', `Gráficos sobrepondo conteúdo — ${problems.slice(0, 8).join('; ')}. Reposicione ou encolha os textos (element.set_frame), mova o gráfico para uma área livre ou refaça o slide com slide.replace.`);
  }
}

const SLIDE_COMMANDS = ['slide.update', 'slide.replace', 'element.add', 'element.delete', 'element.update', 'element.set_frame', 'element.reorder', 'text.set'];

/** A style-only request may change layout and appearance, but must preserve text and data. */
export function checkRestyleContent(before: Deck, commands: Command[], slideId: string): void {
  const after = applyCommands(before, commands, 'agent').deck;
  const content = (deck: Deck) => {
    const slide = deck.slides.find((item) => item.id === slideId)!;
    const texts = slide.elements.filter((item) => item.type === 'text').map((item) => String(item.text).replace(/\s+/g,' ').trim()).sort();
    const fields = ['categories','series','points','tree','nodes','links','value','min','max','target_value','value_prefix','value_suffix'];
    const charts = slide.elements.filter((item) => item.type === 'chart').map((item) => {
      const data = item as unknown as Record<string, unknown>;
      return JSON.stringify(Object.fromEntries(fields.filter((key) => data[key] !== undefined).map((key) => [key,data[key]])));
    }).sort();
    return JSON.stringify({ texts,charts });
  };
  if (content(before) !== content(after)) throw new DocumentError(422, 'CONTENT_CHANGED', 'Trocar estilo deve preservar exatamente os textos e os dados atuais. Reutilize os elementos de texto e séries; altere posição, tamanho, cores e acabamento.');
}

function slideSystemPrompt(deck: Deck, slideId: string) {
  const index = deck.slides.findIndex((slide) => slide.id === slideId);
  const brief = deckBrief(deck, slideId);
  const commands = SLIDE_COMMANDS.map((name) => `- ${name} ${COMMAND_DOCS[name]}`).join('\n');
  return `Você é o diretor de arte do OutDeck e vai editar APENAS o slide ${index + 1} (id "${slideId}") de um deck, usando comandos.

Regras:
- Altere somente este slide; todos os comandos usam "slide_id":"${slideId}".
- Elementos "locked" não podem ser alterados; "user_edited" só se a tarefa citar.
- Use as cores da paleta e as fontes do tema; mantenha margens de 300000 EMU e contraste legível.
- Gráfico é SEMPRE um elemento "chart" com área própria (mín. 35% da largura e 35% da altura), sem cobrir textos ou imagens.
  Se não couber, reorganize: encolha/mova textos com element.set_frame ou refaça o slide inteiro com slide.replace (título, poucos textos essenciais e o gráfico grande).
- Nunca invente números.

Comandos:
${commands}

${ELEMENT_REFERENCE}

Responda APENAS com JSON: {"commands":[{"type":"...","args":{...}}]}

Tema: ${JSON.stringify(brief.theme)}
Tamanho do slide (EMU): ${JSON.stringify(brief.size_emu)}
Imagens disponíveis: ${JSON.stringify(brief.images_available)}
Slide a editar: ${JSON.stringify(brief.slides[index])}`;
}

function parsePlan(value: unknown, deck: Deck): Array<{ slide_id: string; instruction: string }> {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw new DocumentError(422, 'AI_FORMAT', '"plan" precisa ser uma lista.');
  return value.slice(0, 20).map((step: any, index: number) => {
    if (!step || !deck.slides.some((slide) => slide.id === step.slide_id) || typeof step.instruction !== 'string' || !step.instruction.trim()) {
      throw new DocumentError(422, 'AI_FORMAT', `Etapa ${index + 1} do plano inválida: use slide_id existente e instruction.`);
    }
    return { slide_id: String(step.slide_id), instruction: step.instruction.trim().slice(0, 2000) };
  });
}

interface PlanContext {
  presentationId: string; principalId: string; sessionId: string; request: string; reply: string; summary: string;
  deck: Deck; globalCommands: Command[]; plan: Array<{ slide_id: string; instruction: string }>;
  version: number; saved?: SavedPlan;
  mode?: 'edit' | 'restyle';
  signal?: AbortSignal; stream: TurnStream;
  emit: TurnInput['emit']; log: FastifyInstance['log'];
}

/** Executes a multi-slide request one slide at a time (smaller prompts, live progress, one undoable turn). */
async function runSlidePlan(ctx: PlanContext): Promise<void> {
  const plan = ctx.saved ?? await createPlan({ presentation_id: ctx.presentationId, session_id: ctx.sessionId, request: ctx.request, reply: ctx.reply, summary: ctx.summary,
    global_commands: ctx.globalCommands, steps: ctx.plan, expected_version: ctx.version, mode: ctx.mode }, ctx.principalId);
  let deck = ctx.deck;
  let version = ctx.version;
  let applied = false;
  const done: number[] = [];
  let failure: { code: string; message: string } | undefined;
  const apply = async (commands: Command[], summary: string) => {
    checkCancelled(ctx.signal);
    const result = await applyToDocument(ctx.presentationId, { commands, actor: 'agent', actorId: ctx.principalId, summary, turnId: plan.turn_id,
      baseVersion: version, planId: plan.id, planStep: plan.next_step });
    deck = result.deck;
    version = result.version;
    plan.next_step += 1;
    plan.expected_version = version;
    applied = true;
    ctx.emit('document', { ...result, turnId: plan.turn_id });
  };
  try {
    checkCancelled(ctx.signal);
    if (plan.next_step === 0) {
      if (plan.global_commands.length) {
        checkChartLayout(deck, plan.global_commands);
        ctx.emit('status', { text: 'Aplicando ajustes gerais...' });
        ctx.stream.activity('apply','Aplicando ajustes gerais');
        await apply(plan.global_commands, plan.summary);
        ctx.stream.activity('apply','Ajustes gerais salvos','complete');
      } else { await advanceEmptyStep(plan); plan.next_step = 1; }
    }
    for (let index = plan.next_step - 1; index < plan.steps.length; index += 1) {
      checkCancelled(ctx.signal);
      const step = plan.steps[index];
      const number = deck.slides.findIndex((slide) => slide.id === step.slide_id) + 1;
      if (!number) throw new DocumentError(409, 'SLIDE_NOT_FOUND', 'Um slide do plano foi removido. Revise o pedido.');
      ctx.emit('status', { text: `Slide ${number} (${index + 1} de ${plan.steps.length}): ${clip(step.instruction, 70)}` });
      ctx.stream.activity(`slide-${step.slide_id}`,`Refinando slide ${number}`,'running',clip(step.instruction,160));
      const messages: ChatMessage[] = [{ role: 'system', content: slideSystemPrompt(deck, step.slide_id) },
        { role: 'user', content: `Pedido: ${plan.request}\n\nTarefa neste slide: ${step.instruction}` }];
      for (let attempt = 0; ; attempt += 1) {
        let raw = '';
        try {
          raw = await completeChat(messages, { maxTokens: 9000, json: true,signal:ctx.signal });
          const commands = parseCommands(decodeJsonObject(raw).commands);
          if (!commands.length) throw new DocumentError(422, 'AI_EMPTY_COMMANDS', 'O passo precisa de comandos para executar a tarefa.');
          if (commands.some((command) => !SLIDE_COMMANDS.includes(command.type) || command.args.slide_id !== step.slide_id)) throw new DocumentError(422, 'AI_SCOPE', `Altere apenas o slide ${step.slide_id}.`);
          checkChartLayout(deck, commands);
          if (plan.mode === 'restyle') checkRestyleContent(deck, commands, step.slide_id);
          await apply(commands, `${plan.summary} - slide ${number}`);
          done.push(number);
          ctx.stream.activity(`slide-${step.slide_id}`,`Slide ${number} salvo`,'complete');
          break;
        } catch (err) {
          const repairable = (err instanceof DocumentError && err.statusCode === 422) || (err instanceof LlmError && err.code === 'AI_JSON') || err instanceof SyntaxError;
          if (!repairable || attempt >= 2) throw err;
          messages.push({ role: 'assistant', content: raw.slice(0, 6000) }, { role: 'user', content: `Corrija sua proposta: ${(err as Error).message}. Responda o JSON completo.` });
        }
      }
    }
  } catch (err) {
    ctx.log.warn({ err, planId: plan.id }, 'Agent plan paused');
    failure = { code: err instanceof LlmError || err instanceof DocumentError ? err.code : 'PLAN_FAILED', message: err instanceof Error ? err.message : 'Falha no plano.' };
  }
  await finishPlan(plan.id, failure);
  let reply = done.length ? `Slides atualizados: ${done.join(', ')}.` : applied ? 'Ajustes gerais salvos.' : 'Nenhuma nova tarefa foi aplicada.';
  if (failure) reply += `\n\nPlano pausado: ${failure.message} Os passos pendentes foram salvos; use “Retomar pendências”.`;
  else reply += '\n\nPedido concluído.';
  const metadata = { planId: failure ? plan.id : undefined, planStatus: failure ? 'paused' : 'completed', done, errorCode: failure?.code, error:Boolean(failure) };
  await ctx.stream.finish(reply,applied ? plan.turn_id : null,metadata);
}

export async function runAgentTurn(input: TurnInput): Promise<void> {
  checkCancelled(input.signal);
  const client = await getClient();
  let acquired = false;
  try {
    const lock = await client.query('SELECT pg_try_advisory_lock(hashtextextended($1,0)) AS acquired', [input.presentationId]);
    acquired = lock.rows[0].acquired;
    if (!acquired) { input.emit('error', { message: 'Existe um pedido do agente em andamento neste deck. Aguarde.' }); return; }
    await executeAgentTurn(input);
  } finally {
    if (acquired) await client.query('SELECT pg_advisory_unlock(hashtextextended($1,0))', [input.presentationId]).catch(() => undefined);
    client.release();
  }
}

async function executeAgentTurn(input: TurnInput): Promise<void> {
  const { fastify, presentationId, principal, emit } = input;
  const sessionId = await ensureSession(presentationId, principal.id, input.sessionId);
  emit('session', { sessionId });
  const history = await recentHistory(sessionId);
  await saveMessage(sessionId, 'user', input.message, null, { focusSlideId: input.focusSlideId, selectedElementId: input.selectedElementId,mode:input.mode ?? 'auto' });
  const stream = turnStream(input,sessionId);
  const modePrompt = input.mode === 'discuss' ? '\n\nMODO CONVERSAR: responda apenas para discutir, analisar ou planejar. Não execute, não gere e não retome planos; retorne commands:[], sem plan, restyle ou generate, mesmo diante de pedido de execução. Explique que o usuário pode escolher o modo Agir para aplicar a proposta.' : '';

  try {
    checkCancelled(input.signal);
    if (!(await hasDocumentSource(presentationId))) {
      emit('status', { text: 'Entendendo a sua ideia…' });
      const messages: ChatMessage[] = [{ role: 'system', content: CREATE_SYSTEM_PROMPT+modePrompt }, ...history, { role: 'user', content: input.message }];
      let output: Record<string, any> | undefined;
      for (let attempt = 0; !output; attempt += 1) {
        const raw = await stream.propose(messages, { maxTokens: 6000, temperature: 0.3, json: true });
        try {
          output = decodeJsonObject(raw);
        } catch (err) {
          fastify.log.warn({ presentationId }, 'Agent returned invalid JSON (create)');
          if (attempt === MAX_REPAIRS) throw err;
          messages.push({ role: 'assistant', content: raw.slice(0, 4000) }, { role: 'user', content: 'Sua resposta não era um JSON válido. Responda novamente apenas com o objeto JSON pedido.' });
        }
      }
      const reply = publicReply(output.reply) || 'Como você quer estruturar essa apresentação?';
      let jobId: string | undefined;
      if (input.mode !== 'discuss' && output.generate && typeof output.generate === 'object') {
        checkCancelled(input.signal);
        emit('status', { text: 'Iniciando a criação do deck…' });
        stream.activity('generate','Iniciando a criação do deck');
        const { design_family: family, design_reason: reason, themeConfig: rawTheme, ...generate } = output.generate as Record<string, any>;
        const slideCount = Math.max(3, Math.min(20, Number(generate.slideCount) || 8));
        const themeConfig: Record<string, unknown> = rawTheme && typeof rawTheme === 'object' ? { ...rawTheme } : {};
        // The studio agent decides the family from the purpose guide; the pipeline only lays it out.
        if (!FAMILY_IDS.has(family)) throw new DocumentError(422, 'INVALID_FAMILY', 'Escolha uma familia visual valida.');
        Object.assign(themeConfig, { design_family: family, style_selection: 'explicit', design_decision: { family, reason: clip(reason,1000), objective: clip(generate.objective,1000), audience: clip(generate.audience,500) } });
        checkCancelled(input.signal);
        const response = await fastify.inject({
          method: 'POST',
          url: `/api/v1/presentations/${presentationId}/generate`,
          headers: { authorization: input.authorization, 'content-type': 'application/json' },
          payload: JSON.stringify({ ...generate, slideCount, themeConfig }),
        });
        const body = JSON.parse(response.body || '{}');
        if (response.statusCode >= 300) throw new DocumentError(response.statusCode, 'GENERATE_FAILED', body.message || 'Não foi possível iniciar a criação.');
        jobId = body.jobId;
        emit('job', { jobId });
        stream.activity('generate','Criação iniciada','complete');
      }
      await stream.finish(reply+(jobId ? '\n\nA criação foi iniciada; você pode acompanhar o progresso aqui.' : ''),null,jobId ? { jobId } : {});
      return;
    }

    emit('status', { text: 'Lendo o deck…' });
    stream.activity('context','Lendo a apresentação e a conversa');
    const state = await loadDocument(presentationId, principal.id);
    stream.activity('context','Contexto carregado','complete');
    const resumeRequested = /^(retomar(?: pendências)?|continuar (?:o )?plano|tentar novamente (?:o )?plano)[.!?]?$/i.test(input.message.trim());
    const pending = resumeRequested ? await query("SELECT id FROM agent_plans WHERE presentation_id=$1 AND status IN ('running','paused') LIMIT 1",[presentationId]) : null;
    if (input.mode !== 'discuss' && (input.planId || pending?.rowCount)) {
      const saved = await resumePlan(presentationId, state.version, input.planId);
      await runSlidePlan({ presentationId, principalId: principal.id, sessionId, request: saved.request, reply: saved.reply, summary: saved.summary,
        deck: state.deck, version: state.version, globalCommands: saved.global_commands, plan: saved.steps, saved, emit, log: fastify.log,signal:input.signal,stream });
      return;
    }
    const messages: ChatMessage[] = [
      { role: 'system', content: editSystemPrompt(state.deck, input.focusSlideId, input.selectedElementId)+modePrompt },
      ...history,
      { role: 'user', content: input.message },
    ];

    for (let attempt = 0; attempt <= MAX_REPAIRS; attempt += 1) {
      emit('status', { text: attempt ? 'Corrigindo a proposta…' : 'Pensando nas alterações…' });
      const raw = await stream.propose(messages, { maxTokens: 12000, json: true });
      let output: Record<string, any>;
      try {
        output = decodeJsonObject(raw);
        checkCancelled(input.signal);
        // Read-only mode is enforced here, independently of model compliance.
        if (input.mode === 'discuss') { await stream.finish(publicReply(output.reply) || 'Podemos explorar a narrativa, os dados e a direção visual antes de editar.'); return; }
        if (output.restyle && typeof output.restyle === 'object') {
          const family = String(output.restyle.design_family ?? '');
          const guide = familyGuide(family);
          if (!guide) throw new DocumentError(422, 'INVALID_FAMILY', `Família inválida: ${family}. Use um dos ids listados.`);
          emit('status', { text: `Recompondo o estilo em ${guide.name}…` });
          const editable = state.deck.slides.filter((slide) => !slide.locked);
          if (!editable.length) throw new DocumentError(409, 'LOCKED', 'Todos os slides foram travados.');
          await query('INSERT INTO document_checkpoints (presentation_id,version,doc,reason) VALUES ($1,$2,$3,$4)', [presentationId,state.version,JSON.stringify(state.deck),'before_restyle']);
          const protectedContent = state.deck.slides.some((slide) => slide.locked || slide.elements.some((element) => element.locked));
          await runSlidePlan({ presentationId, principalId: principal.id, sessionId, request: input.message, reply: publicReply(output.reply), summary: `Estilo ${guide.name}`,
            deck: state.deck, version: state.version, mode: 'restyle', globalCommands: protectedContent ? [] : [{ type: 'theme.update', args: { patch: { design_family: family } } }],
            plan: editable.map((slide) => ({ slide_id: slide.id, instruction: `Recomponha este slide usando ${guide.name}: ${guide.look}. Preserve fatos, numeros e elementos travados do documento atual. Use as fontes e a paleta da marca. Graficos usam design ${guide.chart_design}. Preserve o conteudo editado pelo usuario.` })), emit, log: fastify.log,signal:input.signal,stream });
          return;
        }
        const commands = parseCommands(output.commands);
        const plan = parsePlan(output.plan, state.deck);
        const reply = publicReply(output.reply) || (commands.length ? 'Vou aplicar os ajustes solicitados.' : 'Podemos explorar a narrativa ou a direção visual. Por onde você prefere começar?');
        if (plan.length) {
          if (commands.length) checkChartLayout(state.deck, commands);
          await runSlidePlan({
            presentationId, principalId: principal.id, sessionId, request: input.message, reply, summary: clip(output.summary || input.message, 80),
            deck: state.deck, version: state.version, globalCommands: commands, plan, emit, log: fastify.log,signal:input.signal,stream,
          });
          return;
        }
        if (!commands.length) {
          await stream.finish(reply);
          return;
        }
        checkChartLayout(state.deck, commands);
        emit('status', { text: 'Aplicando no deck…' });
        stream.activity('apply','Validando e aplicando os ajustes');
        checkCancelled(input.signal);
        const applied = await applyToDocument(presentationId, {
          commands, actor: 'agent', actorId: principal.id, baseVersion: state.version, summary: clip(output.summary || input.message, 80),
        });
        stream.activity('apply','Alterações salvas','complete');
        emit('document', { version: applied.version, deck: applied.deck, canUndo: applied.canUndo, canRedo: applied.canRedo, turnId: applied.turnId });
        await stream.finish(reply+'\n\nAlterações salvas no deck.',applied.turnId,{ commands:commands.length,version:applied.version });
        return;
      } catch (err) {
        const repairable = (err instanceof DocumentError && err.statusCode === 422) || (err instanceof LlmError && err.code === 'AI_JSON') || err instanceof SyntaxError;
        if (!(err instanceof DocumentError)) fastify.log.warn({ presentationId }, 'Agent returned invalid JSON (edit)');
        if (!repairable || attempt === MAX_REPAIRS) throw err;
        messages.push({ role: 'assistant', content: raw.slice(0, 12000) });
        messages.push({ role: 'user', content: `Sua resposta não pôde ser aplicada: ${(err as Error).message} Corrija e responda novamente o JSON completo.` });
      }
    }
  } catch (err) {
    const message = err instanceof LlmError || err instanceof DocumentError ? err.message : 'O agente encontrou um erro inesperado. Tente novamente.';
    if (!(err instanceof LlmError || err instanceof DocumentError)) fastify.log.error({ err, presentationId }, 'Agent turn failed');
    await stream.finish(message,null,{ error:true,errorCode:err instanceof LlmError || err instanceof DocumentError ? err.code : 'AGENT_FAILED' }).catch(() => undefined);
    emit('error', { message,messageId:stream.messageId,code:err instanceof LlmError || err instanceof DocumentError ? err.code : 'AGENT_FAILED' });
  }
}

export async function chatHistory(presentationId: string) {
  const session = await query('SELECT id FROM chat_sessions WHERE presentation_id = $1 ORDER BY updated_at DESC LIMIT 1', [presentationId]);
  if (!session.rowCount) return { sessionId: null, messages: [] };
  const messages = await query(
    'SELECT * FROM (SELECT id, role, content, turn_id, metadata, created_at FROM chat_messages WHERE session_id = $1 ORDER BY created_at DESC, id DESC LIMIT 200) recent ORDER BY created_at, id',
    [session.rows[0].id],
  );
  return {
    sessionId: session.rows[0].id,
    messages: messages.rows.map((row) => ({ id: row.id, role: row.role, content: row.content, turnId: row.turn_id, metadata: row.metadata, createdAt: row.created_at })),
  };
}
