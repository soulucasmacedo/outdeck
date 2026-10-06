import fs from 'node:fs';
import { randomUUID } from 'node:crypto';

const [inputPath, outputPath] = process.argv.slice(2);
if (!inputPath || !outputPath) {
  throw new Error('Usage: node patch-n8n-visual-workflow.mjs export.json patched.json');
}

const raw = JSON.parse(fs.readFileSync(inputPath, 'utf8'));
const workflows = Array.isArray(raw) ? raw : [raw];
const workflow = workflows.find((item) => item.id === '2QaYJOqfyK2WY58Q');
if (!workflow) throw new Error('OutDeck workflow not found');

const findNode = (name) => {
  const found = workflow.nodes.find((item) => item.name === name);
  if (!found) throw new Error(`Missing workflow node: ${name}`);
  return found;
};

const normalizer = findNode('Normalizar Briefing');
const planner = findNode('Gemini Planner');
const composer = findNode('Gemini Composer');
const validator = findNode('Validar presentation_spec');
const processor = findNode('Chamar Processor');
const groq = findNode('Groq Chat Model');
const gemini = findNode('Google Gemini Chat Model');
const httpTemplate = findNode('Status - DISPATCHED');

if (!groq.credentials?.groqApi) throw new Error('Groq Chat Model has no saved Groq credential');
if (groq.disabled) throw new Error('Groq Chat Model is disabled; refusing to switch providers implicitly');
if (workflow.nodes.some((item) => item.name === 'Planejador de Narrativa' || item.name === 'Compositor Visual')) {
  throw new Error('Workflow already has renamed visual agents; refusing to apply this patch twice');
}

const normalizerCode = String.raw`const input = $input.first().json;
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
const assets = Array.isArray(payload.assets) ? payload.assets : Array.isArray(source.assets) ? source.assets : [];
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
  visual_direction: String(payload.visualDirection ?? payload.visual_direction ?? ''),
  design_contract: String(payload.designContract ?? payload.design_contract ?? ''),
  assets,
  theme_config: themeConfig,
  style_direction: styleDirections[themeConfig.visual_style] ?? styleDirections.editorial_minimal
} }];`;

normalizer.parameters.jsCode = normalizerCode;

planner.parameters.text = String.raw`=Atue como estrategista editorial e diretor de criação de apresentações. Construa uma narrativa persuasiva antes de pensar nos slides: tese, progressão lógica, evidências disponíveis e ação final. Cada slide deve ter uma ideia dominante e um papel claro na história.

Briefing: {{ $('Normalizar Briefing').item.json.prompt }}
Título: {{ $('Normalizar Briefing').item.json.presentation_title }}
Objetivo: {{ $('Normalizar Briefing').item.json.objective }}
Público: {{ $('Normalizar Briefing').item.json.audience }}
Mensagem central: {{ $('Normalizar Briefing').item.json.key_message }}
Materiais, fontes e dados fornecidos: {{ $('Normalizar Briefing').item.json.source_material }}
Tom: {{ $('Normalizar Briefing').item.json.tone }}
Ação final: {{ $('Normalizar Briefing').item.json.call_to_action }}
Direção visual: {{ $('Normalizar Briefing').item.json.visual_direction }}
Contrato de design OutDeck: {{ $('Normalizar Briefing').item.json.design_contract }}
Assets anexados: {{ JSON.stringify($('Normalizar Briefing').item.json.assets) }}
Idioma: {{ $('Normalizar Briefing').item.json.language }}

Planeje exatamente {{ $('Normalizar Briefing').item.json.slide_count }} slides. Retorne somente JSON válido com presentation_title, narrative, slides_outline e image_queries. Cada slides_outline deve ter slide_index, purpose, title_suggestion, key_points e visual_direction. image_queries pode conter até 6 objetos {"slide_index":0,"query":"..."}; cada busca deve especificar sujeito, ação, ambiente, luz, ângulo e espaço negativo para texto, preferencialmente em inglês. Priorize abertura, viradas e conclusão. Não invente fatos, números, fontes ou resultados. Benefícios sem evidência devem ser formulados como hipóteses. Evite repetir assunto, cenário ou composição em slides consecutivos.`;

const prepareSearchCode = String.raw`const parseModel = (value) => {
  let output = value?.output ?? value?.text ?? value;
  if (typeof output !== 'string') return output;
  let clean = output.trim();
  const fence = String.fromCharCode(96).repeat(3);
  if (clean.startsWith(fence)) clean = clean.slice(3).replace(/^json\s*/i, '');
  if (clean.endsWith(fence)) clean = clean.slice(0, -3).trim();
  try { return JSON.parse(clean); }
  catch { const first = clean.indexOf('{'); const last = clean.lastIndexOf('}'); if (first < 0 || last < first) throw new Error('Planejador não retornou JSON válido'); return JSON.parse(clean.slice(first, last + 1)); }
};
const plan = parseModel($input.first().json);
let queries = Array.isArray(plan.image_queries) ? plan.image_queries : [];
queries = queries.map((entry) => ({ slide_index: Number.isInteger(entry?.slide_index) ? entry.slide_index : null, query: String(entry?.query ?? entry ?? '').trim().slice(0, 120) })).filter((entry) => entry.query.length >= 2);
if (!queries.length) {
  const brief = $('Normalizar Briefing').item.json;
  const fallback = [plan.presentation_title, brief.objective, brief.audience].filter(Boolean).join(' ').trim().slice(0, 120);
  if (fallback.length >= 2) queries = [{ slide_index: null, query: fallback }];
}
if (!queries.length) return [{ json: { query: 'creative business editorial', slide_index: null } }];
return queries.slice(0, 6).map((entry) => ({ json: entry }));`;

const collectSearchCode = String.raw`const parseModel = (value) => {
  let output = value?.output ?? value?.text ?? value;
  if (typeof output !== 'string') return output;
  let clean = output.trim();
  const fence = String.fromCharCode(96).repeat(3);
  if (clean.startsWith(fence)) clean = clean.slice(3).replace(/^json\s*/i, '');
  if (clean.endsWith(fence)) clean = clean.slice(0, -3).trim();
  try { return JSON.parse(clean); }
  catch { const first = clean.indexOf('{'); const last = clean.lastIndexOf('}'); if (first < 0 || last < first) throw new Error('Planejador não retornou JSON válido'); return JSON.parse(clean.slice(first, last + 1)); }
};
const plan = parseModel($items('Planejador de Narrativa')[0].json);
const photos = $input.all().flatMap((item) => Array.isArray(item.json?.photos) ? item.json.photos : Array.isArray(item.json?.body?.photos) ? item.json.body.photos : []);
const unique = new Map();
for (const photo of photos) if (Number.isInteger(photo?.id) && !unique.has(photo.id)) unique.set(photo.id, {
  id: photo.id,
  alt: String(photo.alt ?? ''),
  photographer: String(photo.photographer ?? ''),
  photographer_url: String(photo.photographer_url ?? ''),
  pexels_url: String(photo.pexels_url ?? ''),
});
return [{ json: { ...plan, pexels_candidates: [...unique.values()].slice(0, 36) } }];`;

const collectTexturesCode = String.raw`const media = $items('Juntar Pexels e roteiro')[0]?.json ?? {};
const response = $input.first()?.json ?? {};
const body = response.body ?? response;
const textures = Array.isArray(body.textures) ? body.textures : [];
return [{ json: { ...media, cloudinary_texture_candidates: textures.slice(0, 80) } }];`;

composer.parameters.text = String.raw`=Atue como designer de informação sênior e editor executivo. Transforme a narrativa em slides com composição própria e editável. Use o contrato visual e os assets fornecidos; escolha enquadramentos, camadas, formas, tipografia, gráficos e imagens quando melhorarem a compreensão. Não aplique um único preset visual a todos os slides.

Roteiro: {{ JSON.stringify($json.slides_outline, null, 2) }}
Tese narrativa: {{ $json.narrative }}
Fotos candidatas da Pexels (id, texto alternativo e créditos; use apenas se fizerem sentido): {{ JSON.stringify($json.pexels_candidates, null, 2) }}
Patterns de textura aprovados pelo usuário no Cloudinary (asset_id, nome, descrição, tags e dimensões; use somente quando ajudarem a direção de arte): {{ JSON.stringify($json.cloudinary_texture_candidates, null, 2) }}
Briefing: {{ $('Normalizar Briefing').item.json.prompt }}
Objetivo: {{ $('Normalizar Briefing').item.json.objective }}
Público: {{ $('Normalizar Briefing').item.json.audience }}
Mensagem central: {{ $('Normalizar Briefing').item.json.key_message }}
Materiais e fatos: {{ $('Normalizar Briefing').item.json.source_material }}
Tom e ação final: {{ $('Normalizar Briefing').item.json.tone }} | {{ $('Normalizar Briefing').item.json.call_to_action }}
Paleta disponível: {{ JSON.stringify($('Normalizar Briefing').item.json.theme_config) }}
Direção de arte: {{ $('Normalizar Briefing').item.json.style_direction }}
Contrato de design: {{ $('Normalizar Briefing').item.json.design_contract }}
Imagens anexadas: {{ JSON.stringify($('Normalizar Briefing').item.json.assets) }}
Idioma: {{ $('Normalizar Briefing').item.json.language }}

Retorne somente JSON válido no formato {"presentation":{"title":"..."},"slides":[...]}. Produza exatamente {{ $('Normalizar Briefing').item.json.slide_count }} slides, todos com layout_type "freeform", slide_index começando em 0, title, background_color, elements e speaker_notes. Cada slide precisa ter de 1 a 30 elementos independentes e editáveis. Use frames normalizados entre 0 e 1 (x,y,width,height) e mantenha-os dentro do slide.

Tipos permitidos: text {id,type,frame,style,text,font_face,font_size,color,bold,align,valign,margin,fill_color,fill_transparency,corner_radius,border_color,border_width}; shape {id,type,frame,style,shape,fill_color,fill_transparency,stroke_color,stroke_width,corner_radius}, com shape rect, round_rect, ellipse, line, triangle, diamond, star5 ou hexagon; path {id,type,frame,style,commands,fill_color,fill_transparency,stroke_color,stroke_width}, com comandos move,line,quadratic,cubic,close; chart {id,type,frame,style,chart_type,title,categories,series,colors,show_legend,show_values,hole_size}; image {id,type,frame,style,storage_key,fit,corner_radius,alt_text,asset_source}; texture {id,type,frame,style,cloudinary_asset_id,fit,alt_text}.

Para imagem anexada, copie exatamente um storage_key de Imagens anexadas e use asset_source "upload". Para imagem Pexels, escolha somente um id presente em Fotos candidatas e inclua temporariamente pexels_photo_id com esse número, além de alt_text; o workflow importará a imagem e adicionará storage_key e créditos. Use até 6 IDs Pexels distintos em todo o deck, sem repetir a mesma foto. Não invente IDs, URLs nem créditos. O modelo recebe descrições textuais das fotos, não os pixels; escolha pelo alt e contexto sem afirmar que viu a imagem. Se nenhuma foto servir, não use imagem.

Para texturas, use somente cloudinary_asset_id listado nos patterns Cloudinary. Use no máximo 2 texturas por slide e 8 distintas no deck. Elas devem ser camadas de superfície com opacidade baixa (style.opacity entre 0.08 e 0.3) e z_index acima do fundo ou da fotografia, mantendo a copy na camada superior; podem ocupar parte do slide ou o fundo inteiro. Não use como conteúdo principal, não invente IDs, não cubra texto e não force textura quando competir com a mensagem. O workflow importará a textura e substituirá cloudinary_asset_id por storage_key.

Crie hierarquia visual expressiva com direção de arte editorial: fotografia em escala grande, cortes assimétricos, camadas e sobreposições que conectem imagem e copy, legendas curtas e detalhes gráficos com função narrativa. Varie composição, escala e ritmo em slides consecutivos; intercale impacto e respiro. Evite layouts de dashboard, cards repetidos, ícones ou ilustrações genéricas como foco visual. Use Flowbite apenas quando sua cena representar literalmente a narrativa. Dados de gráfico só podem vir do briefing; nunca invente valores. Mantenha títulos legíveis, alto contraste, imagem sem repetição e objetos separados. Speaker_notes guarda créditos Pexels e contexto adicional. Não inclua markdown nem texto fora do JSON.`;

composer.parameters.text += `\n\nD3 + THREE.JS: O processor oferece d3_visual (network, flow, radial, area) e three_scene (orbital_system, layered_process). Use no máximo 2 visuais generativos somados por slide e no máximo 1 three_scene. D3 precisa de nodes/links coerentes com relações reais; area precisa de categories/series com números explicitamente fornecidos. Three.js precisa de 2 a 8 nodes que nomeiem componentes de um ecossistema real ou etapas reais de um processo. Mantenha legendas como elementos text PowerPoint separados. Os dois tipos viram SVGs vetoriais estáticos; o modelo nunca envia JavaScript nem markup SVG.`;

const validatorCode = String.raw`const incoming = $input.first().json;
let spec = incoming.output ?? incoming.text ?? incoming;
if (typeof spec === 'string') {
  let clean = spec.trim();
  const fence = String.fromCharCode(96).repeat(3);
  if (clean.startsWith(fence)) clean = clean.slice(3).replace(/^json\s*/i, '');
  if (clean.endsWith(fence)) clean = clean.slice(0, -3).trim();
  try { spec = JSON.parse(clean); }
  catch { const first = clean.indexOf('{'); const last = clean.lastIndexOf('}'); if (first < 0 || last < first) throw new Error('A IA não retornou JSON válido'); spec = JSON.parse(clean.slice(first, last + 1)); }
}
if (spec.presentation_spec) spec = spec.presentation_spec;
const presentation = spec.presentation ?? spec;
const slides = presentation.slides;
if (!Array.isArray(slides) || !slides.length) {
  if (Array.isArray(spec.slides_outline)) throw new Error('Recebi slides_outline do planejador; conecte a saída final do compositor.');
  throw new Error('presentation_spec sem slides (esperado presentation.slides ou slides)');
}
const brief = $('Normalizar Briefing').item.json;
const expected = brief.slide_count;
if (slides.length !== expected) throw new Error('Quantidade de slides divergente: esperado ' + expected + ', recebido ' + slides.length);
const candidates = $items('Juntar Pexels e roteiro')[0]?.json?.pexels_candidates ?? [];
const pexelsIds = new Set(candidates.map((photo) => Number(photo.id)));
const textureCandidates = $items('Juntar patterns Cloudinary')[0]?.json?.cloudinary_texture_candidates ?? [];
const textureIds = new Set(textureCandidates.map((texture) => String(texture.asset_id)));
const selectedPexelsIds = new Set();
const selectedTextureIds = new Set();
const uploadedKeys = new Set((brief.assets ?? []).map((asset) => asset.storage_key));
const types = new Set(['text','shape','path','chart','image','texture','d3_visual','three_scene']);
const finite = (value) => typeof value === 'number' && Number.isFinite(value);
slides.forEach((slide, index) => {
  slide.slide_index = index;
  if (!slide.layout_type) slide.layout_type = 'freeform';
  if (slide.layout_type !== 'freeform') throw new Error('Use layout_type freeform no slide ' + index);
  if (!String(slide.title ?? '').trim()) throw new Error('Slide sem título: ' + index);
  if (!Array.isArray(slide.elements) || slide.elements.length < 1 || slide.elements.length > 120) throw new Error('Slide freeform sem elements válidos: ' + index);
  let textureCount = 0;
  for (const element of slide.elements) {
    if (!types.has(element?.type)) throw new Error('Tipo de elemento não suportado no slide ' + index + ': ' + element?.type);
    const frame = element.frame ?? {};
    if (![frame.x,frame.y,frame.width,frame.height].every(finite) || frame.x < 0 || frame.y < 0 || frame.width <= 0 || frame.height <= 0 || frame.x + frame.width > 1.001 || frame.y + frame.height > 1.001) throw new Error('Frame inválido no slide ' + index + ', elemento ' + element.id);
    if (element.type === 'text' && !String(element.text ?? '').trim()) throw new Error('Elemento de texto vazio no slide ' + index);
    if (element.type === 'image') {
      if (element.pexels_photo_id !== undefined) {
        if (!pexelsIds.has(Number(element.pexels_photo_id))) throw new Error('ID Pexels não encontrado entre os candidatos no slide ' + index);
        selectedPexelsIds.add(Number(element.pexels_photo_id));
      } else if (!uploadedKeys.has(element.storage_key)) {
        throw new Error('Imagem deve usar um asset anexado ou foto Pexels candidata no slide ' + index);
      }
    }
    if (element.type === 'texture') {
      const textureId = String(element.cloudinary_asset_id ?? '');
      if (!textureIds.has(textureId)) throw new Error('Texture deve usar um asset_id listado pelo Cloudinary no slide ' + index);
      selectedTextureIds.add(textureId);
      textureCount += 1;
      if (textureCount > 2) throw new Error('Use no máximo 2 texturas Cloudinary por slide.');
      const opacity = Number(element.style?.opacity ?? 0.2);
      if (!finite(opacity) || opacity < 0 || opacity > 0.3) throw new Error('Texturas devem ter opacity entre 0 e 0.3 no slide ' + index);
    }
  }
});
if (selectedPexelsIds.size > 6) throw new Error('Use no máximo 6 fotos Pexels distintas por apresentação');
if (selectedTextureIds.size > 8) throw new Error('Use no máximo 8 textures Cloudinary distintas por apresentação');
return [{ json: { presentation_spec: spec, slides } }];`;

const prepareImportsCode = String.raw`const slides = $input.first().json.slides ?? [];
const photoIds = [...new Set(slides.flatMap((slide) => (slide.elements ?? []).filter((element) => element.type === 'image' && Number.isInteger(Number(element.pexels_photo_id))).map((element) => Number(element.pexels_photo_id))))].slice(0, 6);
const cloudinaryAssetIds = [...new Set(slides.flatMap((slide) => (slide.elements ?? []).filter((element) => element.type === 'texture' && element.cloudinary_asset_id).map((element) => String(element.cloudinary_asset_id))))].slice(0, 8);
return [{ json: { photo_ids: photoIds, cloudinary_asset_ids: cloudinaryAssetIds } }];`;

const applyAssetsCode = String.raw`const validated = $items('Validar presentation_spec')[0].json;
const raw = $input.first().json ?? {};
const response = raw.body ?? raw;
const imported = new Map((Array.isArray(response.assets) ? response.assets : []).map((asset) => [Number(asset.photo_id), asset]));
const importedTextures = new Map((Array.isArray(response.textures) ? response.textures : []).map((asset) => [String(asset.cloudinary_asset_id), asset]));
for (const slide of validated.slides) {
  const elements = [];
  for (const element of slide.elements ?? []) {
    if (element.type === 'image' && element.pexels_photo_id !== undefined) {
      const asset = imported.get(Number(element.pexels_photo_id));
      if (!asset?.storage_key) continue;
      element.storage_key = asset.storage_key;
      element.asset_source = 'pexels';
      element.alt_text = String(asset.alt_text ?? element.alt_text ?? '');
      element.photographer = String(asset.photographer ?? '');
      element.photographer_url = String(asset.photographer_url ?? '');
      element.source_url = String(asset.source_url ?? '');
      delete element.pexels_photo_id;
    }
    if (element.type === 'texture' && element.cloudinary_asset_id !== undefined) {
      const asset = importedTextures.get(String(element.cloudinary_asset_id));
      if (!asset?.storage_key) continue;
      element.storage_key = asset.storage_key;
      element.alt_text = String(asset.alt_text || element.alt_text || 'Textura visual');
      delete element.cloudinary_asset_id;
    }
    elements.push(element);
  }
  slide.elements = elements;
  if (!slide.elements.length) {
    slide.elements.push({
      id: 'fallback-title-' + slide.slide_index,
      type: 'text',
      frame: { x: 0.08, y: 0.12, width: 0.84, height: 0.76 },
      style: { z_index: 1, opacity: 1, rotation: 0 },
      text: slide.title,
      font_face: 'Aptos Display',
      font_size: 30,
      color: '382824',
      bold: true,
      align: 'left',
      valign: 'middle',
    });
  }
}
return [{ json: { presentation_spec: validated.presentation_spec, slides: validated.slides } }];`;

const oldPlannerName = planner.name;
const oldComposerName = composer.name;
const newPlannerName = 'Planejador de Narrativa';
const newComposerName = 'Compositor Visual';

function renameNode(oldName, newName) {
  const target = findNode(oldName);
  target.name = newName;
  if (workflow.connections[oldName]) {
    workflow.connections[newName] = workflow.connections[oldName];
    delete workflow.connections[oldName];
  }
  for (const connections of Object.values(workflow.connections)) {
    for (const outputs of Object.values(connections)) {
      for (const group of outputs) {
        for (const edge of group) if (edge.node === oldName) edge.node = newName;
      }
    }
  }
  for (const node of workflow.nodes) {
    const visit = (value) => {
      if (typeof value === 'string') return value
        .replaceAll(`$('${oldName}')`, `$('${newName}')`)
        .replaceAll(`$items('${oldName}')`, `$items('${newName}')`);
      if (Array.isArray(value)) return value.map(visit);
      if (value && typeof value === 'object') for (const key of Object.keys(value)) value[key] = visit(value[key]);
      return value;
    };
    node.parameters = visit(node.parameters);
  }
}

renameNode(oldPlannerName, newPlannerName);
renameNode(oldComposerName, newComposerName);
planner.parameters.text = planner.parameters.text;
composer.parameters.text = composer.parameters.text;

const addedNames = [
  'Preparar buscas Pexels',
  'Buscar imagens Pexels',
  'Juntar Pexels e roteiro',
  'Buscar patterns Cloudinary',
  'Juntar patterns Cloudinary',
  'Preparar importações Pexels',
  'Importar imagens Pexels',
  'Aplicar assets Pexels',
];
for (const name of addedNames) {
  if (workflow.nodes.some((item) => item.name === name)) throw new Error(`Node already exists: ${name}`);
}

function positionOf(node, dx = 0, dy = 180) {
  const position = Array.isArray(node.position) ? node.position : [0, 0];
  return [Number(position[0]) + dx, Number(position[1]) + dy];
}

function createCodeNode(name, jsCode, position) {
  const result = structuredClone(validator);
  result.id = randomUUID();
  result.name = name;
  result.position = position;
  result.parameters = { jsCode };
  return result;
}

function createHttpNode(name, method, url, position, bodyExpression, queryParameters) {
  const result = structuredClone(httpTemplate);
  result.id = randomUUID();
  result.name = name;
  result.position = position;
  result.parameters = structuredClone(httpTemplate.parameters);
  const params = result.parameters;
  params.method = method;
  params.url = url;
  params.sendHeaders = true;
  params.sendBody = Boolean(bodyExpression);
  params.options = {};
  if (queryParameters) {
    params.sendQuery = true;
    params.queryParameters = { parameters: queryParameters };
    delete params.specifyBody;
    delete params.jsonBody;
  } else {
    delete params.sendQuery;
    delete params.queryParameters;
  }
  if (bodyExpression) {
    params.specifyBody = 'json';
    params.jsonBody = bodyExpression;
  } else {
    delete params.specifyBody;
    delete params.jsonBody;
  }
  result.onError = 'continueRegularOutput';
  return result;
}

const plannerPosition = planner.position ?? [0, 0];
const composerPosition = composer.position ?? [plannerPosition[0] + 900, plannerPosition[1]];
const validatorPosition = validator.position ?? [composerPosition[0] + 260, composerPosition[1]];
const newNodes = [
  createCodeNode('Preparar buscas Pexels', prepareSearchCode, positionOf(planner, 0, 180)),
  createHttpNode('Buscar imagens Pexels', 'GET', 'http://172.17.0.1:8084/internal/media/pexels/search', positionOf(planner, 240, 180), null, [
    { name: 'q', value: '={{ $json.query }}' },
    { name: 'orientation', value: 'landscape' },
    { name: 'per_page', value: '6' },
  ]),
  createCodeNode('Juntar Pexels e roteiro', collectSearchCode, positionOf(planner, 480, 180)),
  createHttpNode('Buscar patterns Cloudinary', 'GET', 'http://172.17.0.1:8084/internal/media/cloudinary/textures', positionOf(planner, 720, 180), null, null),
  createCodeNode('Juntar patterns Cloudinary', collectTexturesCode, positionOf(planner, 960, 180)),
  createCodeNode('Preparar importações Pexels', prepareImportsCode, positionOf(validator, 0, 180)),
  createHttpNode('Importar imagens Pexels', 'POST', 'http://172.17.0.1:8084/internal/media/pexels/import-batch', positionOf(validator, 240, 180), '={{ { photoIds: $json.photo_ids, cloudinaryAssetIds: $json.cloudinary_asset_ids } }}', null),
  createCodeNode('Aplicar assets Pexels', applyAssetsCode, positionOf(validator, 480, 180)),
];
workflow.nodes.push(...newNodes);

processor.parameters.jsonBody = "={{ { job_id: $('Normalizar Briefing').item.json.job_id, presentation_title: $('Validar presentation_spec').item.json.presentation_spec.presentation?.title || $('Normalizar Briefing').item.json.presentation_title, theme_config: $('Normalizar Briefing').item.json.theme_config, slides: $('Aplicar assets Pexels').item.json.slides } }}";
validator.parameters.jsCode = validatorCode;
gemini.disabled = true;
groq.disabled = false;

const setMain = (from, to) => {
  const connection = workflow.connections[from] ?? {};
  connection.main = [[{ node: to, type: 'main', index: 0 }]];
  workflow.connections[from] = connection;
};
setMain('Planejador de Narrativa', 'Status - GENERATING OUTLINE');
setMain('Status - GENERATING OUTLINE', 'Preparar buscas Pexels');
setMain('Preparar buscas Pexels', 'Buscar imagens Pexels');
setMain('Buscar imagens Pexels', 'Juntar Pexels e roteiro');
setMain('Juntar Pexels e roteiro', 'Buscar patterns Cloudinary');
setMain('Buscar patterns Cloudinary', 'Juntar patterns Cloudinary');
setMain('Juntar patterns Cloudinary', 'Compositor Visual');
setMain('Compositor Visual', 'Validar presentation_spec');
setMain('Validar presentation_spec', 'Status - EXPANDING SLIDES');
setMain('Status - EXPANDING SLIDES', 'Preparar importações Pexels');
setMain('Preparar importações Pexels', 'Importar imagens Pexels');
setMain('Importar imagens Pexels', 'Aplicar assets Pexels');
setMain('Aplicar assets Pexels', 'Status - WAITING FOR ASSETS');
setMain('Status - WAITING FOR ASSETS', 'Chamar Processor');

delete workflow.connections['Google Gemini Chat Model'];
workflow.connections['Groq Chat Model'] = {
  ...(workflow.connections['Groq Chat Model'] ?? {}),
  ai_languageModel: [[
    { node: newComposerName, type: 'ai_languageModel', index: 0 },
    { node: newPlannerName, type: 'ai_languageModel', index: 0 },
  ]],
};

const output = Array.isArray(raw) ? workflows : workflow;
fs.writeFileSync(outputPath, JSON.stringify(output, null, 2) + '\n', 'utf8');
console.log(JSON.stringify({ workflow: workflow.name, id: workflow.id, nodeCount: workflow.nodes.length, plannerModel: groq.parameters.model, outputPath }));
