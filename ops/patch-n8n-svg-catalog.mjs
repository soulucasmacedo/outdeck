import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const [inputPath, outputPath] = process.argv.slice(2);
if (!inputPath || !outputPath) {
  throw new Error('Usage: node patch-n8n-svg-catalog.mjs workflow-export.json workflow-updated.json');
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
const planner = findNode('Planejador de Narrativa');
const composer = findNode('Compositor Visual');
const pexelsJoin = findNode('Juntar Pexels e roteiro');
const pexelsPrepare = findNode('Preparar buscas Pexels');
const validator = findNode('Validar presentation_spec');
const codeTemplate = validator;
const httpTemplate = findNode('Buscar imagens Pexels');
const optionalNode = (...names) => workflow.nodes.find((node) => names.includes(node.name));
const normalizeNodeName = (name) => String(name ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const importsPrepare = workflow.nodes.find((node) => normalizeNodeName(node.name) === 'preparar importacoes pexels');
const importsRequest = optionalNode('Importar imagens Pexels');
const applyAssets = optionalNode('Aplicar assets Pexels');
if (!importsPrepare || !importsRequest || !applyAssets) {
  throw new Error('Nodes de importaÃ§Ã£o Pexels nÃ£o encontrados; o patch incremental requer o workflow de composiÃ§Ã£o visual.');
}

const names = ['Preparar buscas SVG', 'Buscar SVGs', 'Juntar SVGs'];
const present = names.map((name) => workflow.nodes.some((node) => node.name === name));
if (present.some(Boolean) && !present.every(Boolean)) throw new Error('O workflow contÃ©m sÃ³ parte dos nodes SVG; restaure o export e aplique o patch completo.');
const cloudinaryNames = ['Buscar patterns Cloudinary', 'Juntar patterns Cloudinary'];
const cloudinaryPresent = cloudinaryNames.map((name) => workflow.nodes.some((node) => node.name === name));
if (cloudinaryPresent.some(Boolean) && !cloudinaryPresent.every(Boolean)) throw new Error('O workflow contÃ©m sÃ³ parte dos nodes Cloudinary; restaure o export e aplique o patch completo.');

const prepareCode = String.raw`const base = $input.first().json ?? {};
let queries = Array.isArray(base.svg_queries) ? base.svg_queries : [];
queries = queries.map((entry) => ({
  slide_index: Number.isInteger(entry?.slide_index) ? entry.slide_index : null,
  query: String(entry?.query ?? entry ?? '').trim().slice(0, 140),
})).filter((entry) => entry.query.length >= 2);
if (!queries.length) {
  const outline = Array.isArray(base.slides_outline) ? base.slides_outline : [];
  queries = outline.slice(0, 6).map((slide) => ({
    slide_index: Number.isInteger(slide?.slide_index) ? slide.slide_index : null,
    query: [slide?.title_suggestion, slide?.purpose, ...(Array.isArray(slide?.key_points) ? slide.key_points.slice(0, 2) : [])]
      .filter(Boolean).join(' ').trim().slice(0, 140),
  })).filter((entry) => entry.query.length >= 2);
}
if (!queries.length) queries = [{ slide_index: null, query: [base.presentation_title, base.narrative].filter(Boolean).join(' ').slice(0, 140) || 'business strategy ideas' }];
return queries.slice(0, 6).map((entry) => ({ json: entry }));`;

const joinCode = String.raw`let base = {};
try { base = $items('Juntar patterns Cloudinary')[0]?.json ?? {}; } catch {}
if (!Object.keys(base).length) base = $items('Juntar Pexels e roteiro')[0]?.json ?? {};
const responses = $input.all().flatMap((item) => {
  const value = item.json ?? {};
  const body = value.body ?? value;
  return Array.isArray(body.results) ? body.results : Array.isArray(body.assets) ? body.assets : [];
});
const unique = new Map();
for (const asset of responses) {
  const id = String(asset?.id ?? '');
  if (!/^(?:phosphor|flowbite):[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id) || unique.has(id)) continue;
  unique.set(id, {
    id,
    name: String(asset.name ?? ''),
    summary: String(asset.summary ?? ''),
    categories: Array.isArray(asset.categories) ? asset.categories : [],
    tags: Array.isArray(asset.tags) ? asset.tags : [],
    variants: Array.isArray(asset.variants) ? asset.variants : ['duotone'],
    default_variant: String(asset.default_variant ?? 'duotone'),
    library: String(asset.library ?? (id.startsWith('flowbite:') ? 'flowbite' : 'phosphor')),
  });
}
const queryText = [
  ...(Array.isArray(base.svg_queries) ? base.svg_queries.map((entry) => entry?.query ?? entry) : []),
  ...(Array.isArray(base.slides_outline) ? base.slides_outline.flatMap((slide) => [slide?.title_suggestion, slide?.purpose, ...(slide?.key_points ?? [])]) : []),
].filter(Boolean).join(' ').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const queryTerms = [...new Set(queryText.match(/[a-z0-9]{3,}/g) ?? [])];
const searchText = (asset) => [asset.id, asset.name, asset.summary, ...(asset.categories ?? []), ...(asset.tags ?? [])]
  .join(' ').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const relevance = (asset) => {
  const text = searchText(asset);
  let score = queryTerms.reduce((total, term) => total + (text.includes(term) ? 1 : 0), 0);
  if (/(eye|eyelid|bleph|ocular|palpebra|olhar)/.test(queryText) && /(eye|eyelid|ocular|vision|hand-eye)/.test(text)) score += 5;
  if (/(medical|health|clinical|surgeon|consult|risco|saude)/.test(queryText) && /(medical|health|clinical|doctor|hospital|bandaid|first-aid|clipboard)/.test(text)) score += 2;
  return score;
};
const ranked = [...unique.values()].sort((a, b) => relevance(b) - relevance(a));
return [{ json: { ...base, svg_candidates: ranked.slice(0, 18) } }];`;

const cloudinaryJoinCode = String.raw`const media = $items('Juntar Pexels e roteiro')[0]?.json ?? {};
const raw = $input.first()?.json ?? {};
const response = raw.body ?? raw;
const textures = Array.isArray(response.textures) ? response.textures : [];
const compact = textures.map((texture) => ({
  asset_id: String(texture?.asset_id ?? ''),
  name: String(texture?.name ?? ''),
  description: String(texture?.description ?? '').slice(0, 240),
  tags: Array.isArray(texture?.tags) ? texture.tags.slice(0, 8) : [],
  width: Number(texture?.width) || undefined,
  height: Number(texture?.height) || undefined,
})).filter((texture) => texture.asset_id);
const editorialPattern = /(paper|linen|weav|tactile|noise|grain|speck|fibr|subtle|surface|plaster|washi|tweed|cloth|fabric|textur|wall|dots|brushed)/i;
const selected = [
  ...compact.filter((texture) => editorialPattern.test([texture.name, texture.description, ...texture.tags].join(' '))),
  ...compact.filter((texture) => !editorialPattern.test([texture.name, texture.description, ...texture.tags].join(' '))),
];
return [{ json: { ...media, cloudinary_texture_candidates: selected.slice(0, 16) } }];`;

const prepareImportsCode = String.raw`const slides = $items('Validar presentation_spec')[0]?.json?.slides ?? [];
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
      element.type = 'image';
      element.asset_source = 'cloudinary';
      element.fit = element.fit || 'cover';
      element.corner_radius = 0;
      delete element.cloudinary_asset_id;
    }
    elements.push(element);
  }
  slide.elements = elements;
  if (!slide.elements.length) slide.elements.push({
    id: 'fallback-title-' + slide.slide_index,
    type: 'text',
    frame: { x: 0.08, y: 0.12, width: 0.84, height: 0.76 },
    style: { z_index: 1, opacity: 1, rotation: 0 },
    text: slide.title,
    font_role: 'display',
    font_size: 30,
    color: '382824',
    bold: true,
    align: 'left',
    valign: 'middle',
  });
}
return [{ json: { presentation_spec: validated.presentation_spec, slides: validated.slides } }];`;

const pexelsPrepareCode = String(pexelsPrepare.parameters.jsCode ?? '');
if (/return queries\.slice\(0,\s*3\)/.test(pexelsPrepareCode)) {
  pexelsPrepare.parameters.jsCode = pexelsPrepareCode.replace(/return queries\.slice\(0,\s*3\)/, 'return queries.slice(0, 6)');
} else if (!/return queries\.slice\(0,\s*6\)/.test(pexelsPrepareCode)) {
  throw new Error('Could not find the Pexels query limit in Preparar buscas Pexels');
}

const pexelsJoinCode = String(pexelsJoin.parameters.jsCode ?? '');
if (/pexels_candidates:\s*\[\.\.\.unique\.values\(\)\]\.slice\(0,\s*18\)/.test(pexelsJoinCode)) {
  pexelsJoin.parameters.jsCode = pexelsJoinCode.replace(
    /(pexels_candidates:\s*\[\.\.\.unique\.values\(\)\]\.slice\(0,\s*)18(\s*\))/, (_, prefix, suffix) => `${prefix}36${suffix}`,
  );
} else if (!/pexels_candidates:\s*\[\.\.\.unique\.values\(\)\]\.slice\(0,\s*36\)/.test(pexelsJoinCode)) {
  throw new Error('Could not find the Pexels candidate limit in Juntar Pexels e roteiro');
}

function parseModel(value, briefContext = {}) {
  let output = value?.output ?? value?.text ?? value;
  const sanitizePlan = (plan) => {
    if (!plan || typeof plan !== 'object' || Array.isArray(plan)) return plan;
    const brief = briefContext ?? {};
    const promptText = String(brief.prompt ?? '');
    const normalizedPrompt = promptText.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    const mentionsBeforeAfter = /(?:antes\s*(?:e|\/|&|[-–])\s*depois|before\s*(?:and|\/|&|[-–])\s*after)/i;
    const forbidden = mentionsBeforeAfter.test(promptText)
      && (/\b(?:nunca|nao|evite|proib(?:ido|ida|ir|icao)|sem)\b/.test(normalizedPrompt)
        || /\b(?:never|do not|don't|avoid|prohibit(?:ed)?)\b/i.test(promptText));
    if (!forbidden) return plan;
    const visualComparison = /(?:antes\s*(?:e|\/|&|[-–])\s*depois|before\s*(?:and|\/|&|[-–])\s*after)/i;
    for (const slide of Array.isArray(plan.slides_outline) ? plan.slides_outline : []) {
      if (visualComparison.test(String(slide?.visual_direction ?? ''))) {
        slide.visual_direction = 'Single editorial composition with clear reading space';
      }
    }
    for (const field of ['image_queries','svg_queries']) {
      if (Array.isArray(plan[field])) plan[field] = plan[field].filter((entry) => !visualComparison.test(String(entry?.query ?? entry ?? '')));
    }
    return plan;
  };
  if (typeof output !== 'string') return sanitizePlan(output);
  let clean = output.trim();
  const fence = String.fromCharCode(96).repeat(3);
  if (clean.startsWith(fence)) clean = clean.slice(3).replace(/^json\s*/i, '');
  if (clean.endsWith(fence)) clean = clean.slice(0, -3).trim();
  const start = clean.search(/[\[{]/);
  if (start < 0) throw new Error('Model did not return a JSON object');
  clean = clean.slice(start);
  const stack = [];
  let inString = false;
  let escaped = false;
  let end = -1;
  for (let index = 0; index < clean.length; index += 1) {
    const char = clean[index];
    if (inString) {
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === '"') inString = false;
      continue;
    }
    if (char === '"') { inString = true; continue; }
    if (char === '{') stack.push('}');
    else if (char === '[') stack.push(']');
    else if (char === '}' || char === ']') {
      if (stack[stack.length - 1] !== char) break;
      stack.pop();
      if (!stack.length) { end = index + 1; break; }
    }
  }
  const candidate = end > 0 ? clean.slice(0, end) : clean;
  try { return sanitizePlan(JSON.parse(candidate)); }
  catch (initialError) {
    const repaired = candidate
      .replace(/([}\]])(\s*)(?=[{\[])/g, '$1,$2')
      .replace(/([}\]])(\s*)(?="[^"\\]*(?:\\.[^"\\]*)*"\s*:)/g, '$1,$2')
      .replace(/("(?:\\.|[^"\\])*"|true|false|null|-?\d+(?:\.\d+)?)(\s+)(?=(?:"|true\b|false\b|null\b|-?\d))/g, '$1,$2')
      .replace(/,\s*([}\]])/g, '$1');
    try { return sanitizePlan(JSON.parse(repaired)); }
    catch (repairError) {
      const completeObjectArray = (source, field) => {
        const marker = new RegExp('"' + field + '"\\s*:\\s*\\[').exec(source);
        if (!marker) return [];
        const start = marker.index + marker[0].length;
        const found = [];
        let objectStart = -1, depth = 0, inString = false, escaped = false;
        for (let index = start; index < source.length; index += 1) {
          const char = source[index];
          if (inString) {
            if (escaped) escaped = false;
            else if (char === '\\') escaped = true;
            else if (char === '"') inString = false;
            continue;
          }
          if (char === '"') { inString = true; continue; }
          if (char === '{') { if (depth === 0) objectStart = index; depth += 1; continue; }
          if (char === '}') {
            if (depth > 0) depth -= 1;
            if (depth === 0 && objectStart >= 0) {
              try { found.push(JSON.parse(source.slice(objectStart, index + 1))); } catch {}
              objectStart = -1;
            }
            continue;
          }
          if (char === ']' && depth === 0) break;
        }
        return found;
      };
      const recoverTruncatedOutline = (source) => {
        const brief = briefContext ?? {};
        const expected = Math.max(3, Math.min(20, Number(brief.slide_count) || 8));
        const complete = completeObjectArray(source, 'slides_outline');
        if (complete.length < Math.max(3, Math.ceil(expected * 0.75))) return null;
        const parsedStringField = (field) => {
          const match = new RegExp('"' + field + '"\\s*:\\s*("(?:\\\\.|[^"\\\\])*")').exec(source);
          if (!match) return '';
          try { return JSON.parse(match[1]); } catch { return ''; }
        };
        const clipWords = (value, limit) => String(value ?? '').trim().split(/\s+/).filter(Boolean).slice(0, limit).join(' ');
        const byIndex = new Map();
        for (let offset = 0; offset < complete.length; offset += 1) {
          const slide = complete[offset];
          const index = Number.isInteger(Number(slide?.slide_index)) ? Number(slide.slide_index) : offset;
          if (index >= 0 && index < expected && !byIndex.has(index)) byIndex.set(index, { ...slide, slide_index: index });
        }
        const keyMessage = clipWords(brief.key_message ?? brief.keyMessage, 12);
        const objective = clipWords(brief.objective, 12);
        const action = clipWords(brief.call_to_action ?? brief.callToAction, 10);
        const fallbackPointA = action || keyMessage || 'Definir objetivo e critérios';
        const fallbackPointB = keyMessage || objective || 'Confirmar o próximo passo';
        const slides_outline = [];
        for (let index = 0; index < expected; index += 1) {
          slides_outline.push(byIndex.get(index) ?? {
            slide_index: index,
            title_suggestion: index === expected - 1 ? clipWords(action, 7) || 'Definir próximos passos' : index === expected - 2 ? 'Perguntas para decidir' : 'O que considerar',
            purpose: index === expected - 1 ? 'Concluir com a ação desejada' : index === expected - 2 ? 'Organizar critérios e expectativas' : 'Reforçar a mensagem do briefing',
            key_points: [fallbackPointA, fallbackPointB],
            visual_direction: 'Composição editorial simples com foco e área de leitura',
          });
        }
        const narrative = parsedStringField('narrative') || clipWords(brief.key_message ?? brief.objective, 16);
        return sanitizePlan({
          presentation_title: parsedStringField('presentation_title') || String(brief.presentation_title ?? brief.title ?? 'Apresentação'),
          narrative,
          slides_outline,
          image_queries: [],
          svg_queries: [],
          planner_recovery: { truncated_json: true, complete_outline_slides: complete.length, expected_slides: expected },
        });
      };
      const recovered = recoverTruncatedOutline(clean);
      if (recovered) return recovered;
      throw new Error('Model returned malformed JSON: ' + String(repairError?.message || initialError?.message || 'parse failed'));
    }
  }
}

const parserProbe = parseModel('{"slides":[{"title":"one"}\n {"title":"two"}]}');
if (!Array.isArray(parserProbe.slides) || parserProbe.slides.length !== 2) {
  throw new Error('Resilient model JSON parser failed its missing-comma check');
}

const installResilientModelParser = (node) => {
  const source = String(node.parameters.jsCode ?? '');
  const planMarker = '\nconst plan =';
  const planIndex = source.indexOf(planMarker);
  if (planIndex < 0) throw new Error('Could not find parseModel boundary in ' + node.name);
  const tail = source.slice(planIndex).replace(/const plan = parseModel\(([^;\n]+)\);/, "const plan = parseModel($1, $('Normalizar Briefing').item.json);");
  node.parameters.jsCode = 'const parseModel = ' + parseModel.toString() + ';' + tail;
};
installResilientModelParser(pexelsPrepare);
installResilientModelParser(pexelsJoin);
planner.parameters.text = String(planner.parameters.text ?? '').replace(/image_queries deve conter de 0 a 3 objetos/g, 'image_queries deve conter atÃ© 6 objetos');

const plannerRule = `\n\nCATÃLOGO VISUAL OUTDECK: AlÃ©m de image_queries, retorne svg_queries com atÃ© 6 objetos {"slide_index":0,"query":"..."}. Cada query deve nomear o conceito visual especÃ­fico a ilustrar (por exemplo, revisÃ£o humana, fluxo de automaÃ§Ã£o, crescimento ou aprovaÃ§Ã£o), em termos que possam localizar um Ã­cone semÃ¢ntico. NÃ£o peÃ§a quadrados, polÃ­gonos ou ornamentos aleatÃ³rios.`;
if (!String(planner.parameters.text ?? '').includes('CATÃLOGO VISUAL OUTDECK')) {
  planner.parameters.text = String(planner.parameters.text ?? '') + plannerRule;
}

const composerRule = `\n\nSVGs REAIS DO CATÃLOGO: OpÃ§Ãµes pesquisadas para este roteiro (cada item contÃ©m id, significado, tags, variante e caminho do arquivo): {{ JSON.stringify($json.svg_candidates, null, 2) }}. O catÃ¡logo mistura Ã­cones Phosphor em duotone e ilustraÃ§Ãµes de cena Flowbite em 3D, com variantes claras/escuras. Quando um candidato ajudar a contar a histÃ³ria, use 1 ou 2 elementos {"id":"svg-...","type":"svg_asset","asset_id":"phosphor:slug-exato","variant":"duotone","color":"HEX","secondary_color":"HEX","alt_text":"...","frame":{"x":0,"y":0,"width":0.2,"height":0.2},"style":{"z_index":1,"opacity":1}}. Para uma cena completa, use id de famÃ­lia flowbite, por exemplo asset_id "flowbite:group-brainstorming" e variant "light" ou "dark". Copie asset_id exatamente de um candidato. Phosphor aceita thin, light, regular, bold, fill ou duotone; Flowbite aceita light ou dark. Para uma cena Flowbite escolha enquadramento amplo e preserve suas cores originais. O renderer insere o SVG original; nunca escreva path, conteÃºdo SVG, URLs nem invente asset_id. O workflow rejeita paths vetoriais livres. Limite formas a no mÃ¡ximo 3 por slide, somente rect, round_rect, ellipse ou line, e use cada uma como painel, recorte ou separador com funÃ§Ã£o clara. NÃ£o use formas geomÃ©tricas abstratas decorativas para preencher espaÃ§o. Prefira imagem Pexels/anexada para fotografia e SVG semÃ¢ntico para conceitos. Patterns Cloudinary aprovados pelo usuÃ¡rio estÃ£o em cloudinary_texture_candidates: use no mÃ¡ximo 2 por slide e 8 por deck; crie camadas de textura com baixa opacidade e z_index abaixo da copy. O workflow importa o asset_id selecionado para um storage_key antes do processor. SCHEMA VIGENTE: tipos possÃ­veis sÃ£o text, shape, svg_asset, image, texture, chart, d3_visual e three_scene. shape sÃ³ aceita rect, round_rect, ellipse ou line. O tipo path e polÃ­gonos triangle, diamond, star5 ou hexagon serÃ£o rejeitados, mesmo se aparecerem em instruÃ§Ãµes anteriores.`;
if (!String(composer.parameters.text ?? '').includes('SVGs REAIS DO CATÃLOGO')) {
  composer.parameters.text = String(composer.parameters.text ?? '') + composerRule;
}

composer.parameters.text = String(composer.parameters.text ?? '')
  .replace('pode reutilizar uma foto jÃ¡ escolhida.', 'nÃ£o repita a mesma foto no deck.')
  .replace(
    'Priorize a cena Flowbite e um Ãºnico Ã­cone semÃ¢ntico; se houver mais candidatos, remova os menos importantes antes de devolver o JSON.',
    'Use uma cena Flowbite apenas quando ela representar exatamente a ideia; prefira fotos relevantes e Ã­cones semÃ¢nticos pontuais.',
  );

const svgLimitRule = `\n\nLIMITE DE SVG POR SLIDE: Antes de responder, conte os elementos svg_asset de cada slide. Use no mÃ¡ximo 2 no total e no mÃ¡ximo 1 asset_id flowbite:. Use uma cena Flowbite apenas quando ela representar exatamente a ideia do slide. Priorize imagens anexadas ou fotos Pexels relevantes; use Ã­cones sÃ³ quando explicarem uma aÃ§Ã£o ou relaÃ§Ã£o.`;
if (!String(composer.parameters.text ?? '').includes('LIMITE DE SVG POR SLIDE')) {
  composer.parameters.text = String(composer.parameters.text ?? '') + svgLimitRule;
}

const plannerArtDirection = `\n\nART DIRECTION EDITORIAL OUTDECK V2: Para cada slide, defina visual_direction com uma imagem mental concreta, a relaÃ§Ã£o entre o foco visual e a copy, o enquadramento e o espaÃ§o reservado ao texto. Planeje de 0 a 6 image_queries com slide_index, conforme o nÃºmero de slides; priorize abertura, viradas da narrativa e conclusÃ£o. Escreva buscas fotogrÃ¡ficas especÃ­ficas em inglÃªs com sujeito, aÃ§Ã£o, ambiente, luz, Ã¢ngulo e espaÃ§o negativo. NÃ£o use buscas genÃ©ricas como business team ou technology; evite repetir assunto, cenÃ¡rio e enquadramento.`;
if (!String(planner.parameters.text ?? '').includes('ART DIRECTION EDITORIAL OUTDECK V2')) {
  planner.parameters.text = String(planner.parameters.text ?? '') + plannerArtDirection;
}

const composerArtDirection = `\n\nDIREÃ‡ÃƒO DE ARTE EDITORIAL OUTDECK V2: FaÃ§a cada deck parecer uma publicaÃ§Ã£o ou campanha art-directed, nÃ£o uma apresentaÃ§Ã£o corporativa de cards. Antes do JSON, defina uma tese visual para o deck: paleta com papÃ©is, linguagem tipogrÃ¡fica, materiais/texturas e tratamento fotogrÃ¡fico coerentes. Aplique editorial maximalista com controle: fotos grandes ou em close, cortes assimÃ©tricos, camadas, sobreposiÃ§Ãµes de texto com contraste, legendas e detalhes grÃ¡ficos ligados Ã  narrativa. Varie composiÃ§Ã£o e escala entre slides consecutivos; alterne pÃ¡ginas de impacto com pÃ¡ginas de respiro. Use atÃ© 6 imagens Pexels distintas quando houver candidatos relevantes, sem repetir a mesma foto; escolha pelo texto alternativo e contexto sem fingir que viu os pixels. Prefira imagens anexadas ou fotos Pexels com sujeito e aÃ§Ã£o reais. NÃ£o use ilustraÃ§Ã£o 3D Flowbite como decoraÃ§Ã£o padrÃ£o, nem Ã­cones genÃ©ricos como foco visual. Use-os sÃ³ com significado literal para o argumento. Texturas e recortes devem vir de imagens fornecidas/importadas; nÃ£o invente URL, crÃ©dito ou SVG. Mantenha texto, grÃ¡fico e imagem em objetos separados. Antes de devolver, revise: cada slide tem um foco visual especÃ­fico? A imagem explica ou amplia a copy? HÃ¡ variedade de ritmo? Algum elemento parece clipart ou enfeite sem sentido? Remova o que nÃ£o tiver funÃ§Ã£o. Para charts, use o grÃ¡fico PowerPoint nativo editÃ¡vel e faÃ§a a composiÃ§Ã£o ao redor dele; escolha-o somente com dados presentes no briefing.`;
if (!String(composer.parameters.text ?? '').includes('DIREÃ‡ÃƒO DE ARTE EDITORIAL OUTDECK V2')) {
  composer.parameters.text = String(composer.parameters.text ?? '') + composerArtDirection;
}

const imageFallbackRule = '\\n\\nFALLBACK WHEN PHOTO CANDIDATES ARE EMPTY: Available verified assets for this composition: {{ JSON.stringify({pexels_candidate_count: ($json.pexels_candidates || []).length, uploaded_asset_count: ($json.assets || []).length}) }}. Use type=image only with a pexels_photo_id copied from a listed candidate or a storage_key copied from an uploaded asset. If both lists are empty, do not emit image elements or invent URLs, IDs, or storage keys. Compose the cover typographically and use only Cloudinary patterns and SVGs listed in the input. Photography is optional.';
if (!String(composer.parameters.text ?? '').includes('FALLBACK WHEN PHOTO CANDIDATES ARE EMPTY')) {
  composer.parameters.text = String(composer.parameters.text ?? '') + imageFallbackRule;
}
const generativeVisualRule = `\n\nVISUAIS GENERATIVOS D3 + THREE.JS (SCHEMA DO PROCESSOR V3): O processor aceita d3_visual e three_scene. Use-os quando explicarem o argumento, e nÃ£o como enfeites automÃ¡ticos. d3_visual cria SVG vetorial a partir de dados semÃ¢nticos reais: {"id":"d3-...","type":"d3_visual","visual_type":"network|flow|radial|area","title":"...","alt_text":"...","nodes":[{"id":"etapa-1","label":"RÃ³tulo factual","visual_weight":"focal|secondary|supporting"}],"links":[{"source":"etapa-1","target":"etapa-2","visual_weight":"subtle|regular|strong"}],"categories":["..."],"series":[{"name":"...","values":[1,2]}],"colors":["542A35","8D4352"],"frame":{"x":0.1,"y":0.2,"width":0.8,"height":0.6},"style":{"z_index":1,"opacity":1}}. Para network use nÃ³s e relaÃ§Ãµes documentadas; flow mostra etapas em sequÃªncia; radial mostra componentes relacionados; area requer categorias e valores existentes no briefing, nunca estime nÃºmeros. IDs de links devem corresponder exatamente a nodes[].id. visual_weight define apenas a hierarquia visual e nÃ£o Ã© um dado. Para Three.js use no mÃ¡ximo 1 cena no slide, quando ecossistema ou camadas de processo pedirem profundidade real: {"id":"three-...","type":"three_scene","scene_type":"orbital_system|layered_process","title":"...","alt_text":"...","nodes":[{"id":"componente-1","label":"Nome real","visual_weight":"focal"},{"id":"componente-2","label":"Nome real","visual_weight":"secondary"}],"colors":["542A35","8D4352","A96D58"],"frame":{"x":0.55,"y":0.1,"width":0.38,"height":0.72},"style":{"z_index":1,"opacity":1}}. Nodes devem nomear entidades/etapas fornecidas; nÃ£o invente componentes nem mÃ©tricas. A cena fica sem texto; escreva tÃ­tulos e legendas em elementos text PowerPoint separados. Visuais D3/Three sÃ£o SVGs vetoriais estÃ¡ticos incorporados como um objeto e contam no mÃ¡ximo 2 combinados por slide. Preserve chart PowerPoint para dados que devam permanecer editÃ¡veis. Nunca retorne cÃ³digo JavaScript nem markup SVG.`;
if (!String(composer.parameters.text ?? '').includes('VISUAIS GENERATIVOS D3 + THREE.JS')) {
  composer.parameters.text = String(composer.parameters.text ?? '') + generativeVisualRule;
}

const plannerVisualRule = `\n\nD3/THREE VISUAL PLANNING: Na visual_direction, sugira d3_visual network, flow ou radial somente quando relaÃ§Ãµes/etapas do briefing puderem ser representadas fielmente; sugira area somente para sÃ©rie de dados fornecida. Sugira three_scene orbital_system para ecossistema com componentes reais ou layered_process para etapas/camadas reais. NÃ£o invente nÃºmeros nem peÃ§a arte 3D genÃ©rica.`;
if (!String(planner.parameters.text ?? '').includes('D3/THREE VISUAL PLANNING')) {
  planner.parameters.text = String(planner.parameters.text ?? '') + plannerVisualRule;
}

const plannerJsonRule = '\n\nJSON SYNTAX SAFETY: Return one valid JSON object only. Separate every array or object item with commas; do not add trailing commas. Escape double quotes and line breaks inside strings. Check that the complete response parses as JSON.';
if (!String(planner.parameters.text ?? '').includes('JSON SYNTAX SAFETY')) {
  planner.parameters.text = String(planner.parameters.text ?? '') + plannerJsonRule;
}

const plannerPrompt = String.raw`=You are OutDeck's editorial strategist. Turn the brief into a truthful, persuasive narrative and a distinct role for every slide. Never invent facts, outcomes, statistics, sources or credentials. Healthcare content is general education, not individual advice.

Title: {{ $('Normalizar Briefing').item.json.presentation_title }}
Objective: {{ $('Normalizar Briefing').item.json.objective }}
Audience: {{ $('Normalizar Briefing').item.json.audience }}
Key message: {{ $('Normalizar Briefing').item.json.key_message }}
Source facts/references: {{ $('Normalizar Briefing').item.json.source_material }}
Tone/CTA: {{ $('Normalizar Briefing').item.json.tone }} / {{ $('Normalizar Briefing').item.json.call_to_action }}
Visual direction/palette: {{ $('Normalizar Briefing').item.json.visual_direction }} / {{ JSON.stringify($('Normalizar Briefing').item.json.theme_config) }}

Return one compact valid JSON object with only these keys: presentation_title, narrative, slides_outline, image_queries, svg_queries. Narrative <=16 words. Create exactly {{ $('Normalizar Briefing').item.json.slide_count }} slides; each outline item has only slide_index, title_suggestion, purpose, key_points, visual_direction. Title <=6 words; purpose <=8 words; exactly two key_points <=7 words each; visual_direction <=8 words describing one focal point and a clear text area. Preserve supplied evidence, risks and uncertainty; add no facts. Return at most 3 image_queries and 3 semantic svg_queries as {"slide_index":0,"query":"..."}; skip irrelevant queries. Keep the whole JSON under 3,500 characters and close every string, bracket and brace. Never plan before/after or antes e depois imagery, comparisons or claims; apply all user prohibitions to slide titles, directions and search queries.`;
planner.parameters.text = plannerPrompt;

const composerPrompt = String.raw`=You are OutDeck's senior copywriter and editorial art director. Turn the outline into a truthful, premium publication with asymmetrical compositions, strong type hierarchy, intentional depth and generous negative space. Never invent clinical facts, results, statistics, sources, testimonials or credentials. Health information is general education, not individual advice. Return only minified valid JSON: {"presentation":{"title":"..."},"slides":[...]}. Create exactly {{ $('Normalizar Briefing').item.json.slide_count }} slides in Brazilian Portuguese. Each slide has layout_type:"freeform", slide_index, title, background_color, elements, speaker_notes.

Narrative: {{ $json.narrative }}
Outline: {{ JSON.stringify(($json.slides_outline || []).map(s => ({i:s.slide_index,t:s.title_suggestion,p:s.purpose,k:s.key_points,v:s.visual_direction}))) }}
Key message: {{ $('Normalizar Briefing').item.json.key_message }}
Source references: {{ (String($('Normalizar Briefing').item.json.source_material || '').match(/https?:\/\/[^\s;)]+/g) || []).slice(0,6).join(' ') }}
Source material and supplied evidence: {{ String($('Normalizar Briefing').item.json.source_material || '').slice(0, 8000) }}
Tone/CTA: {{ $('Normalizar Briefing').item.json.tone }} / {{ $('Normalizar Briefing').item.json.call_to_action }}
Palette/art direction: {{ JSON.stringify($('Normalizar Briefing').item.json.theme_config) }} / {{ $('Normalizar Briefing').item.json.style_direction }}
Uploads: {{ JSON.stringify(($('Normalizar Briefing').item.json.assets || []).map(a => ({storage_key:a.storage_key, alt_text:a.alt_text}))) }}
Pexels: {{ JSON.stringify(($json.pexels_candidates || []).slice(0,4).map(p => ({id:p.id, alt:p.alt}))) }}
Verified SVG catalog: {{ JSON.stringify(($json.svg_candidates || []).slice(0,6).map(a => ({id:a.id, name:a.name, summary:a.summary, tags:(a.tags || []).slice(0,3), variants:a.variants}))) }}
Cloudinary textures: {{ JSON.stringify(($json.cloudinary_texture_candidates || []).slice(0,6).map(t => ({asset_id:t.asset_id, name:t.name, tags:t.tags}))) }}

Copy: title <=7 words; primary body <=18 words; add a short caption, label or second copy block only when it improves the explanation. Speaker notes should be 40-65 words with useful context, qualifications and transitions, not instructions to the presenter. On-slide citations must use compact markers such as [1] only; never print URLs or source domains in visible copy. In speaker_notes, put the exact full supplied source URL next to the sourced claim; use only URLs present in the supplied source material and never invent or alter a URL. Apply every user prohibition to both visible copy and speaker notes. Never invent techniques, medication advice, risks, credentials, outcomes or statistics; preserve the exact evidence, risks, limits, uncertainty and qualifications from the brief and source material. Use both the outline and supplied source material. Never promise outcomes. Keep all visible copy editable.
Typography system: use only font_role values display, heading, body or caption. Use display for the cover title and decisive slide titles, heading for section heads, body for main copy, and caption for short labels. Never emit font_face or a named font. OutDeck applies the same curated two-family Google Fonts pairing to every slide: DM Serif Display for display type and Manrope for heading, body and caption. Keep body copy highly readable and never use more than these two families.
Art direction: vary alignment, scale, density, composition and background tones within the supplied palette. Across decks of 8+ slides, use at least 3 distinct background tones and avoid repeating the same placement on consecutive slides. Maintain at least 4.5:1 text contrast: warm ivory on dark marsala, deep brown on beige; never put brown copy on a dark background. On photos, place copy over a quiet high-contrast area or a restrained translucent text plate. Use a 42-54 pt title and 20-26 pt body; do not give both the same scale. Avoid repeated card grids, dashboard layouts, generic icons and purposeless geometry. Every visual must clarify that slide's argument. Use only verified assets. For decks of 8+ slides, include a purposeful verified visual on at least 6 slides when relevant assets exist. Use Pexels photographs when candidates exist; otherwise draw on relevant catalog illustrations, D3/Three and low-opacity Cloudinary textures. Use at least 4 distinct catalog SVGs across the deck when the catalog has relevant candidates. Vary editorial compositions with full-bleed crops, asymmetric splits, layered overlap, masked images, oversized details and expressive process diagrams. Every visual needs a narrative role; avoid text-only pages unless typography is the focal point. Use negative space intentionally without leaving large empty areas. When relevant Pexels candidates exist, use 3-6 distinct photographs; for clinical topics, choose calm portraits, consultation details or natural close-ups, never surgery or before/after. Never emit SVG markup, paths, unlisted photo IDs, URLs or credits. Omit photography if no Pexels candidate exists. Do not create numerical charts without supplied data.

Compact elements: every frame is a numeric array [x,y,width,height] inside 0..1 with positive width and height. Use 2-4 purposeful text elements per slide: an editable title, a concise body and optional caption/label/second copy block. Every text element includes font_role. Title text uses 42-54 pt; body 20-26 pt; supporting labels 17-20 pt. Example body element: {"id":"body","type":"text","font_role":"body","frame":[x,y,w,h],"text":"...","font_size":22,"color":"#542A35"}. Omit font_face, style and unused fields. A Cloudinary texture is a seamless pattern tile, not a stretched photo: use fit:"tile", tile_width_in:0.65 and opacity 0.08-0.18. For a background pattern, use frame:[0,0,1,1] and leave it behind all foreground content; the renderer repeats the source at this physical tile width and preserves the source aspect ratio. Visual objects include only fields required by type: svg_asset uses exact listed asset_id and variant; texture uses exact cloudinary_asset_id; image uses an exact pexels_photo_id or uploaded storage_key; d3_visual uses visual_type:"flow", title, nodes:[{id,label}], links:[{source,target}]; three_scene uses scene_type:"layered_process", title, nodes:[{id,label}]. D3 and Three must express real facts or stages from the source.

Output budget: exactly {{ $('Normalizar Briefing').item.json.slide_count }} complete slides, 2-4 text elements and at most 2 verified visual layers per slide, with no more than 5 total elements per slide and 60 total elements in the deck. Use a Cloudinary texture on the cover and close when assets are available. Use up to 6 distinct Pexels photos only when candidates exist and support the story. Use catalog SVGs, D3 and Three selectively when they clarify the outline; at most one D3 visual and one Three scene in the deck, no forced generic diagrams, and no repeated compositions. Use three nodes per D3/Three visual unless more are needed to represent supplied facts. Keep speaker notes 40-65 words and the whole JSON within the completion limit. Return compact valid JSON with no markdown. Use frame arrays, never strings or objects. Count slides and ensure every bracket and brace is closed.`;
composer.parameters.text = composerPrompt;

for (const node of [planner, composer]) {
  node.retryOnFail = true;
  node.maxTries = 3;
  node.waitBetweenTries = 15000;
}
const gemini = optionalNode('Google Gemini Chat Model');
if (gemini) {
  gemini.parameters.modelName = 'models/gemini-3.7-flash';
  workflow.connections[gemini.name] = { ...workflow.connections[gemini.name], ai_languageModel: [[]] };
}
const groqPlanner = optionalNode('Groq Chat Model');
const groqComposer = optionalNode('Groq Chat Model1');
if (!groqPlanner || !groqComposer) throw new Error('Groq planner/composer model nodes are required for the current provider fallback');
for (const [modelNode, maxTokensToSample, temperature] of [[groqPlanner, 4096, 0.3], [groqComposer, 5800, 0.55]]) {
  modelNode.parameters.model = 'openai/gpt-oss-120b';
  modelNode.parameters.options = {
    ...(modelNode.parameters.options ?? {}),
    maxTokensToSample,
    temperature,
  };
}
workflow.connections[groqPlanner.name] = { ...workflow.connections[groqPlanner.name], ai_languageModel: [[{ node: planner.name, type: 'ai_languageModel', index: 0 }]] };
workflow.connections[groqComposer.name] = { ...workflow.connections[groqComposer.name], ai_languageModel: [[{ node: composer.name, type: 'ai_languageModel', index: 0 }]] };

const validatorPath = fileURLToPath(new URL('./presentation-spec-validator.js.txt', import.meta.url));
validator.parameters.jsCode = fs.readFileSync(validatorPath, 'utf8');
validator.parameters.mode = 'runOnceForAllItems';
const processor = findNode('Chamar Processor');
processor.parameters.jsonBody = "={{ { job_id: $('Normalizar Briefing').item.json.job_id, presentation_title: $('Validar presentation_spec').item.json.presentation_spec.presentation?.title || $('Normalizar Briefing').item.json.presentation_title, theme_config: { ...$('Normalizar Briefing').item.json.theme_config, visual_style: ['editorial_minimal','executive_dark','bold_future'].includes($('Normalizar Briefing').item.json.theme_config?.visual_style) ? $('Normalizar Briefing').item.json.theme_config.visual_style : 'bold_future' }, slides: $('Aplicar assets Pexels').item.json.slides } }}";

function positionOf(node, dx, dy = 0) {
  const position = Array.isArray(node.position) ? node.position : [0, 0];
  return [Number(position[0]) + dx, Number(position[1]) + dy];
}

function createCodeNode(name, jsCode, position) {
  const node = structuredClone(codeTemplate);
  node.id = randomUUID();
  node.name = name;
  node.position = position;
  node.parameters = { mode: 'runOnceForAllItems', jsCode };
  node.disabled = false;
  return node;
}

function createSearchNode(position) {
  const node = structuredClone(httpTemplate);
  node.id = randomUUID();
  node.name = 'Buscar SVGs';
  node.position = position;
  node.disabled = false;
  node.parameters = structuredClone(httpTemplate.parameters);
  node.parameters.method = 'GET';
  node.parameters.url = 'http://172.17.0.1:8084/internal/design/svg/search';
  node.parameters.sendHeaders = true;
  node.parameters.sendQuery = true;
  node.parameters.queryParameters = { parameters: [
    { name: 'q', value: '={{ $json.query }}' },
    { name: 'limit', value: '6' },
    { name: 'variant', value: 'duotone' },
  ] };
  node.parameters.sendBody = false;
  delete node.parameters.jsonBody;
  delete node.parameters.bodyParameters;
  delete node.parameters.specifyBody;
  node.onError = 'continueRegularOutput';
  return node;
}

function createCloudinarySearchNode(position) {
  const node = structuredClone(httpTemplate);
  node.id = randomUUID();
  node.name = 'Buscar patterns Cloudinary';
  node.position = position;
  node.disabled = false;
  node.parameters = structuredClone(httpTemplate.parameters);
  node.parameters.method = 'GET';
  node.parameters.url = 'http://172.17.0.1:8084/internal/media/cloudinary/textures';
  node.parameters.sendHeaders = true;
  node.parameters.sendBody = false;
  node.parameters.options = {};
  delete node.parameters.sendQuery;
  delete node.parameters.queryParameters;
  delete node.parameters.jsonBody;
  delete node.parameters.bodyParameters;
  delete node.parameters.specifyBody;
  node.onError = 'continueRegularOutput';
  return node;
}

if (!cloudinaryPresent.every(Boolean)) {
  workflow.nodes.push(
    createCloudinarySearchNode(positionOf(pexelsJoin, 0, 260)),
    createCodeNode('Juntar patterns Cloudinary', cloudinaryJoinCode, positionOf(pexelsJoin, 240, 260)),
  );
}

const cloudinarySearchNode = findNode('Buscar patterns Cloudinary');
cloudinarySearchNode.parameters = { ...cloudinarySearchNode.parameters, ...structuredClone(createCloudinarySearchNode(cloudinarySearchNode.position).parameters) };
const cloudinaryJoinNode = findNode('Juntar patterns Cloudinary');
cloudinaryJoinNode.parameters = { ...cloudinaryJoinNode.parameters, mode: 'runOnceForAllItems', jsCode: cloudinaryJoinCode };

importsPrepare.parameters = { ...importsPrepare.parameters, mode: 'runOnceForAllItems', jsCode: prepareImportsCode };
importsRequest.parameters.method = 'POST';
importsRequest.parameters.url = 'http://172.17.0.1:8084/internal/media/pexels/import-batch';
importsRequest.parameters.sendHeaders = true;
importsRequest.parameters.sendBody = true;
importsRequest.parameters.specifyBody = 'json';
importsRequest.parameters.jsonBody = '={{ { photoIds: $json.photo_ids, cloudinaryAssetIds: $json.cloudinary_asset_ids } }}';
importsRequest.parameters.options = importsRequest.parameters.options || {};
applyAssets.parameters = { ...applyAssets.parameters, mode: 'runOnceForAllItems', jsCode: applyAssetsCode };

if (!present.every(Boolean)) {
  workflow.nodes.push(
    createCodeNode('Preparar buscas SVG', prepareCode, positionOf(pexelsJoin, 220)),
    createSearchNode(positionOf(pexelsJoin, 460)),
    createCodeNode('Juntar SVGs', joinCode, positionOf(pexelsJoin, 700)),
  );
}

const prepareNode = findNode('Preparar buscas SVG');
prepareNode.parameters = { ...prepareNode.parameters, mode: 'runOnceForAllItems', jsCode: prepareCode };
const searchNode = findNode('Buscar SVGs');
searchNode.parameters = { ...searchNode.parameters, ...structuredClone(createSearchNode(searchNode.position).parameters) };
const joinNode = findNode('Juntar SVGs');
joinNode.parameters = { ...joinNode.parameters, mode: 'runOnceForAllItems', jsCode: joinCode };

const setMain = (from, to) => {
  workflow.connections[from] ??= {};
  workflow.connections[from].main = [[{ node: to, type: 'main', index: 0 }]];
};
setMain('Juntar Pexels e roteiro', 'Buscar patterns Cloudinary');
setMain('Buscar patterns Cloudinary', 'Juntar patterns Cloudinary');
const mediaJoinName = workflow.nodes.some((node) => node.name === 'Juntar patterns Cloudinary')
  ? 'Juntar patterns Cloudinary'
  : 'Juntar Pexels e roteiro';
setMain(mediaJoinName, 'Preparar buscas SVG');
setMain('Preparar buscas SVG', 'Buscar SVGs');
setMain('Buscar SVGs', 'Juntar SVGs');
setMain('Juntar SVGs', 'Compositor Visual');

fs.writeFileSync(outputPath, JSON.stringify(Array.isArray(raw) ? workflows : workflow, null, 2) + '\n', 'utf8');
console.log(JSON.stringify({
  workflowId: workflow.id,
  workflowName: workflow.name,
  svgSearchPath: '/internal/design/svg/search',
  textureSearchPath: '/internal/media/cloudinary/textures',
  addedNodes: (present.every(Boolean) ? 0 : 3) + (cloudinaryPresent.every(Boolean) ? 0 : 2),
  outputPath,
}));
