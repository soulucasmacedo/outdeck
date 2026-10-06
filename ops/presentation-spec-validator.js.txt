const incoming = $input.first().json ?? {};
const recoverTruncatedSlides = (source) => {
  const brief = $('Normalizar Briefing').item.json ?? {};
  const expected = Math.max(3, Math.min(20, Number(brief.slide_count) || 8));
  const marker = /"slides"\s*:\s*\[/.exec(source);
  if (!marker) return null;
  const start = marker.index + marker[0].length;
  const complete = [];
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
        try { complete.push(JSON.parse(source.slice(objectStart, index + 1))); } catch {}
        objectStart = -1;
      }
      continue;
    }
    if (char === ']' && depth === 0) break;
  }
  const byIndex = new Map();
  for (let offset = 0; offset < complete.length; offset += 1) {
    const slide = complete[offset];
    const index = Number.isInteger(Number(slide?.slide_index)) ? Number(slide.slide_index) : offset;
    if (index >= 0 && index < expected && !byIndex.has(index)) byIndex.set(index, { ...slide, slide_index: index });
  }
  if (byIndex.size < Math.max(3, Math.ceil(expected * 0.75))) return null;
  let outline = [];
  try { outline = $items('Juntar SVGs')[0]?.json?.slides_outline ?? []; } catch {}
  const clipWords = (value, limit) => String(value ?? '').trim().split(/\s+/).filter(Boolean).slice(0, limit).join(' ');
  const action = clipWords(brief.call_to_action ?? brief.callToAction, 18);
  const centralMessage = clipWords(brief.key_message ?? brief.keyMessage ?? brief.objective, 18);
  const bodyCopy = action || centralMessage || clipWords(brief.objective, 18) || 'Use os critérios apresentados para orientar o próximo passo.';
  const background = String(brief.theme_config?.background_color ?? 'EFE3D4');
  const titleMatch = source.match(/"presentation"\s*:\s*\{[\s\S]{0,500}?"title"\s*:\s*("(?:\\.|[^"\\])*")/);
  let presentationTitle = String(brief.presentation_title ?? brief.title ?? 'Apresentação');
  if (titleMatch) { try { presentationTitle = JSON.parse(titleMatch[1]); } catch {} }
  const safeTitle = (value) => {
    const title = clipWords(value, 7);
    return /(?:antes\s*(?:e|\/|&|[-–])\s*depois|before\s*(?:and|\/|&|[-–])\s*after)/i.test(title) ? 'Próxima etapa' : title || 'Próxima etapa';
  };
  const safeNotes = `Este slide fecha a narrativa com a ação do briefing: ${action || 'seguir o próximo passo definido'}. A mensagem central é ${centralMessage || 'usar as informações fornecidas'}. Use os critérios já apresentados para orientar a próxima conversa. Não acrescente dados, promessas ou resultados sem fonte. Confirme responsáveis e condições antes de agir.`;
  const slides = [];
  for (let index = 0; index < expected; index += 1) {
    const existing = byIndex.get(index);
    if (existing) { slides.push(existing); continue; }
    const planned = outline.find((slide) => Number(slide?.slide_index) === index) ?? {};
    const title = safeTitle(index === expected - 1 ? action || planned.title_suggestion : planned.title_suggestion || 'Próxima etapa');
    slides.push({
      slide_index: index,
      layout_type: 'freeform',
      title,
      background_color: background,
      elements: [
        { id: 'recovered-title-' + index, type: 'text', frame: [0.08, 0.12, 0.84, 0.2], text: title, font_size: 36, color: '542A35', bold: true, align: 'left', valign: 'middle' },
        { id: 'recovered-action-' + index, type: 'text', frame: [0.08, 0.4, 0.82, 0.28], text: bodyCopy, font_size: 22, color: '382824', align: 'left', valign: 'middle' },
      ],
      speaker_notes: safeNotes,
    });
  }
  return { presentation: { title: presentationTitle }, slides, __outdeck_recovered_truncated_slides: expected - byIndex.size };
};
const parseJson = (value) => {
  if (typeof value !== 'string') return value;
  let clean = value.trim();
  const fence = String.fromCharCode(96).repeat(3);
  if (clean.startsWith(fence)) clean = clean.slice(3).replace(/^json\s*/i, '');
  if (clean.endsWith(fence)) clean = clean.slice(0, -3).trim();
  try { return JSON.parse(clean); }
  catch {
    const first = clean.indexOf('{');
    const last = clean.lastIndexOf('}');
    if (first < 0 || last < first) throw new Error('A IA não retornou um objeto JSON válido');
    const candidate = clean.slice(first, last + 1);
    try { return JSON.parse(candidate); }
    catch {
      const repairedModelObjects = candidate
        .replace(/\}\}\s*,\s*(?=\{\s*"layout_type")/g, '},')
        .replace(/,"{(?=layout_type")/g, ',{"')
        .replace(/\\*"(nodes|links)\\*"\s*:\s*\[([^\]]*)\]/g, (match, field, contents) => {
          if (!/\{\\"/.test(contents)) return match;
          return '"' + field + '":[' + contents.replace(/\\+"/g, '"') + ']';
        });
      if (repairedModelObjects !== candidate) {
        try { return JSON.parse(repairedModelObjects); } catch {}
      }
      const repaired = candidate
        .replace(/([}\]])(\s*)(?=[{\[])/g, '$1,$2')
        .replace(/([}\]])(\s*)(?="[^"\\]*(?:\\.[^"\\]*)*"\s*:)/g, '$1,$2')
        .replace(/("(?:\\.|[^"\\])*"|true|false|null|-?\d+(?:\.\d+)?)(\s+)(?=(?:"|true\b|false\b|null\b|-?\d))/g, '$1,$2')
        .replace(/,\s*([}\]])/g, '$1');
      try { return JSON.parse(repaired); }
      catch (repairError) {
        const recovered = recoverTruncatedSlides(clean);
        if (recovered) return recovered;
        throw repairError;
      }
    }
  }
};

let spec = parseJson(incoming.output ?? incoming.text ?? incoming);
for (let depth = 0; depth < 3 && spec?.presentation_spec; depth += 1) spec = parseJson(spec.presentation_spec);
if (typeof spec === 'string') spec = parseJson(spec);
if (!spec || typeof spec !== 'object' || Array.isArray(spec)) throw new Error('A IA retornou um formato inválido para presentation_spec');

const presentation = spec.presentation && typeof spec.presentation === 'object' ? spec.presentation : {};
const slides = Array.isArray(spec.slides) ? spec.slides : Array.isArray(presentation.slides) ? presentation.slides : [];
if (!slides.length) {
  if (Array.isArray(spec.slides_outline)) throw new Error('Recebi slides_outline do planejador; conecte a saída final do compositor.');
  throw new Error('presentation_spec sem slides (aceitos slides ou presentation.slides)');
}

const brief = $('Normalizar Briefing').item.json;
const expected = Number(brief.slide_count);
if (slides.length !== expected) throw new Error('Quantidade de slides divergente: esperado ' + expected + ', recebido ' + slides.length);
const candidates = $items('Juntar Pexels e roteiro')[0]?.json?.pexels_candidates ?? [];
const pexelsIds = new Set(candidates.map((photo) => Number(photo.id)));
let textureCandidates = [];
try { textureCandidates = $items('Juntar patterns Cloudinary')[0]?.json?.cloudinary_texture_candidates ?? []; } catch {}
const textureIds = new Set(textureCandidates.map((texture) => String(texture.asset_id)));
const textureAliasId = (value) => String(value ?? '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const textureByAlias = new Map();
for (const texture of textureCandidates) {
  const assetId = String(texture?.asset_id ?? '').trim();
  if (!assetId) continue;
  for (const alias of [assetId, texture?.name, texture?.public_id, texture?.filename]) {
    const key = textureAliasId(alias);
    if (key && !textureByAlias.has(key)) textureByAlias.set(key, assetId);
  }
}
const svgCandidates = $items('Juntar SVGs')[0]?.json?.svg_candidates ?? [];
const svgIds = new Set(svgCandidates.map((asset) => String(asset.id)));
const svgCandidateById = new Map(svgCandidates.map((asset) => [String(asset.id), asset]));
const selectedFlowbiteIds = new Set();
const selectedPexelsIds = new Set();
const selectedTextureIds = new Set();
const uploadedKeys = new Set((brief.assets ?? []).map((asset) => asset.storage_key));
const types = new Set(['text','shape','svg_asset','chart','image','texture','d3_visual','three_scene']);
const finite = (value) => typeof value === 'number' && Number.isFinite(value);
const parseHexColor = (value) => {
  let hex = String(value ?? '').trim().replace(/^#|^0x/i, '');
  if (/^[0-9a-f]{3}$/i.test(hex)) hex = [...hex].map((part) => part + part).join('');
  if (!/^[0-9a-f]{6}$/i.test(hex)) return null;
  return [0, 2, 4].map((offset) => parseInt(hex.slice(offset, offset + 2), 16));
};
const relativeLuminance = (rgb) => rgb.reduce((total, channel, index) => {
  const srgb = channel / 255;
  const linear = srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
  return total + linear * [0.2126, 0.7152, 0.0722][index];
}, 0);
const contrastRatio = (first, second) => {
  const firstLum = relativeLuminance(first), secondLum = relativeLuminance(second);
  return (Math.max(firstLum, secondLum) + 0.05) / (Math.min(firstLum, secondLum) + 0.05);
};
const mixRgb = (foreground, background, opacity) => foreground.map((channel, index) => Math.round(channel * opacity + background[index] * (1 - opacity)));
const fieldsByType = {
  text: ['font_role','font_face','font_size','color','bold','italic','align','valign','margin','fill_color','fill_transparency','corner_radius','border_color','border_width'],
  shape: ['shape','fill_color','fill_transparency','stroke_color','stroke_width','corner_radius'],
  svg_asset: ['asset_id','variant','color','secondary_color','alt_text'],
  image: ['storage_key','fit','corner_radius','alt_text','asset_source','photographer','photographer_url','source_url'],
  texture: ['cloudinary_asset_id','storage_key','fit','tile_width_in','alt_text'],
  chart: ['chart_type','title','categories','series','colors','show_legend','show_values','hole_size'],
  d3_visual: ['visual_type','title','alt_text','nodes','links','categories','series','colors'],
  three_scene: ['scene_type','title','alt_text','nodes','colors'],
};
const evidenceText = String(brief.prompt ?? '') + '\n' + String(brief.source_material ?? '') + '\n' + String(brief.objective ?? '') + '\n' + String(brief.key_message ?? '');
const promptText = String(brief.prompt ?? '');
const beforeAfterPhrase = /(?:antes\s*(?:e|\/|&|[-–])\s*depois|before\s*(?:and|\/|&|[-–])\s*after)/i;
const normalizedPromptText = promptText.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const beforeAfterForbidden = beforeAfterPhrase.test(promptText)
  && (/\b(?:nunca|nao|evite|proib(?:ido|ida|ir|icao)|sem)\b/.test(normalizedPromptText)
    || /\b(?:never|do not|don't|avoid|prohibit(?:ed)?)\b/i.test(promptText));
const safePhotoMessage = String(brief.language ?? 'pt-BR').toLowerCase().startsWith('pt')
  ? 'Fotografias não preveem o resultado individual; expectativas e limites devem ser discutidos em consulta.'
  : 'Photographs do not predict individual outcomes; discuss expectations and limits during consultation.';
const normalizeCitationUrl = (value) => String(value ?? '').trim().replace(/[)\].,;:!?]+$/g, '');
const sourceUrls = [...new Set([...String(brief.source_material ?? '').matchAll(/https?:\/\/[^\s\])}>"']+/gi)]
  .map((match) => normalizeCitationUrl(match[0])).filter(Boolean))];
const sourceUrlNumbers = new Map(sourceUrls.map((url, index) => [url, index + 1]));
const supportedPercentages = new Set([...(evidenceText.matchAll(/\b\d+(?:[.,]\d+)?\s*%/g))].map((match) => match[0].replace(/\s/g, '')));
let removedUnsupportedPercentSentences = 0;
let clippedFrames = 0;
let normalizedDegenerateLineFrames = 0;
let removedDegenerateLines = 0;
let removedExcessSvgAssets = 0;
let removedExcessTextures = 0;
let insertedSlideTitles = 0;
let insertedCoverClosingTextures = 0;
let removedUnverifiedImages = 0;
let removedUnverifiedTextures = 0;
let movedVisibleUrlsToNotes = 0;
let removedUnsupportedVisibleUrls = 0;
let removedUnsupportedNoteUrls = 0;
let adjustedLowContrastTextColors = 0;
let rewrittenDisallowedBeforeAfterClaims = 0;
const rewriteDisallowedBeforeAfterClaims = (value) => {
  const original = String(value ?? '');
  if (!beforeAfterForbidden) return original;
  return original.split(/(?<=[.!?])\s+/u).map((sentence) => {
    if (!beforeAfterPhrase.test(sentence)) return sentence;
    rewrittenDisallowedBeforeAfterClaims += 1;
    return safePhotoMessage;
  }).join(' ').trim();
};
const moveVisibleUrlsToNotes = (value, usedUrls) => {
  const replaceUrl = (raw) => {
    const url = normalizeCitationUrl(raw);
    const number = sourceUrlNumbers.get(url);
    if (!number) { removedUnsupportedVisibleUrls += 1; return ''; }
    usedUrls.add(url);
    movedVisibleUrlsToNotes += 1;
    return '[' + number + ']' + raw.slice(url.length);
  };
  let text = String(value ?? '').replace(/\[(https?:\/\/[^\]\s]+)\]/gi, (_, url) => replaceUrl(url));
  text = text.replace(/https?:\/\/[^\s\])}>"']+/gi, replaceUrl);
  return text.replace(/\[\[(\d+)\]\]/g, '[$1]').replace(/[ \t]{2,}/g, ' ').replace(/\s+([.,;:!?])/g, '$1').trim();
};
const normalizedSlides = [];

for (let index = 0; index < slides.length; index += 1) {
  const slide = slides[index];
  const removedBeforeSlide = removedUnsupportedPercentSentences;
  slide.slide_index = index;
  slide.layout_type = slide.layout_type || 'freeform';
  if (slide.layout_type !== 'freeform') throw new Error('Use layout_type freeform no slide ' + index);
  if (!String(slide.title ?? '').trim()) throw new Error('Slide sem título: ' + index);
  if (!Array.isArray(slide.elements) || slide.elements.length > 120) throw new Error('Slide freeform sem elements válidos: ' + index);

  // Models sometimes ignore the SVG count in their prompt. Preserve one
  // Flowbite scene and then the first semantic icon; prune surplus SVGs so
  // a recoverable visual excess does not fail the entire generation.
  const svgEntries = slide.elements
    .map((element) => ({ element, assetId: String(element?.asset_id ?? '') }))
    .filter(({ element }) => element?.type === 'svg_asset' || element?.type === 'svg');
  const flowbiteEntry = svgEntries.find(({ assetId }) => assetId.startsWith('flowbite:'));
  const retainedSvgEntries = new Set();
  if (flowbiteEntry) retainedSvgEntries.add(flowbiteEntry.element);
  for (const entry of svgEntries) {
    if (retainedSvgEntries.size >= 2) break;
    if (entry.assetId.startsWith('flowbite:')) continue;
    retainedSvgEntries.add(entry.element);
  }
  const removedSvgOnSlide = svgEntries.length - retainedSvgEntries.size;
  removedExcessSvgAssets += removedSvgOnSlide;
  if (removedSvgOnSlide > 0) {
    slide.elements = slide.elements.filter((element) => element?.type !== 'svg_asset' || retainedSvgEntries.has(element));
  }

  const elements = [];
  let shapeCount = 0;
  let svgAssetCount = 0;
  let flowbiteSceneCount = 0;
  let textureCount = 0;
  let generativeVisualCount = 0;
  let threeSceneCount = 0;
  for (const element of slide.elements) {
    const suppliedId = String(element.id ?? '').trim();
    element.id = (suppliedId || 'element-' + index + '-' + elements.length).slice(0, 80);
    if (element.type === 'svg') element.type = 'svg_asset';
    if (!types.has(element?.type)) throw new Error('Tipo de elemento não suportado no slide ' + index + ': ' + element?.type);
    if (element.type === 'texture' && element.cloudinary_asset_id === undefined && element.asset_id !== undefined) {
      element.cloudinary_asset_id = String(element.asset_id);
      delete element.asset_id;
    }
    const style = element.style && typeof element.style === 'object' && !Array.isArray(element.style) ? element.style : {};
    for (const key of fieldsByType[element.type]) {
      if (element[key] === undefined && style[key] !== undefined) element[key] = style[key];
      delete style[key];
    }

    const zIndex = Number(style.z_index ?? 0);
    const rotation = Number(style.rotation ?? 0);
    const opacity = Number(style.opacity ?? (element.type === 'texture' ? 0.2 : 1));
    const cleanStyle = {
      z_index: finite(zIndex) ? Math.max(-1000, Math.min(1000, Math.trunc(zIndex))) : 0,
      rotation: finite(rotation) ? Math.max(-360, Math.min(360, rotation)) : 0,
      opacity: finite(opacity) ? Math.max(0, Math.min(1, opacity)) : 1,
    };
    if (style.shadow && typeof style.shadow === 'object') cleanStyle.shadow = style.shadow;
    element.style = cleanStyle;

    if (element.type === 'text' && Array.isArray(element.margin)) element.margin = Number(element.margin[0] ?? 0);
    if (element.corner_radius !== undefined) {
      let radius = Number(element.corner_radius);
      if (finite(radius) && radius > 1) radius /= 100;
      const cap = element.type === 'image' ? 0.25 : 1;
      element.corner_radius = finite(radius) ? Math.max(0, Math.min(cap, radius)) : 0;
    }
    if (element.type === 'shape' && !element.fill_color && element.stroke_color) element.fill_transparency = 100;

    let frame = element.frame ?? {};
    if (Array.isArray(frame) && frame.length === 4) {
      frame = { x: frame[0], y: frame[1], width: frame[2], height: frame[3] };
    } else if (typeof frame === 'string') {
      const coordinates = frame.match(/-?\d+(?:\.\d+)?(?:e[+-]?\d+)?/gi) ?? [];
      if (coordinates.length === 4) {
        frame = { x: coordinates[0], y: coordinates[1], width: coordinates[2], height: coordinates[3] };
      }
    }
    let x = Number(frame.x), y = Number(frame.y), width = Number(frame.width), height = Number(frame.height);
    if (![x,y,width,height].every(finite)) throw new Error('Invalid frame coordinates on slide ' + index + ', element ' + element.id);
    if (element.type === 'shape' && element.shape === 'line' && (width <= 0 || height <= 0)) {
      if (width <= 0 && height <= 0) {
        removedDegenerateLines += 1;
        continue;
      }
      if (width <= 0) width = 0.001;
      if (height <= 0) height = 0.001;
      normalizedDegenerateLineFrames += 1;
    }
    if (width <= 0 || height <= 0) throw new Error('Frame dimensions must be positive on slide ' + index + ', element ' + element.id);
    const left = Math.max(0, x), top = Math.max(0, y);
    const right = Math.min(1, x + width), bottom = Math.min(1, y + height);
    if (right <= left || bottom <= top) {
      clippedFrames += 1;
      continue;
    }
    if (left !== x || top !== y || right < x + width - 1e-9 || bottom < y + height - 1e-9) clippedFrames += 1;
    element.frame = { x: left, y: top, width: right - left, height: bottom - top };

    if (element.type === 'text') {
      let text = String(element.text ?? '').trim();
      if (!text) continue;
      const lines = text.split('\n').map((line) => line.split(/(?<=[.!?])\s+/u).filter((sentence) => {
        const percentages = [...sentence.matchAll(/\b\d+(?:[.,]\d+)?\s*%/g)].map((match) => match[0].replace(/\s/g, ''));
        if (percentages.some((percentage) => !supportedPercentages.has(percentage))) {
          removedUnsupportedPercentSentences += 1;
          return false;
        }
        return true;
      }).join(' '));
      text = lines.join('\n').replace(/[ \t]{2,}/g, ' ').trim();
      text = rewriteDisallowedBeforeAfterClaims(text);
      if (!text) continue;
      element.text = text;
      const fontRole = String(element.font_role ?? '').toLowerCase();
      element.font_role = ['display','heading','body','caption'].includes(fontRole)
        ? fontRole
        : Number(element.font_size ?? 18) >= 34 ? 'display'
          : Number(element.font_size ?? 18) >= 26 ? 'heading'
            : Number(element.font_size ?? 18) <= 15 ? 'caption' : 'body';
      delete element.font_face;
    }

    if (element.type === 'image') {
      if (element.pexels_photo_id !== undefined) {
        const photoId = Number(element.pexels_photo_id);
        if (!pexelsIds.has(photoId)) { removedUnverifiedImages += 1; continue; }
        element.pexels_photo_id = photoId;
        selectedPexelsIds.add(photoId);
      } else if (!uploadedKeys.has(element.storage_key)) {
        // Sem foto verificada, preserve o restante do slide e ignore o placeholder.
        removedUnverifiedImages += 1;
        continue;
      }
    }

    if (element.type === 'texture') {
      let textureId = String(element.cloudinary_asset_id ?? '');
      if (!textureIds.has(textureId)) {
        textureId = textureByAlias.get(textureAliasId(textureId)) ?? '';
        if (textureId) element.cloudinary_asset_id = textureId;
      }
      if (!textureIds.has(textureId)) { removedUnverifiedTextures += 1; continue; }
      element.fit = 'tile';
      const tileWidthIn = Number(element.tile_width_in ?? 0.65);
      element.tile_width_in = finite(tileWidthIn) ? Math.max(0.1, Math.min(4, tileWidthIn)) : 0.65;
      element.style.z_index = Math.min(Number(element.style.z_index ?? 0), -1000);
      if (textureCount >= 2 || (!selectedTextureIds.has(textureId) && selectedTextureIds.size >= 8)) {
        removedExcessTextures += 1;
        continue;
      }
      selectedTextureIds.add(textureId);
      textureCount += 1;
      const opacity = Number(style.opacity ?? 0.2);
      if (!finite(opacity) || opacity < 0 || opacity > 0.3) throw new Error('Texturas devem ter opacity entre 0 e 0.3 no slide ' + index);
    }

    if (element.type === 'shape') {
      shapeCount += 1;
      if (shapeCount > 3) throw new Error('Use no máximo 3 formas de apoio por slide; prefira SVGs do catálogo.');
      if (!new Set(['rect','round_rect','ellipse','line']).has(element.shape)) throw new Error('Forma geométrica não permitida no slide ' + index);
    }

    if (element.type === 'svg_asset') {
      svgAssetCount += 1;
      if (svgAssetCount > 2) throw new Error('Use no máximo 2 SVGs catalogados por slide.');
      const assetId = String(element.asset_id ?? '');
      const candidate = svgCandidateById.get(assetId);
      if (!svgIds.has(assetId)) throw new Error('SVG deve usar um asset_id retornado pelo catálogo no slide ' + index);
      const variant = String(element.variant ?? candidate.default_variant ?? 'duotone');
      if (!(candidate.variants ?? []).includes(variant)) throw new Error('Variante não disponível para esse SVG no slide ' + index);
      element.variant = variant;
      if (assetId.startsWith('flowbite:')) {
        flowbiteSceneCount += 1;
        selectedFlowbiteIds.add(assetId);
        if (flowbiteSceneCount > 1) throw new Error('Use no máximo uma ilustração de cena Flowbite por slide.');
      }
    }

    if (element.type === 'text' && element.font_size !== undefined) {
      const fontSize = Number(element.font_size);
      if (!finite(fontSize)) throw new Error('font_size inválido no slide ' + index);
      element.font_size = Math.max(6, Math.min(96, fontSize));
    }
    if (element.type === 'chart' && (!Array.isArray(element.categories) || !Array.isArray(element.series))) throw new Error('Gráfico sem categorias ou séries válidas no slide ' + index);

    if (element.type === 'd3_visual') {
      generativeVisualCount += 1;
      const visualType = String(element.visual_type ?? '');
      if (!new Set(['network','flow','radial','area']).has(visualType)) throw new Error('visual_type D3 não suportado no slide ' + index);
      if (visualType === 'area') {
        if (!Array.isArray(element.categories) || element.categories.length < 2 || !Array.isArray(element.series) || !element.series.length) {
          throw new Error('Visual D3 area precisa de categorias e séries no slide ' + index);
        }
        for (const series of element.series) {
          if (!Array.isArray(series.values) || series.values.length !== element.categories.length || !series.values.every(finite)) {
            throw new Error('Visual D3 area precisa de um valor numérico por categoria no slide ' + index);
          }
        }
      } else {
        if (!Array.isArray(element.nodes) || element.nodes.length < 2 || element.nodes.length > 24) {
          throw new Error('Visual D3 relacional precisa de 2 a 24 nós no slide ' + index);
        }
        const nodeIds = new Set(element.nodes.map((node) => String(node?.id ?? '')).filter(Boolean));
        if (nodeIds.size !== element.nodes.length || element.nodes.some((node) => !String(node?.label ?? '').trim())) {
          throw new Error('Cada nó D3 precisa de ID único e rótulo semântico no slide ' + index);
        }
        if (visualType === 'network' && (!Array.isArray(element.links) || !element.links.length)) {
          throw new Error('Visual D3 network precisa de ao menos uma relação no slide ' + index);
        }
        for (const link of element.links ?? []) {
          if (!nodeIds.has(String(link?.source ?? '')) || !nodeIds.has(String(link?.target ?? ''))) {
            throw new Error('As relações D3 devem apontar para IDs de nós existentes no slide ' + index);
          }
        }
      }
    }

    if (element.type === 'three_scene') {
      generativeVisualCount += 1;
      threeSceneCount += 1;
      if (!new Set(['orbital_system','layered_process']).has(String(element.scene_type ?? ''))) {
        throw new Error('scene_type Three.js não suportado no slide ' + index);
      }
      if (!Array.isArray(element.nodes) || element.nodes.length < 2 || element.nodes.length > 8) {
        throw new Error('Cena Three.js precisa de 2 a 8 componentes no slide ' + index);
      }
      const nodeIds = new Set(element.nodes.map((node) => String(node?.id ?? '')).filter(Boolean));
      if (nodeIds.size !== element.nodes.length || element.nodes.some((node) => !String(node?.label ?? '').trim())) {
        throw new Error('Cada componente Three.js precisa de ID único e rótulo semântico no slide ' + index);
      }
    }

    if (generativeVisualCount > 2) throw new Error('Use no máximo 2 visuais D3/Three combinados por slide.');
    if (threeSceneCount > 1) throw new Error('Use no máximo 1 cena Three.js por slide.');
    elements.push(element);
  }

  slide.elements = elements;
  const hasTextureLayer = slide.elements.some((element) => element.type === 'texture');
  const isCoverOrClosingSlide = index === 0 || index === slides.length - 1;
  const fallbackTexture = textureCandidates.find((texture) => textureIds.has(String(texture?.asset_id ?? '')));
  if (isCoverOrClosingSlide && !hasTextureLayer && fallbackTexture && (selectedTextureIds.has(String(fallbackTexture.asset_id)) || selectedTextureIds.size < 8)) {
    const textureId = String(fallbackTexture.asset_id);
    slide.elements.unshift({
      id: 'outdeck-texture-' + index,
      type: 'texture',
      cloudinary_asset_id: textureId,
      frame: { x: 0, y: 0, width: 1, height: 1 },
      fit: 'tile',
      tile_width_in: 0.65,
      alt_text: 'Textura repetida de fundo',
      style: { z_index: -1000, rotation: 0, opacity: 0.12 },
    });
    selectedTextureIds.add(textureId);
    insertedCoverClosingTextures += 1;
  }
  const citedInCopy = new Set();
  for (const element of slide.elements) {
    if (element.type === 'text') element.text = moveVisibleUrlsToNotes(element.text, citedInCopy);
  }
  slide.title = moveVisibleUrlsToNotes(slide.title, citedInCopy);
  const normalizedTitle = String(slide.title ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const existingTitle = slide.elements.find((element) => element.type === 'text'
    && String(element.text ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim() === normalizedTitle);
  if (normalizedTitle && !existingTitle) {
    slide.elements.push({
      id: 'outdeck-title-' + index,
      type: 'text',
      frame: { x: 0.06, y: 0.05, width: 0.66, height: 0.22 },
      style: { z_index: 100, rotation: 0, opacity: 1 },
      text: String(slide.title).trim(),
      font_role: 'display',
      font_size: 46,
      color: String(brief.theme_config?.primary_color ?? '542A35'),
      bold: false,
      align: 'left',
      valign: 'middle',
      margin: 0,
    });
    insertedSlideTitles += 1;
  } else if (existingTitle && (Number(existingTitle.font_size ?? 0) < 34 || existingTitle.font_role !== 'display')) {
    existingTitle.frame = { x: 0.06, y: 0.05, width: 0.66, height: 0.22 };
    existingTitle.style = { ...existingTitle.style, z_index: 100 };
    existingTitle.font_role = 'display';
    existingTitle.font_size = 46;
    insertedSlideTitles += 1;
  }
  let notes = String(slide.speaker_notes ?? '');
  const citedInNotes = new Set();
  notes = notes.replace(/https?:\/\/[^\s\])}>"']+/gi, (raw) => {
    const url = normalizeCitationUrl(raw);
    if (!sourceUrlNumbers.has(url)) { removedUnsupportedNoteUrls += 1; return ''; }
    citedInNotes.add(url);
    return url + raw.slice(url.length);
  }).replace(/[ \t]{2,}/g, ' ').trim();
  const missingNotesCitations = [...citedInCopy].filter((url) => !citedInNotes.has(url));
  if (missingNotesCitations.length) {
    const references = missingNotesCitations.map((url) => '[' + sourceUrlNumbers.get(url) + '] ' + url).join('; ');
    notes = [notes, 'Referências: ' + references].filter(Boolean).join('\n\n');
  }
  slide.speaker_notes = rewriteDisallowedBeforeAfterClaims(notes);
  if (removedUnsupportedPercentSentences > removedBeforeSlide) {
    const notice = 'Uma frase com percentual não informado no material de referência foi removida para evitar apresentar dado inventado.';
    slide.speaker_notes = [slide.speaker_notes, notice].filter(Boolean).join('\n\n');
  }
  if (!slide.elements.length) {
    slide.elements.push({
      id: 'fallback-title-' + index,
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
  const slideBackground = parseHexColor(slide.background_color ?? brief.theme_config?.background_color ?? 'FFFFFF');
  if (slideBackground) {
    const darkText = parseHexColor('382824');
    const lightText = parseHexColor('FFF8EE');
    for (const element of slide.elements) {
      if (element.type !== 'text') continue;
      let textBackground = slideBackground;
      const boxFill = parseHexColor(element.fill_color);
      const transparency = Number(element.fill_transparency ?? 0);
      if (boxFill && finite(transparency) && transparency < 100) {
        textBackground = mixRgb(boxFill, slideBackground, 1 - Math.max(0, transparency) / 100);
      }
      const currentText = parseHexColor(element.color);
      if (currentText && contrastRatio(currentText, textBackground) >= 4.5) continue;
      element.color = contrastRatio(darkText, textBackground) >= contrastRatio(lightText, textBackground) ? '382824' : 'FFF8EE';
      adjustedLowContrastTextColors += 1;
    }
  }
  normalizedSlides.push(slide);
}

if (selectedPexelsIds.size > 6) throw new Error('Use no máximo 6 fotos Pexels distintas por apresentação');
if (selectedTextureIds.size > 8) throw new Error('Use no máximo 8 textures Cloudinary distintas por apresentação');
if (selectedFlowbiteIds.size > 6) throw new Error('Use no máximo 6 cenas Flowbite distintas por apresentação');
return [{ json: { presentation_spec: spec, slides: normalizedSlides, normalization: { clipped_frames: clippedFrames, recovered_truncated_slides: Number(spec.__outdeck_recovered_truncated_slides ?? 0), inserted_slide_titles: insertedSlideTitles, inserted_cover_closing_textures: insertedCoverClosingTextures, removed_unsupported_percent_sentences: removedUnsupportedPercentSentences, removed_excess_svg_assets: removedExcessSvgAssets, removed_excess_textures: removedExcessTextures, removed_unverified_images: removedUnverifiedImages, removed_unverified_textures: removedUnverifiedTextures, moved_visible_urls_to_notes: movedVisibleUrlsToNotes, removed_unsupported_visible_urls: removedUnsupportedVisibleUrls, removed_unsupported_note_urls: removedUnsupportedNoteUrls, normalized_degenerate_line_frames: normalizedDegenerateLineFrames, removed_degenerate_lines: removedDegenerateLines, adjusted_low_contrast_text_colors: adjustedLowContrastTextColors, rewritten_disallowed_before_after_claims: rewrittenDisallowedBeforeAfterClaims } } }];
