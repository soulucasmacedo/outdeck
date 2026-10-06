const fs = require('node:fs');
const assert = require('node:assert/strict');
const { RenderRequestSchema } = require('../pptx-studio/apps/processor/dist/schemas/render.schema.js');

const parserCode = fs.readFileSync('ops/cloudflare-editorial-storyboard-parser.js', 'utf8');
const composerCode = fs.readFileSync('ops/cloudflare-editorial-composer.js', 'utf8');
const brief = {
  slide_count: 8,
  presentation_title: 'Marketing editorial',
  prompt: 'Proposta de piloto. Medir o tempo de aprovação.',
  objective: 'Testar um fluxo e revisar resultados.',
  audience: 'Gestores de marketing',
  key_message: 'Automatizar tarefas repetitivas preservando revisão humana.',
  source_material: 'Fluxo: briefing, rascunho, revisão e aprovação.',
  call_to_action: 'Definir a campanha do piloto.',
  theme_config: { visual_style: 'bold_future', primary_color: '542A35', secondary_color: '8D4352', accent_color: 'A96D58', background_color: 'EFE3D4' },
  assets: [],
};
const roles = ['cover','contents','process','sequence','ecosystem','mosaic','quote','closing'];
const titles = ['MARKETING EM MOVIMENTO','ROTEIRO DO PILOTO','REVISÃO HUMANA NO FLUXO','ETAPAS DO TESTE','AS PEÇAS DO SISTEMA','UMA CAMPANHA, VÁRIAS PEÇAS','A TESE DO PILOTO','COMEÇAR PEQUENO'];
const slides_outline = roles.map((role, index) => ({
  slide_index: index,
  role,
  title_suggestion: titles[index],
  purpose: 'Explicar parte do piloto',
  body_copy: 'A equipe organiza o briefing, cria um rascunho e revisa antes de aprovar.',
  key_points: ['Organizar o briefing','Gerar rascunhos','Revisar com responsabilidade'],
  speaker_notes: 'O piloto mede tempo, retrabalho e qualidade antes de uma expansão.',
  image_query: index < 6 ? 'editorial marketing workspace soft side light portrait landscape' : '',
  svg_query: 'human review workflow',
  metrics: [],
}));
const modelPayload = { choices: [{ message: { content: JSON.stringify({
  presentation_title: 'Marketing editorial',
  narrative: 'Um piloto curto testa o fluxo com revisão humana.',
  slides_outline,
  image_queries: slides_outline.slice(0, 6).map((slide) => ({ slide_index: slide.slide_index, query: slide.image_query })),
  svg_queries: [],
}) } }] };
const runNode = (source, input, items) => new Function('$input','$items','$',source)(
  { first: () => ({ json: input }) },
  (name) => items[name] ?? [],
  () => ({ item: { json: brief } }),
);
const plan = runNode(parserCode, modelPayload, {})[0].json;
assert.equal(plan.slides_outline.length, 8);

const photos = Array.from({ length: 12 }, (_, index) => ({
  id: 1001 + index,
  alt: 'editorial scene ' + index,
  photographer: 'Photographer ' + index,
  photographer_url: 'https://www.pexels.com/@person' + index,
  pexels_url: 'https://www.pexels.com/photo/' + (1001 + index),
}));
const photoCandidates = photos.map(({ id, alt, photographer, photographer_url, pexels_url }) => ({ id, alt, photographer, photographer_url, pexels_url }));
const queryItems = Array.from({ length: 6 }, (_, index) => ({ json: { slide_index: index, query: 'photo ' + index } }));
const searchItems = Array.from({ length: 6 }, (_, index) => ({ json: { photos: photos.slice(index * 2, index * 2 + 2) } }));
const svg = { id: 'phosphor:brain', name: 'brain', summary: 'Human intelligence and decision making', tags: ['brain','thinking','decision'], variants: ['duotone'], default_variant: 'duotone' };
const pattern = { asset_id: 'outdeck/patterns/paper-01', name: 'paper grain', tags: ['paper','grain'], width: 512, height: 512 };
const items = {
  'Planejador de Narrativa': [{ json: plan }],
  'Juntar Pexels e roteiro': [{ json: { pexels_candidates: photoCandidates } }],
  'Preparar buscas Pexels': queryItems,
  'Buscar imagens Pexels': searchItems,
};
const composed = runNode(composerCode, { ...plan, svg_candidates: [svg], cloudinary_texture_candidates: [pattern] }, items)[0].json;
assert.equal(composed.slides.length, 8);
assert.equal(new Set(composed.slides.map((slide) => slide.background_color)).size, 5);
assert.equal(composed.slides.flatMap((slide) => slide.elements).filter((element) => element.type === 'd3_visual').length, 1);
assert.equal(composed.slides.flatMap((slide) => slide.elements).filter((element) => element.type === 'three_scene').length, 1);

const renderSlides = JSON.parse(JSON.stringify(composed.slides));
for (const slide of renderSlides) for (const element of slide.elements) {
  const frame = element.frame;
  assert.ok(frame.x >= 0 && frame.y >= 0 && frame.width > 0 && frame.height > 0);
  assert.ok(frame.x + frame.width <= 1.001 && frame.y + frame.height <= 1.001);
  if (element.type === 'texture') {
    assert.equal(element.fit, 'tile');
    assert.equal(element.tile_width_in, 0.65);
    assert.equal(element.style.opacity, 0.1);
    delete element.cloudinary_asset_id;
    element.storage_key = 'assets/11111111-1111-4111-8111-111111111111.webp';
  }
  if (element.type === 'image' && element.pexels_photo_id) {
    const photo = photos.find((item) => item.id === element.pexels_photo_id);
    delete element.pexels_photo_id;
    element.storage_key = 'assets/22222222-2222-4222-8222-' + String(photo.id).padStart(12, '0') + '.jpg';
    element.asset_source = 'pexels';
    element.photographer = photo.photographer;
    element.photographer_url = photo.photographer_url;
    element.source_url = photo.pexels_url;
  }
}
const validated = RenderRequestSchema.safeParse({
  job_id: '33333333-3333-4333-8333-333333333333',
  presentation_title: 'Marketing editorial',
  theme_config: brief.theme_config,
  slides: renderSlides,
});
assert.ok(validated.success, JSON.stringify(validated.success ? {} : validated.error.issues));
console.log(JSON.stringify({
  status: 'ok',
  slides: renderSlides.length,
  distinctBackgrounds: new Set(renderSlides.map((slide) => slide.background_color)).size,
  photos: composed.composition.selected_photos,
  tiledPatterns: renderSlides.flatMap((slide) => slide.elements).filter((element) => element.type === 'texture').length,
  d3: renderSlides.flatMap((slide) => slide.elements).filter((element) => element.type === 'd3_visual').length,
  three: renderSlides.flatMap((slide) => slide.elements).filter((element) => element.type === 'three_scene').length,
  maxElementsPerSlide: Math.max(...renderSlides.map((slide) => slide.elements.length)),
}));
