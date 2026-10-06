const incoming = $input.first().json ?? {};
const response = incoming.body ?? incoming;
const brief = $('Normalizar Briefing').item.json ?? {};
const expected = Math.max(3, Math.min(20, Number(brief.slide_count) || 8));
const content = response.choices?.[0]?.message?.content
  ?? response.result?.choices?.[0]?.message?.content
  ?? response.response?.choices?.[0]?.message?.content
  ?? response.output
  ?? response.text;

if (response.error || !content) {
  const message = response.error?.message ?? response.message ?? 'Workers AI não retornou conteúdo.';
  throw new Error('Falha na narrativa Cloudflare: ' + String(message).slice(0, 240));
}

let plan = content;
if (typeof plan === 'string') {
  let clean = plan.trim();
  const fence = String.fromCharCode(96).repeat(3);
  if (clean.startsWith(fence)) clean = clean.slice(3).replace(/^json\s*/i, '');
  if (clean.endsWith(fence)) clean = clean.slice(0, -3).trim();
  try { plan = JSON.parse(clean); }
  catch {
    const first = clean.indexOf('{');
    const last = clean.lastIndexOf('}');
    if (first < 0 || last < first) throw new Error('Workers AI não retornou JSON válido.');
    plan = JSON.parse(clean.slice(first, last + 1));
  }
}

if (!plan || typeof plan !== 'object' || Array.isArray(plan)) {
  throw new Error('Storyboard Cloudflare em formato inválido.');
}
if (plan.presentation && typeof plan.presentation === 'object') {
  plan = { ...plan, presentation_title: plan.presentation.title ?? plan.presentation_title };
}
const outline = Array.isArray(plan.slides_outline) ? plan.slides_outline
  : Array.isArray(plan.slides) ? plan.slides : [];
if (outline.length !== expected) {
  throw new Error('Storyboard Cloudflare incompleto: esperado ' + expected + ' slides, recebido ' + outline.length + '.');
}

const allowedRoles = new Set([
  'cover','contents','manifesto','editorial_split','profile','image_story','mosaic',
  'sequence','process','ecosystem','evidence','quote','pause','closing',
]);
const trimWords = (value, limit) => String(value ?? '').trim().split(/\s+/).filter(Boolean).slice(0, limit).join(' ');
const cleanText = (value, words, chars) => trimWords(value, words).slice(0, chars);
const roleFor = (slide, index) => {
  const candidate = String(slide.role ?? slide.layout_role ?? '').trim().toLowerCase();
  if (allowedRoles.has(candidate)) return candidate;
  if (index === 0) return 'cover';
  if (index === expected - 1) return 'closing';
  const signal = [slide.purpose, slide.title_suggestion, slide.visual_direction].join(' ').toLowerCase();
  if (/(process|workflow|timeline|etapa|fase|passo|fluxo)/i.test(signal)) return 'process';
  if (/(metric|evidence|data|indicador|métrica|dado|resultado)/i.test(signal)) return 'evidence';
  return 'editorial_split';
};

const slides_outline = outline.map((slide, index) => {
  const points = Array.isArray(slide.key_points) ? slide.key_points
    : Array.isArray(slide.bullets) ? slide.bullets : [];
  const normalizedPoints = points.map((point) => cleanText(point, 12, 140)).filter(Boolean).slice(0, 4);
  const title = cleanText(slide.title_suggestion ?? slide.title, 7, 100);
  const body = cleanText(slide.body_copy ?? slide.supporting_copy ?? slide.subtitle, 32, 420);
  if (!title) throw new Error('Storyboard sem título no slide ' + index + '.');
  if (!body && normalizedPoints.length === 0) throw new Error('Storyboard sem copy no slide ' + index + '.');
  return {
    slide_index: index,
    role: roleFor(slide, index),
    title_suggestion: title,
    purpose: cleanText(slide.purpose, 12, 160),
    body_copy: body || normalizedPoints.slice(0, 2).join(' · '),
    key_points: normalizedPoints,
    speaker_notes: cleanText(slide.speaker_notes, 100, 1200),
    image_query: cleanText(slide.image_query, 30, 220),
    svg_query: cleanText(slide.svg_query, 14, 140),
    metrics: Array.isArray(slide.metrics) ? slide.metrics.slice(0, 6).map((metric) => ({
      value: cleanText(metric?.value, 4, 32),
      label: cleanText(metric?.label, 8, 80),
    })).filter((metric) => metric.value && metric.label) : [],
  };
});

let image_queries = Array.isArray(plan.image_queries) ? plan.image_queries : [];
if (!image_queries.length) image_queries = slides_outline
  .filter((slide) => slide.image_query && ['cover','editorial_split','profile','image_story','mosaic'].includes(slide.role))
  .map((slide) => ({ slide_index: slide.slide_index, query: slide.image_query }));
image_queries = image_queries.map((query) => ({
  slide_index: Number.isInteger(Number(query?.slide_index)) ? Number(query.slide_index) : null,
  query: cleanText(query?.query ?? query, 30, 220),
})).filter((query) => query.query.length >= 3 && (query.slide_index === null || (query.slide_index >= 0 && query.slide_index < expected))).slice(0, 6);

let svg_queries = Array.isArray(plan.svg_queries) ? plan.svg_queries : [];
if (!svg_queries.length) svg_queries = slides_outline
  .filter((slide) => slide.svg_query)
  .map((slide) => ({ slide_index: slide.slide_index, query: slide.svg_query }));
svg_queries = svg_queries.map((query) => ({
  slide_index: Number.isInteger(Number(query?.slide_index)) ? Number(query.slide_index) : null,
  query: cleanText(query?.query ?? query, 20, 140),
})).filter((query) => query.query.length >= 3 && (query.slide_index === null || (query.slide_index >= 0 && query.slide_index < expected))).slice(0, 6);

return [{ json: {
  presentation_title: cleanText(plan.presentation_title ?? brief.presentation_title, 12, 140) || 'Apresentação OutDeck',
  narrative: cleanText(plan.narrative ?? brief.key_message ?? brief.objective, 24, 280),
  slides_outline,
  image_queries,
  svg_queries,
} }];
