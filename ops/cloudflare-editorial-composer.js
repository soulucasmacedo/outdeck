const base = $input.first().json ?? {};
const brief = $('Normalizar Briefing').item.json ?? {};
const plan = $items('Planejador de Narrativa')[0]?.json ?? base;
const outline = Array.isArray(base.slides_outline) ? base.slides_outline
  : Array.isArray(plan.slides_outline) ? plan.slides_outline : [];
const expected = Math.max(3, Math.min(20, Number(brief.slide_count) || 8));
if (outline.length !== expected) throw new Error('Compositor editorial recebeu ' + outline.length + ' slides; esperava ' + expected + '.');

const cleanHex = (value, fallback) => {
  const color = String(value ?? '').replace(/^#/, '').trim();
  return /^[0-9a-f]{6}$/i.test(color) ? '#' + color.toUpperCase() : fallback;
};
const theme = brief.theme_config ?? {};
const paper = cleanHex(theme.background_color, '#EFE3D4');
const marsala = cleanHex(theme.primary_color, '#542A35');
const wine = cleanHex(theme.secondary_color, '#8D4352');
const clay = cleanHex(theme.accent_color, '#A96D58');
const charcoal = '#28211F';
const warmPaper = '#F7F1E8';
const paleSand = '#E7DAC9';
const colors = [paper, charcoal, warmPaper, marsala, paleSand];
const backgroundAt = (index) => colors[index % colors.length];
const foregroundAt = (background) => [charcoal, marsala, wine].includes(background) ? warmPaper : charcoal;
const accentAt = (background) => [charcoal, marsala, wine].includes(background) ? clay : marsala;
const wordTokens = (value) => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().match(/[a-z0-9]{3,}/g) ?? [];
const short = (value, maxWords = 32, maxChars = 300) => String(value ?? '').trim().split(/\s+/).filter(Boolean).slice(0, maxWords).join(' ').slice(0, maxChars);
const idsFrom = (items, getId) => new Map(items.map((item) => [Number(getId(item)), item]));

const media = $items('Juntar Pexels e roteiro')[0]?.json ?? {};
const photos = Array.isArray(media.pexels_candidates) ? media.pexels_candidates : [];
const photoById = idsFrom(photos, (photo) => photo.id);
const queries = (() => { try { return $items('Preparar buscas Pexels') ?? []; } catch { return []; } })();
const responses = (() => { try { return $items('Buscar imagens Pexels') ?? []; } catch { return []; } })();
const photoCandidatesBySlide = new Map();
for (let index = 0; index < responses.length; index += 1) {
  const response = responses[index]?.json ?? {};
  const body = response.body ?? response;
  const resultPhotos = Array.isArray(body.photos) ? body.photos : [];
  const query = queries[index]?.json ?? {};
  const slideIndex = Number.isInteger(Number(query.slide_index)) ? Number(query.slide_index) : null;
  const bucket = slideIndex === null ? null : (photoCandidatesBySlide.get(slideIndex) ?? []);
  for (const photo of resultPhotos) {
    const candidate = photoById.get(Number(photo?.id));
    if (!candidate) continue;
    if (bucket && !bucket.some((entry) => Number(entry.id) === Number(candidate.id))) bucket.push(candidate);
  }
  if (bucket) photoCandidatesBySlide.set(slideIndex, bucket);
}
const usedPhotos = new Set();
const getPhotos = (slideIndex, count = 1) => {
  const ordered = [
    ...(photoCandidatesBySlide.get(slideIndex) ?? []),
    ...photos,
  ];
  const chosen = [];
  for (const photo of ordered) {
    const id = Number(photo?.id);
    if (!Number.isFinite(id) || usedPhotos.has(id)) continue;
    usedPhotos.add(id);
    chosen.push(photo);
    if (chosen.length >= count) break;
  }
  return chosen;
};

const uploads = Array.isArray(brief.assets) ? brief.assets.filter((asset) => asset?.storage_key) : [];
const usedUploads = new Set();
const pickUpload = (slide) => {
  const text = [slide.title_suggestion, slide.purpose, slide.body_copy].join(' ');
  const tokens = new Set(wordTokens(text));
  let best = null;
  let bestScore = 0;
  for (const asset of uploads) {
    if (usedUploads.has(asset.storage_key)) continue;
    const alt = String(asset.alt_text ?? asset.name ?? '');
    const score = wordTokens(alt).reduce((total, token) => total + (tokens.has(token) ? 1 : 0), 0);
    if (score > bestScore) { best = asset; bestScore = score; }
  }
  if (best && bestScore > 0) usedUploads.add(best.storage_key);
  return bestScore > 0 ? best : null;
};

const svgCandidates = Array.isArray(base.svg_candidates) ? base.svg_candidates : [];
const textureCandidates = Array.isArray(base.cloudinary_texture_candidates) ? base.cloudinary_texture_candidates : [];
const textureId = String(textureCandidates[0]?.asset_id ?? '');
const selectedSvgs = new Set();
const chooseSvg = (slide) => {
  const terms = new Set(wordTokens([slide.title_suggestion, slide.purpose, slide.body_copy, ...(slide.key_points ?? [])].join(' ')));
  let best = null;
  let bestScore = 0;
  for (const candidate of svgCandidates) {
    if (!candidate?.id || selectedSvgs.has(candidate.id)) continue;
    const searchable = wordTokens([candidate.name, candidate.summary, ...(candidate.tags ?? []), ...(candidate.categories ?? [])].join(' '));
    const score = searchable.reduce((total, term) => total + (terms.has(term) ? 1 : 0), 0);
    if (score > bestScore) { best = candidate; bestScore = score; }
  }
  if (best && bestScore >= 2) { selectedSvgs.add(best.id); return best; }
  return null;
};

const addText = (elements, id, text, frame, options = {}) => {
  const value = options.keepLines
    ? String(text ?? '').trim().split(/\r?\n/).map((line) => short(line, options.maxWords ?? 36, options.maxChars ?? 360)).join('\n').slice(0, options.maxChars ?? 360)
    : short(text, options.maxWords ?? 36, options.maxChars ?? 360);
  if (!value) return;
  elements.push({
    id, type: 'text', frame,
    style: { z_index: Number(options.z ?? 10), rotation: 0, opacity: 1 },
    text: value,
    font_role: options.role ?? 'body',
    font_size: Number(options.size ?? 22),
    color: options.color ?? charcoal,
    bold: Boolean(options.bold),
    align: options.align ?? 'left',
    valign: options.valign ?? 'middle',
    margin: 0,
  });
};
const addShape = (elements, id, frame, fill, options = {}) => elements.push({
  id, type: 'shape', shape: options.shape ?? 'rect', frame,
  style: { z_index: Number(options.z ?? 1), rotation: 0, opacity: 1 },
  fill_color: fill,
  fill_transparency: Number(options.transparency ?? 0),
  stroke_color: options.stroke,
  stroke_width: Number(options.strokeWidth ?? 0),
  corner_radius: Number(options.radius ?? 0),
});
const addPhoto = (elements, photo, frame, id, options = {}) => {
  if (!photo) return;
  elements.push({
    id, type: 'image', frame, fit: 'cover', corner_radius: options.radius ?? 0,
    alt_text: String(photo.alt ?? 'Imagem editorial'),
    pexels_photo_id: Number(photo.id),
    style: { z_index: Number(options.z ?? 2), rotation: 0, opacity: 1 },
  });
};
const addUpload = (elements, asset, frame, id) => {
  if (!asset) return;
  elements.push({
    id, type: 'image', frame, fit: 'cover', corner_radius: 0,
    alt_text: String(asset.alt_text ?? asset.name ?? 'Imagem anexada'),
    storage_key: String(asset.storage_key), asset_source: 'upload',
    style: { z_index: 2, rotation: 0, opacity: 1 },
  });
};
const addTexture = (elements, index) => {
  if (!textureId) return;
  elements.push({
    id: 'paper-pattern-' + index,
    type: 'texture',
    cloudinary_asset_id: textureId,
    frame: { x: 0, y: 0, width: 1, height: 1 },
    fit: 'tile',
    tile_width_in: 0.65,
    alt_text: 'Pattern editorial repetido em escala física constante',
    style: { z_index: -1000, rotation: 0, opacity: 0.1 },
  });
};
const addSemanticSvg = (elements, candidate, frame, index) => {
  if (!candidate) return;
  elements.push({
    id: 'catalog-svg-' + index,
    type: 'svg_asset',
    asset_id: String(candidate.id),
    variant: String(candidate.default_variant ?? 'duotone'),
    alt_text: String(candidate.summary ?? candidate.name ?? 'Ilustração do catálogo'),
    color: marsala,
    secondary_color: clay,
    frame,
    style: { z_index: 2, rotation: 0, opacity: 1 },
  });
};
const addFlow = (elements, slide, frame, index, ink, accent) => {
  const labels = (slide.key_points ?? []).map((point) => short(point, 7, 56)).filter(Boolean).slice(0, 6);
  if (labels.length < 2) return false;
  const nodes = labels.map((label, nodeIndex) => ({
    id: 'stage' + nodeIndex, label,
    visual_weight: nodeIndex === 0 || nodeIndex === labels.length - 1 ? 'focal' : 'secondary',
  }));
  const links = nodes.slice(0, -1).map((node, nodeIndex) => ({
    source: node.id, target: nodes[nodeIndex + 1].id,
    visual_weight: 'regular',
  }));
  elements.push({
    id: 'editorial-flow-' + index, type: 'd3_visual', visual_type: 'flow',
    title: short(slide.purpose, 8, 100),
    alt_text: 'Fluxo editorial com etapas extraídas do briefing',
    nodes, links, colors: [ink, accent, clay],
    frame, style: { z_index: 2, rotation: 0, opacity: 1 },
  });
  return true;
};
const addEcosystem = (elements, slide, frame, index) => {
  const labels = (slide.key_points ?? []).map((point) => short(point, 5, 40)).filter(Boolean).slice(0, 5);
  if (labels.length < 2) return false;
  elements.push({
    id: 'editorial-ecosystem-' + index, type: 'three_scene',
    scene_type: 'orbital_system',
    title: short(slide.title_suggestion, 8, 120),
    alt_text: 'Componentes relacionados descritos no briefing',
    nodes: labels.map((label, nodeIndex) => ({
      id: 'part' + nodeIndex, label,
      visual_weight: nodeIndex === 0 ? 'focal' : 'secondary',
    })),
    colors: [marsala, wine, clay],
    frame, style: { z_index: 2, rotation: 0, opacity: 1 },
  });
  return true;
};

const roleFallback = (slide, index) => {
  if (index === 0) return 'cover';
  if (index === expected - 1) return 'closing';
  const signal = [slide.purpose, slide.title_suggestion, slide.visual_direction].join(' ').toLowerCase();
  if (/(fluxo|process|etapa|fase|passo|timeline|linha do tempo)/i.test(signal)) return 'process';
  if (/(equipe|perfil|pessoa|team|profile)/i.test(signal)) return 'profile';
  if (/(evidência|evidence|dados|data|métrica|metric|indicador)/i.test(signal)) return 'evidence';
  return ['editorial_split','sequence','manifesto','image_story','pause'][(index - 1) % 5];
};
const allowedRoles = new Set([
  'cover','contents','manifesto','editorial_split','profile','image_story','mosaic',
  'sequence','process','ecosystem','evidence','quote','pause','closing',
]);

const slides = outline.map((sourceSlide, index) => {
  const slide = { ...sourceSlide };
  const role = index === 0 ? 'cover'
    : index === expected - 1 ? 'closing'
    : allowedRoles.has(String(slide.role ?? '').toLowerCase()) ? String(slide.role).toLowerCase()
    : roleFallback(slide, index);
  const title = short(slide.title_suggestion ?? slide.title, 7, 100);
  const body = short(slide.body_copy ?? (slide.key_points ?? []).slice(0, 3).join(' · '), 32, 360);
  const bg = backgroundAt(index);
  const ink = foregroundAt(bg);
  const accent = accentAt(bg);
  const elements = [];
  const photoRoles = new Set(['cover','editorial_split','profile','image_story','mosaic','closing']);
  const assignedPhotos = photoRoles.has(role) ? getPhotos(index, role === 'mosaic' ? 3 : 1) : [];
  const photo = assignedPhotos[0] ?? null;
  const upload = photo ? null : pickUpload(slide);
  const contentPhoto = photo || upload;
  const image = (frame, id, opts = {}) => photo
    ? addPhoto(elements, photo, frame, id, opts)
    : addUpload(elements, upload, frame, id);

  addTexture(elements, index);
  let composed = false;

  if (role === 'cover') {
    if (contentPhoto) {
      image({ x: 0.57, y: 0.08, width: 0.37, height: 0.84 }, 'cover-image', { radius: 0 });
      addShape(elements, 'cover-accent-rule', { x: 0.06, y: 0.17, width: 0.08, height: 0.018 }, accent, { z: 3 });
      addText(elements, 'cover-title', title, { x: 0.06, y: 0.24, width: 0.47, height: 0.35 }, { role: 'display', size: 52, color: ink, bold: true, maxWords: 7 });
      addText(elements, 'cover-copy', body, { x: 0.07, y: 0.66, width: 0.44, height: 0.16 }, { size: 20, color: ink, maxWords: 24 });
    } else {
      addShape(elements, 'cover-title-block', { x: 0.06, y: 0.14, width: 0.16, height: 0.035 }, accent, { z: 3 });
      addText(elements, 'cover-title', title, { x: 0.06, y: 0.24, width: 0.78, height: 0.34 }, { role: 'display', size: 58, color: ink, bold: true, maxWords: 7 });
      addText(elements, 'cover-copy', body, { x: 0.07, y: 0.67, width: 0.7, height: 0.14 }, { size: 22, color: ink, maxWords: 24 });
    }
    composed = true;
  } else if (role === 'closing') {
    const cta = short(brief.call_to_action || body, 24, 260);
    if (contentPhoto) image({ x: 0.62, y: 0.08, width: 0.32, height: 0.84 }, 'closing-image', { radius: 0 });
    addText(elements, 'closing-title', title || 'PRÓXIMO PASSO', { x: 0.06, y: 0.18, width: 0.52, height: 0.35 }, { role: 'display', size: 54, color: ink, bold: true, maxWords: 7 });
    addShape(elements, 'closing-rule', { x: 0.06, y: 0.61, width: 0.18, height: 0.018 }, accent, { z: 3 });
    addText(elements, 'closing-cta', cta, { x: 0.06, y: 0.67, width: 0.51, height: 0.16 }, { role: 'heading', size: 22, color: ink, bold: true, maxWords: 24 });
    composed = true;
  } else if (role === 'contents') {
    addText(elements, 'contents-title', title || 'ROTEIRO', { x: 0.06, y: 0.07, width: 0.78, height: 0.16 }, { role: 'display', size: 46, color: ink, bold: true, maxWords: 7 });
    const entries = outline.filter((_, entryIndex) => entryIndex !== index).slice(0, 12);
    const perColumn = Math.ceil(entries.length / 2);
    const columnText = (items) => items.map((entry) => String(entry.slide_index + 1).padStart(2, '0') + '   ' + short(entry.title_suggestion, 7, 72)).join('\n');
    addText(elements, 'contents-column-left', columnText(entries.slice(0, perColumn)), { x: 0.07, y: 0.31, width: 0.39, height: 0.55 }, { role: 'body', size: 17, color: ink, bold: true, keepLines: true, maxWords: 100, maxChars: 600, valign: 'top' });
    addShape(elements, 'contents-column-rule', { x: 0.49, y: 0.31, width: 0.003, height: 0.55 }, accent, { transparency: 38, z: 2 });
    addText(elements, 'contents-column-right', columnText(entries.slice(perColumn)), { x: 0.54, y: 0.31, width: 0.39, height: 0.55 }, { role: 'body', size: 17, color: ink, bold: true, keepLines: true, maxWords: 100, maxChars: 600, valign: 'top' });
    composed = true;
  } else if (role === 'process' && addFlow(elements, slide, { x: 0.08, y: 0.38, width: 0.84, height: 0.48 }, index, ink, accent)) {
    addText(elements, 'process-title', title, { x: 0.06, y: 0.07, width: 0.82, height: 0.17 }, { role: 'display', size: 46, color: ink, bold: true, maxWords: 7 });
    addText(elements, 'process-copy', body, { x: 0.07, y: 0.27, width: 0.78, height: 0.09 }, { size: 18, color: ink, maxWords: 20 });
    composed = true;
  } else if (role === 'ecosystem' && addEcosystem(elements, slide, { x: 0.53, y: 0.23, width: 0.39, height: 0.62 }, index)) {
    addText(elements, 'ecosystem-title', title, { x: 0.06, y: 0.14, width: 0.44, height: 0.24 }, { role: 'display', size: 44, color: ink, bold: true, maxWords: 7 });
    addText(elements, 'ecosystem-copy', body, { x: 0.07, y: 0.43, width: 0.4, height: 0.26 }, { size: 21, color: ink, maxWords: 28 });
    composed = true;
  } else if (role === 'evidence') {
    const source = String(brief.prompt ?? '') + ' ' + String(brief.source_material ?? '');
    const verifiedMetrics = (Array.isArray(slide.metrics) ? slide.metrics : []).filter((metric) => {
      const value = String(metric.value ?? '').trim();
      const raw = value.replace(/[^\d,.-]/g, '').replace(',', '.');
      return value && metric.label && source.includes(value) && Number.isFinite(Number(raw));
    }).slice(0, 4);
    if (verifiedMetrics.length >= 2) {
      addText(elements, 'evidence-title', title, { x: 0.06, y: 0.07, width: 0.86, height: 0.18 }, { role: 'display', size: 44, color: ink, bold: true, maxWords: 7 });
      const cellW = 0.82 / verifiedMetrics.length;
      verifiedMetrics.forEach((metric, metricIndex) => {
        const x = 0.07 + metricIndex * cellW;
        addText(elements, 'metric-value-' + metricIndex, metric.value, { x, y: 0.33, width: cellW - 0.025, height: 0.22 }, { role: 'display', size: 48, color: accent, bold: true, maxWords: 2 });
        addText(elements, 'metric-label-' + metricIndex, metric.label, { x, y: 0.59, width: cellW - 0.025, height: 0.15 }, { role: 'body', size: 19, color: ink, bold: true, maxWords: 8 });
      });
      addText(elements, 'evidence-copy', body, { x: 0.07, y: 0.79, width: 0.82, height: 0.09 }, { size: 16, color: ink, maxWords: 20 });
      composed = true;
    }
  } else if (role === 'mosaic' && assignedPhotos.length >= 2) {
    addText(elements, 'mosaic-title', title, { x: 0.06, y: 0.07, width: 0.82, height: 0.17 }, { role: 'display', size: 44, color: ink, bold: true, maxWords: 7 });
    const gap = 0.012;
    const tileW = (0.84 - gap * (Math.min(assignedPhotos.length, 3) - 1)) / Math.min(assignedPhotos.length, 3);
    assignedPhotos.slice(0, 3).forEach((item, photoIndex) => addPhoto(elements, item, { x: 0.06 + photoIndex * (tileW + gap), y: 0.3, width: tileW, height: 0.46 }, 'mosaic-image-' + photoIndex, { radius: 0 }));
    addText(elements, 'mosaic-copy', body, { x: 0.06, y: 0.81, width: 0.84, height: 0.08 }, { size: 18, color: ink, maxWords: 20 });
    composed = true;
  }

  if (!composed) {
    const photoOnRight = index % 2 === 1;
    const titleFrame = photoOnRight
      ? { x: 0.06, y: 0.19, width: 0.46, height: 0.25 }
      : { x: 0.49, y: 0.19, width: 0.45, height: 0.25 };
    const bodyFrame = photoOnRight
      ? { x: 0.07, y: 0.49, width: 0.43, height: 0.24 }
      : { x: 0.5, y: 0.49, width: 0.42, height: 0.24 };
    const imageFrame = photoOnRight
      ? { x: 0.57, y: 0.1, width: 0.37, height: 0.8 }
      : { x: 0.06, y: 0.1, width: 0.37, height: 0.8 };
    if (contentPhoto) image(imageFrame, 'editorial-photo', { radius: 0 });
    else {
      const svg = chooseSvg(slide);
      if (svg) addSemanticSvg(elements, svg, imageFrame, index);
      else addShape(elements, 'editorial-accent', { x: photoOnRight ? 0.84 : 0.06, y: 0.11, width: 0.1, height: 0.018 }, accent, { z: 3 });
    }
    addText(elements, 'slide-title', title, titleFrame, { role: 'display', size: role === 'manifesto' ? 50 : 44, color: ink, bold: true, maxWords: 7 });
    addText(elements, 'slide-copy', body, bodyFrame, { size: role === 'quote' ? 24 : 21, color: ink, bold: role === 'quote', maxWords: 32 });
    if (role === 'sequence' || role === 'pause' || role === 'manifesto') {
      addText(elements, 'section-number', String(index + 1).padStart(2, '0'), { x: photoOnRight ? 0.06 : 0.84, y: 0.82, width: 0.09, height: 0.07 }, { role: 'caption', size: 16, color: accent, bold: true, maxWords: 1 });
    }
  }

  if (elements.length > 7) throw new Error('Composição editorial passou de 7 elementos no slide ' + index + '.');
  return {
    slide_index: index,
    layout_type: 'freeform',
    title,
    background_color: bg,
    elements,
    speaker_notes: short(slide.speaker_notes, 100, 1200),
  };
});

const freeformCount = slides.reduce((total, slide) => total + slide.elements.length, 0);
if (freeformCount > 120) throw new Error('A composição excedeu o limite seguro de elementos do renderizador.');
return [{ json: {
  presentation_spec: { presentation: { title: plan.presentation_title ?? brief.presentation_title }, slides },
  slides,
  composition: { engine: 'outdeck-editorial-rules-v1', total_elements: freeformCount, selected_photos: usedPhotos.size, texture_pattern: textureId ? 'tile@0.65in' : 'none' },
} }];
