import fs from 'node:fs';

const [inputPath, outputPath, internalTokenPath, processorTokenPath] = process.argv.slice(2);
if (![inputPath, outputPath, internalTokenPath, processorTokenPath].every(Boolean)) {
  throw new Error('Usage: node patch-n8n-workflow.mjs export.json result.json internal-token-file processor-token-file');
}
const workflows = JSON.parse(fs.readFileSync(inputPath, 'utf8'));
const workflow = workflows.find((item) => item.id === '2QaYJOqfyK2WY58Q');
if (!workflow) throw new Error('OutDeck workflow not found');
const node = (name) => {
  const value = workflow.nodes.find((item) => item.name === name);
  if (!value) throw new Error(`Missing workflow node: ${name}`);
  return value;
};

node('Normalizar Briefing').parameters.jsCode = `const input = $input.first().json;
const source = input.body ?? input;
const payload = source.payload ?? {};
const jobId = source.jobId ?? source.job_id;
const presentationId = source.presentationId ?? source.presentation_id;
if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(jobId ?? ''))) throw new Error('jobId inválido');
const prompt = String(payload.prompt ?? source.prompt ?? '').trim();
if (prompt.length < 10) throw new Error('Briefing muito curto. Informe objetivo, público e mensagem.');
const slideCount = Math.max(3, Math.min(20, Number(payload.slideCount ?? payload.slide_count ?? 8) || 8));
const themeConfig = payload.themeConfig ?? payload.theme_config ?? { visual_style: 'editorial_minimal' };
const styleDirections = {
  editorial_minimal: 'Base bege clara, texto marrom escuro, marsala em pontos de ênfase e acentos suaves em couro/caramelo. Respiro amplo e tipografia editorial.',
  executive_dark: 'Base marrom profunda, texto bege de alto contraste, marsala para hierarquia e detalhes em areia. Composição executiva sem excesso de ornamentos.',
  bold_future: 'Base bege quente, marsala como cor de impacto, marrom para leitura e terracota como acento. Formas fortes com equilíbrio e legibilidade.',
};
return [{ json: {
  job_id: String(jobId), presentation_id: presentationId ? String(presentationId) : null,
  presentation_title: String(payload.title ?? prompt.slice(0, 120)),
  slide_count: slideCount, prompt,
  language: String(payload.language ?? 'pt-BR'),
  audience: String(payload.audience ?? 'geral'),
  objective: String(payload.objective ?? 'Comunicar a ideia com clareza'),
  key_message: String(payload.keyMessage ?? payload.key_message ?? ''),
  source_material: String(payload.sourceMaterial ?? payload.source_material ?? ''),
  call_to_action: String(payload.callToAction ?? payload.call_to_action ?? ''),
  tone: String(payload.tone ?? 'Claro e confiante'),
  theme_config: themeConfig,
  style_direction: styleDirections[themeConfig.visual_style] ?? styleDirections.editorial_minimal
} }];`;

// This workflow starts from an API webhook rather than a Chat Trigger. Give
// Postgres Chat Memory a stable, isolated key for each generation job.
const memory = node('Postgres Chat Memory1');
memory.parameters.sessionIdType = 'customKey';
memory.parameters.sessionKey = "={{ $('Normalizar Briefing').item.json.job_id }}";

node('Gemini Planner').parameters.text = `=Atue como diretor de criação sênior, estrategista de apresentações e arquiteto de informação. Sua responsabilidade é decidir o argumento, a progressão narrativa e a melhor forma de cada slide para este público — não apenas resumir o briefing.

Briefing completo: {{ $('Normalizar Briefing').item.json.prompt }}
Objetivo: {{ $('Normalizar Briefing').item.json.objective }}
Público e familiaridade com o tema: {{ $('Normalizar Briefing').item.json.audience }}
Tese / mensagem central: {{ $('Normalizar Briefing').item.json.key_message }}
Materiais, fontes e dados fornecidos: {{ $('Normalizar Briefing').item.json.source_material }}
Tom desejado: {{ $('Normalizar Briefing').item.json.tone }}
Ação esperada no encerramento: {{ $('Normalizar Briefing').item.json.call_to_action }}
Direção de arte: {{ $('Normalizar Briefing').item.json.style_direction }}
Idioma: {{ $('Normalizar Briefing').item.json.language }}

Antes de montar o outline, defina uma tese que responda ao objetivo, ordene os argumentos para conduzir o público até essa conclusão e varie o ritmo entre slides de contexto, argumento, evidência e decisão. Cada slide deve avançar a narrativa e ter uma única ideia dominante. Use títulos que já expressem a conclusão do slide, frases curtas e progressão clara; elimine redundância, jargão vazio, clichês e introduções genéricas.

Planeje EXATAMENTE {{ $('Normalizar Briefing').item.json.slide_count }} slides. Retorne APENAS JSON válido com presentation_title, narrative e slides_outline. Cada item de slides_outline deve conter slide_index, layout_type, purpose, title_suggestion, key_points e visual_direction. A narrativa deve explicar a tese e a sequência de raciocínio. A direção visual deve especificar hierarquia e recurso editorial compatíveis com o layout (ex.: contraste, comparação, pausa, destaque), sem solicitar recursos que o renderizador não suporta.

Layouts aceitos: title_slide, quote, two_columns, stat_highlight, bullet_points, table_grid, closing_slide. Primeiro slide: title_slide; último: closing_slide. Com 6 slides ou mais, use ao menos 4 layouts e não repita um layout em mais de dois slides consecutivos. Use stat_highlight só para números explicitamente fornecidos. Use table_grid só quando houver dados comparáveis suficientes. Citações sem fonte devem ser sínteses autorais e não atribuídas a pessoas reais. Não invente fatos, resultados, números, fontes ou contexto. Se faltar evidência, formule a ideia como hipótese, recomendação ou pergunta, sem apresentá-la como fato. Não escreva texto fora do JSON.`;

node('Gemini Composer').parameters.text = `=Atue como editor executivo e designer de informação sênior. Finalize a apresentação com copy concisa, hierarquia verbal clara e conteúdo que soe natural ao ser apresentado em voz alta. Execute as decisões narrativas do outline e respeite os limites do renderizador OutDeck.

Outline: {{ JSON.stringify($json, null, 2) }}
Briefing original: {{ $('Normalizar Briefing').item.json.prompt }}
Público: {{ $('Normalizar Briefing').item.json.audience }}
Objetivo: {{ $('Normalizar Briefing').item.json.objective }}
Mensagem central: {{ $('Normalizar Briefing').item.json.key_message }}
Materiais de referência: {{ $('Normalizar Briefing').item.json.source_material }}
Tom: {{ $('Normalizar Briefing').item.json.tone }}
Ação esperada: {{ $('Normalizar Briefing').item.json.call_to_action }}
Direção de arte aplicada pelo tema: {{ $('Normalizar Briefing').item.json.style_direction }}
Idioma: {{ $('Normalizar Briefing').item.json.language }}

Retorne APENAS um objeto JSON com:
{"presentation":{"title":"..."},"slides":[{"slide_index":0,"layout_type":"title_slide","title":"...","subtitle":"...","structured_content":{"eyebrow":"...","author":"..."},"speaker_notes":"..."}]}

Estruturas obrigatórias por layout:
- title_slide: structured_content pode conter eyebrow, author, date.
- bullet_points: structured_content.bullets = 3 a 5 frases curtas, específicas.
- two_columns: structured_content.left_column e right_column, cada um com heading e bullets (2 a 4).
- stat_highlight: structured_content.metrics = 1 a 4 objetos {value,label,detail}; números só se fornecidos no briefing.
- quote: structured_content.quote e attribution; sem atribuir a pessoa real sem fonte.
- table_grid: structured_content.columns = 2 a 4 cabeçalhos; rows = 2 a 5 arrays de células.
- closing_slide: structured_content.takeaway e cta.

Regras editoriais: Produza EXATAMENTE {{ $('Normalizar Briefing').item.json.slide_count }} slides e preserve a ordem e os layout_type do outline. Primeiro title_slide, último closing_slide. Faça títulos específicos, curtos e afirmativos. Bullets devem ser paralelos, concretos e concisos; prefira 3 ou 4 em vez do máximo. Não transfira parágrafos longos para o slide. Use speaker_notes para contexto, transições e explicações que não devem competir com a leitura. Mantenha tom e vocabulário adequados ao público. Use apenas fatos e dados fornecidos; não invente, extrapole nem atribua citações. Quando houver lacuna, use formulação qualitativa honesta. No encerramento, recupere a tese e peça a ação desejada, se houver. Não adicione instruções visuais ou texto editorial ao conteúdo visível do slide. Não use markdown nem bloco de código.`;

node('Validar presentation_spec').parameters.jsCode = `const incoming = $input.first().json;
let spec = incoming.output ?? incoming.text ?? incoming;
if (typeof spec === 'string') {
  let clean = spec.trim();
  const fence = String.fromCharCode(96).repeat(3);
  if (clean.startsWith(fence)) clean = clean.slice(3).replace(/^json\\s*/i, '');
  if (clean.endsWith(fence)) clean = clean.slice(0, -3).trim();
  try { spec = JSON.parse(clean); }
  catch { const first = clean.indexOf('{'); const last = clean.lastIndexOf('}'); if (first < 0 || last < first) throw new Error('A IA não retornou JSON'); spec = JSON.parse(clean.slice(first, last + 1)); }
}
if (spec.presentation_spec) spec = spec.presentation_spec;
const presentation = spec.presentation ?? spec;
const slides = presentation.slides;
if (!Array.isArray(slides) || !slides.length) {
  if (Array.isArray(spec.slides_outline)) throw new Error('Recebi slides_outline do planejador; valide a saída final do compositor em presentation.slides');
  throw new Error('presentation_spec sem slides (esperado presentation.slides ou slides)');
}
const expected = $('Normalizar Briefing').item.json.slide_count;
if (slides.length !== expected) throw new Error('Quantidade de slides divergente: esperado ' + expected + ', recebido ' + slides.length);
const allowed = new Set(['title_slide','bullet_points','two_columns','stat_highlight','quote','table_grid','closing_slide']);
const hasText = (value) => String(value ?? '').trim().length > 0;
const hasTextList = (value, minimum = 1) => Array.isArray(value) && value.length >= minimum && value.every(hasText);
slides.forEach((slide, index) => {
  slide.slide_index = index;
  if (!allowed.has(slide.layout_type)) throw new Error('Layout não suportado: ' + slide.layout_type);
  if (!String(slide.title ?? '').trim()) throw new Error('Slide sem título: ' + index);
  const content = slide.structured_content ?? {};
  if (slide.layout_type === 'bullet_points' && !hasTextList(content.bullets, 2)) throw new Error('bullet_points sem conteúdo suficiente');
  if (slide.layout_type === 'two_columns' && (!hasText(content.left_column?.heading) || !hasText(content.right_column?.heading) || !hasTextList(content.left_column?.bullets) || !hasTextList(content.right_column?.bullets))) throw new Error('two_columns incompleto');
  if (slide.layout_type === 'stat_highlight' && (!Array.isArray(content.metrics) || !content.metrics.length || content.metrics.some((metric) => !hasText(metric?.value) || !hasText(metric?.label)))) throw new Error('stat_highlight sem métricas válidas');
  if (slide.layout_type === 'table_grid' && (!hasTextList(content.columns, 2) || !Array.isArray(content.rows) || !content.rows.length || content.rows.some((row) => !Array.isArray(row) || row.length !== content.columns.length || !row.every(hasText)))) throw new Error('table_grid incompleto');
  if (slide.layout_type === 'quote' && !String(content.quote ?? '').trim()) throw new Error('quote sem texto');
  if (slide.layout_type === 'closing_slide' && (!hasText(content.takeaway) || !hasText(content.cta))) throw new Error('closing_slide incompleto');
});
if (slides[0].layout_type !== 'title_slide' || slides.at(-1).layout_type !== 'closing_slide') throw new Error('Abertura ou fechamento inválidos');
return [{json:{presentation_spec:spec,slides}}];`;

node('Chamar Processor').parameters.jsonBody = "={{ { job_id: $('Normalizar Briefing').item.json.job_id, presentation_title: $('Validar presentation_spec').item.json.presentation_spec.presentation?.title || $('Normalizar Briefing').item.json.presentation_title, theme_config: $('Normalizar Briefing').item.json.theme_config, slides: $('Validar presentation_spec').item.json.slides } }}";

// Deck generation is one request per job; the chat-memory nodes require a session ID
// that webhook jobs do not have and were stopping the workflow before the planner ran.
for (const name of ['Postgres Chat Memory', 'Postgres Chat Memory1']) {
  delete workflow.connections[name];
  node(name).disabled = true;
}
// The Mistral planner credential currently returns HTTP 429. Use the Gemini
// model already configured for the composer for both sequential agent nodes.
delete workflow.connections['Mistral Cloud Chat Model'];
node('Mistral Cloud Chat Model').disabled = true;
// Normalize the planner's model input so rerunning this patch is idempotent.
// The source workflow may already contain the Gemini edge; pushing blindly
// creates two identical model connections and n8n rejects the agent at runtime.
for (const outputs of Object.values(workflow.connections)) {
  for (const edges of outputs.ai_languageModel ?? []) {
    for (let index = edges.length - 1; index >= 0; index--) {
      if (edges[index].node === 'Gemini Planner') edges.splice(index, 1);
    }
  }
}
const plannerModels = workflow.connections['Google Gemini Chat Model'].ai_languageModel;
plannerModels[0].push({ node: 'Gemini Planner', type: 'ai_languageModel', index: 0 });

const internalToken = fs.readFileSync(internalTokenPath, 'utf8').trim();
const processorToken = fs.readFileSync(processorTokenPath, 'utf8').trim();
if (internalToken.length < 32 || processorToken.length < 32) throw new Error('Tokens must be at least 32 characters');
for (const item of workflow.nodes) {
  if (!item.disabled && item.type === 'n8n-nodes-base.httpRequest' && item.parameters?.url?.includes('/internal/')) {
    item.parameters.sendHeaders = true;
    item.parameters.headerParameters ??= { parameters: [] };
    const headers = item.parameters.headerParameters.parameters;
    const existing = headers.find((header) => header.name.toLowerCase() === 'x-internal-token');
    if (existing) existing.value = internalToken;
    else headers.push({ name: 'X-Internal-Token', value: internalToken });
  }
}
const processorHeaders = node('Chamar Processor').parameters.headerParameters.parameters;
const authorization = processorHeaders.find((header) => header.name.toLowerCase() === 'authorization');
if (!authorization) throw new Error('Processor Authorization header is missing');
authorization.value = `Bearer ${processorToken}`;
workflow.name = 'OutDeck - Pipeline Completo';
fs.writeFileSync(outputPath, JSON.stringify([workflow], null, 2));
console.log(JSON.stringify({ workflowId: workflow.id, name: workflow.name, active: workflow.active === true, slidesLayouts: 7, updatedInternalNodes: workflow.nodes.filter((item) => !item.disabled && item.parameters?.url?.includes('/internal/')).length }));
