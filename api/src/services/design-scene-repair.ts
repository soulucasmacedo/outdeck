import { googleFontFamilies } from './design-fonts.js';

/*
 * Tolerant normalisation of compose_scene arguments before strict validation.
 *
 * The generation model frequently returns an almost valid scene: an enum
 * synonym ("digital"), a missing descriptive note, a CSS-like key
 * ("vertical_align", "opacity") or a font family name instead of a catalog
 * variant. Strict validation then discards the whole artwork and the retry
 * usually repeats the same slip. This pass repairs only form, never content:
 * text is not shortened, and anything that cannot be repaired is left for the
 * strict schema to report.
 */

type Json = Record<string, any>;
export interface SceneRepairOptions { palette?: Partial<Record<'paper' | 'ink' | 'accent' | 'muted' | 'card' | 'alternate', string>>; /** Font ids already registered in the document; never remapped. */ documentFonts?: Iterable<string> }
export interface SceneRepairResult { value: Json; repairs: string[] }

const isObject = (value: unknown): value is Json => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const SCENE_KEYS = new Set(['name', 'title', 'direction', 'resources', 'artboards']);
const BOARD_KEYS = new Set(['name', 'width', 'height', 'background', 'intent', 'nodes']);
const NODE_KEYS = new Set(['id', 'kind', 'box', 'parent', 'name', 'rotation', 'z_index', 'text', 'content_ref', 'size', 'font_id', 'text_fit', 'text_rendering', 'color', 'fill', 'radius', 'style', 'text_style', 'align', 'commands', 'fill_rule', 'asset_id', 'fit', 'asset_ref', 'image_style', 'clip', 'mask', 'role']);
const INTENT_KEYS = new Set(['thesis', 'dominant_medium', 'focal_nodes', 'reading_order', 'negative_space', 'typography_policy', 'flow_policy', 'overlaps', 'bleed_nodes', 'reference_adaptations']);
const DIRECTION_KEYS = new Set(['concept', 'typography', 'imagery', 'rhythm', 'palette', 'font_id']);
const PALETTE_KEYS = ['paper', 'ink', 'accent', 'muted', 'card', 'alternate'] as const;
const RESOURCE_KEYS = new Set(['fonts', 'svgs', 'images']);
const KINDS: Record<string, string> = { rect: 'rect', rectangle: 'rect', box: 'rect', shape: 'rect', square: 'rect', ellipse: 'ellipse', circle: 'ellipse', oval: 'ellipse', text: 'text', textbox: 'text', label: 'text', heading: 'text', paragraph: 'text', path: 'path', vector: 'path', polygon: 'path', image: 'image', svg: 'image', photo: 'image', picture: 'image', icon: 'image', group: 'group', frame: 'group', container: 'group' };
const MEDIA: Array<[RegExp, string]> = [[/^(?:typography|type|text|tipografia|lettering|typographic)/, 'typography'], [/^(?:photo|photography|fotografia|image|imagem|picture)/, 'photography'], [/^(?:illustration|ilustracao|ilustração|vector|vetor|graphic|grafic|drawing|shapes?|geometr|icon|diagram)/, 'illustration'], [/^(?:data|dados|chart|grafico|gráfico|infograph|number)/, 'data']];
const NAMED_COLORS: Record<string, string> = { white: '#FFFFFF', black: '#000000', branco: '#FFFFFF', preto: '#000000' };

function color(value: unknown): string | undefined {
  if (typeof value !== 'string') return;
  const text = value.trim();
  if (/^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(text)) return text;
  if (/^#[0-9a-f]{3,4}$/i.test(text)) return '#' + [...text.slice(1)].map(c => c + c).join('');
  if (/^[0-9a-f]{6}$/i.test(text)) return '#' + text;
  const named = NAMED_COLORS[text.toLowerCase()];
  if (named) return named;
  const rgb = /^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*(?:,\s*([\d.]+)\s*)?\)$/i.exec(text);
  if (rgb) {
    const hex = rgb.slice(1, 4).map(v => Math.max(0, Math.min(255, Number(v))).toString(16).padStart(2, '0')).join('');
    const alpha = rgb[4] === undefined ? '' : Math.round(Math.max(0, Math.min(1, Number(rgb[4]))) * 255).toString(16).padStart(2, '0');
    return '#' + hex + (alpha === 'ff' ? '' : alpha);
  }
}
const finite = (value: unknown) => { const n = typeof value === 'string' && value.trim() !== '' ? Number(value) : value; return typeof n === 'number' && Number.isFinite(n) ? n : undefined; };
const note = (value: unknown, max = 400) => typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : undefined;

/** Map a family name or loose reference to a real catalog variant id (font:gf-...). */
export function resolveFontReference(value: unknown, weight?: number, documentFonts: ReadonlySet<string> = new Set()): string | undefined {
  if (typeof value !== 'string' || !value.trim()) return;
  const text = value.trim();
  if (documentFonts.has(text)) return text;
  if (documentFonts.has('font:' + text)) return 'font:' + text;
  if (/^font:gf-[a-z0-9-]+$/.test(text)) return text;
  if (/^gf-[a-z0-9-]+$/.test(text)) return 'font:' + text;
  const name = text.replace(/^font:/, '').replace(/[-_ ](?:regular|bold|italic|light|medium|black|\d{3})\b.*$/i, '').trim().toLowerCase();
  const family = googleFontFamilies.find(item => item.family.toLowerCase() === name || item.id === name.replace(/[\s_-]+/g, ''));
  // A document font id (font:...) that is not a catalog family stays as is.
  if (!family) return /^font:[a-zA-Z0-9_:-]{1,100}$/.test(text) ? text : undefined;
  const wanted = weight ?? 400;
  const variant = [...family.variants].filter(v => v.style === 'normal').sort((a, b) => Math.abs(a.weight - wanted) - Math.abs(b.weight - wanted))[0] ?? family.variants[0];
  return 'font:' + variant.id;
}

function sanitizeId(value: unknown, fallback: string) {
  const raw = typeof value === 'string' || typeof value === 'number' ? String(value) : '';
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80);
  return cleaned || fallback;
}

function repairNode(input: unknown, index: number, repairs: string[], where: string, fonts: ReadonlySet<string>): Json | undefined {
  if (!isObject(input)) return;
  const node: Json = { ...input };
  const moved = (from: string, to: string) => { if (node[from] !== undefined && node[to] === undefined) { node[to] = node[from]; repairs.push(`${where}.${from}→${to}`); } delete node[from]; };
  moved('type', 'kind');
  if (typeof node.kind === 'string') { const kind = KINDS[node.kind.toLowerCase()]; if (kind && kind !== node.kind) { repairs.push(`${where}.kind:${node.kind}→${kind}`); node.kind = kind; } }
  for (const key of ['content', 'value', 'label']) if (node.kind === 'text') moved(key, 'text');
  for (const key of ['font_size', 'fontSize']) moved(key, 'size');
  for (const key of ['text_color', 'textColor']) moved(key, 'color');
  for (const key of ['background', 'background_color', 'bg', 'fill_color']) moved(key, 'fill');
  for (const key of ['border_radius', 'corner_radius', 'cornerRadius', 'rounded']) moved(key, 'radius');
  for (const key of ['font', 'font_family', 'fontFamily', 'family']) moved(key, 'font_id');
  moved('text_align', 'align');
  // Geometry given as separate fields or as an object.
  if (!Array.isArray(node.box)) {
    const source = isObject(node.box) ? node.box : node;
    const x = finite(source.x), y = finite(source.y), w = finite(source.w ?? source.width), h = finite(source.h ?? source.height);
    if (x !== undefined && y !== undefined && w !== undefined && h !== undefined) { node.box = [x, y, w, h]; repairs.push(`${where}.box`); }
  }
  for (const key of ['x', 'y', 'w', 'h', 'width', 'height']) delete node[key];
  if (Array.isArray(node.box) && node.box.length === 4) {
    const box = node.box.map(finite);
    if (box.every(v => v !== undefined)) { const fixed = [box[0]!, box[1]!, Math.max(1, box[2]!), Math.max(1, box[3]!)]; if (fixed.some((v, i) => v !== node.box[i])) repairs.push(`${where}.box`); node.box = fixed; }
  }
  // Text styling that belongs to text_style / style.
  const textStyle: Json = isObject(node.text_style) ? { ...node.text_style } : {};
  if (node.vertical_align !== undefined) { const v = String(node.vertical_align).toLowerCase(); textStyle.vertical_align = v === 'center' ? 'middle' : v; repairs.push(`${where}.vertical_align→text_style`); delete node.vertical_align; }
  if (node.line_height !== undefined) { const v = finite(node.line_height); if (v !== undefined) textStyle.line_height = v; repairs.push(`${where}.line_height→text_style`); delete node.line_height; }
  if (Object.keys(textStyle).length) node.text_style = textStyle;
  if (isObject(node.text_style) && node.text_style.vertical_align !== undefined && !['top', 'middle', 'bottom'].includes(node.text_style.vertical_align)) {
    const v = String(node.text_style.vertical_align).toLowerCase();
    if (v === 'center') node.text_style.vertical_align = 'middle'; else delete node.text_style.vertical_align;
    repairs.push(`${where}.text_style.vertical_align`);
  }
  const style: Json = isObject(node.style) ? { ...node.style } : {};
  if (node.opacity !== undefined) { const v = finite(node.opacity); if (v !== undefined) style.opacity = Math.max(0, Math.min(1, v > 1 ? v / 100 : v)); repairs.push(`${where}.opacity→style`); delete node.opacity; }
  if (node.blend_mode !== undefined) { style.blend_mode = node.blend_mode; repairs.push(`${where}.blend_mode→style`); delete node.blend_mode; }
  if (Object.keys(style).length) node.style = style;
  // Weight next to a family name selects the nearest catalog variant.
  if (isObject(node.font_id)) node.font_id = node.font_id.family ?? node.font_id.name ?? node.font_id.id;
  const weight = finite(node.font_weight ?? node.weight);
  delete node.font_weight; delete node.weight;
  if (node.font_id !== undefined) {
    const resolved = resolveFontReference(node.font_id, weight ?? (node.role === 'title' ? 700 : undefined), fonts);
    if (resolved && resolved !== node.font_id) { repairs.push(`${where}.font_id`); node.font_id = resolved; }
    else if (!resolved) { repairs.push(`${where}.font_id:removed`); delete node.font_id; }
  }
  // Colours.
  for (const key of ['color', 'fill'] as const) if (node[key] !== undefined) {
    const value = color(node[key]);
    if (value === undefined) { repairs.push(`${where}.${key}:removed`); delete node[key]; }
    else if (value !== node[key]) { repairs.push(`${where}.${key}`); node[key] = value; }
  }
  if (node.kind !== 'text' && node.fill === undefined && node.color !== undefined && ['rect', 'ellipse', 'path'].includes(node.kind)) { node.fill = node.color; delete node.color; repairs.push(`${where}.color→fill`); }
  // Enumerations and bounded scalars.
  if (node.align !== undefined && !['left', 'center', 'right', 'justify'].includes(node.align)) {
    const map: Record<string, string> = { middle: 'center', centre: 'center', start: 'left', end: 'right' };
    const v = map[String(node.align).toLowerCase()];
    if (v) node.align = v; else delete node.align;
    repairs.push(`${where}.align`);
  }
  if (node.fit !== undefined && !['cover', 'contain', 'stretch'].includes(node.fit)) { const v = ({ fill: 'stretch', crop: 'cover', fit: 'contain' } as Record<string, string>)[String(node.fit)]; if (v) node.fit = v; else delete node.fit; repairs.push(`${where}.fit`); }
  if (node.text_fit !== undefined && !['fill', 'shrink'].includes(node.text_fit)) { delete node.text_fit; repairs.push(`${where}.text_fit`); }
  if (node.fill_rule !== undefined && !['nonzero', 'evenodd'].includes(node.fill_rule)) { delete node.fill_rule; repairs.push(`${where}.fill_rule`); }
  for (const key of ['rotation', 'size', 'radius']) if (node[key] !== undefined) {
    const v = finite(node[key]);
    if (v === undefined || (key === 'size' && v <= 0)) { delete node[key]; repairs.push(`${where}.${key}:removed`); continue; }
    const fixed = key === 'size' ? Math.min(2000, v) : key === 'radius' ? Math.max(0, v) : v;
    if (fixed !== node[key]) { node[key] = fixed; repairs.push(`${where}.${key}`); }
  }
  if (node.z_index !== undefined) { const v = finite(node.z_index); if (v === undefined) delete node.z_index; else if (!Number.isInteger(v)) node.z_index = Math.round(v); }
  if (typeof node.role === 'string' && node.role.length > 80) node.role = node.role.slice(0, 80);
  if (typeof node.name === 'string' && node.name.length > 160) node.name = node.name.slice(0, 160);
  if (isObject(node.mask)) {
    const mask: Json = { node_id: node.mask.node_id, ...(node.mask.mode !== undefined ? { mode: ['alpha', 'luminance'].includes(node.mask.mode) ? node.mask.mode : 'alpha' } : {}), ...(typeof node.mask.invert === 'boolean' ? { invert: node.mask.invert } : {}) };
    if (Object.keys(node.mask).some(key => !['node_id', 'mode', 'invert'].includes(key))) repairs.push(`${where}.mask`);
    node.mask = mask;
  }
  if (isObject(node.text_rendering) && !['outlines', 'raster'].includes(node.text_rendering.mode)) { delete node.text_rendering; repairs.push(`${where}.text_rendering:removed`); }
  for (const key of Object.keys(node)) if (!NODE_KEYS.has(key)) { repairs.push(`${where}.${key}:removed`); delete node[key]; }
  if (node.id === undefined) node.id = `node-${index + 1}`;
  return node;
}

function repairIntent(input: unknown, ids: Set<string>, nodes: Json[], fallbackThesis: string, repairs: string[], where: string): Json | undefined {
  if (!isObject(input)) return;
  const intent: Json = {};
  for (const key of Object.keys(input)) if (!INTENT_KEYS.has(key)) repairs.push(`${where}.${key}:removed`);
  const known = (list: unknown) => Array.isArray(list) ? [...new Set(list.map(String).filter(id => ids.has(id)))] : [];
  const texts = nodes.filter(node => node.kind === 'text').map(node => String(node.id));
  intent.thesis = note(input.thesis) ?? (repairs.push(`${where}.thesis:default`), fallbackThesis);
  const medium = typeof input.dominant_medium === 'string' ? input.dominant_medium.trim().toLowerCase() : '';
  intent.dominant_medium = ['typography', 'photography', 'illustration', 'data', 'mixed'].includes(medium) ? medium : (MEDIA.find(([pattern]) => pattern.test(medium))?.[1] ?? 'mixed');
  if (intent.dominant_medium !== input.dominant_medium) repairs.push(`${where}.dominant_medium:${String(input.dominant_medium)}→${intent.dominant_medium}`);
  const focal = known(input.focal_nodes).slice(0, 8);
  intent.focal_nodes = focal.length ? focal : [texts[0] ?? String(nodes[0]?.id)];
  const reading = known(input.reading_order).slice(0, 20);
  intent.reading_order = reading.length ? reading : (texts.length ? texts.slice(0, 20) : intent.focal_nodes);
  if (focal.length !== (Array.isArray(input.focal_nodes) ? input.focal_nodes.length : -1) || reading.length !== (Array.isArray(input.reading_order) ? input.reading_order.length : -1)) repairs.push(`${where}.focal/reading`);
  intent.negative_space = note(input.negative_space) ?? (repairs.push(`${where}.negative_space:default`), 'Respiro deliberado ao redor do elemento focal.');
  if (['fit', 'strict'].includes(input.typography_policy)) intent.typography_policy = input.typography_policy;
  if (['reading_order', 'fixed'].includes(input.flow_policy)) intent.flow_policy = input.flow_policy;
  if (Array.isArray(input.overlaps)) intent.overlaps = input.overlaps.filter(isObject).filter(link => ids.has(String(link.front)) && ids.has(String(link.back)) && link.front !== link.back).slice(0, 20).map(link => ({ front: String(link.front), back: String(link.back), purpose: note(link.purpose) ?? 'Sobreposição intencional.' }));
  if (Array.isArray(input.bleed_nodes)) intent.bleed_nodes = known(input.bleed_nodes).slice(0, 20);
  if (Array.isArray(input.reference_adaptations)) intent.reference_adaptations = input.reference_adaptations.filter(isObject).map(link => ({ reference_id: link.reference_id, principle: note(link.principle) ?? 'Princípio adaptado.', application: note(link.application) ?? 'Aplicado na composição.', node_ids: known(link.node_ids) })).filter(link => link.node_ids.length).slice(0, 8);
  return intent;
}

export function repairSceneArguments(raw: Json, options: SceneRepairOptions = {}): SceneRepairResult {
  const repairs: string[] = [];
  if (!isObject(raw)) return { value: raw, repairs };
  const fonts = new Set(options.documentFonts ?? []);
  const scene: Json = { ...raw };
  for (const key of Object.keys(scene)) if (!SCENE_KEYS.has(key)) { repairs.push(`scene.${key}:removed`); delete scene[key]; }
  if (typeof scene.title === 'string' && scene.title.length > 120) { scene.title = scene.title.slice(0, 120); repairs.push('scene.title'); }
  // Direction: complete the palette and descriptive notes; never invent copy.
  const fallback = options.palette ?? {};
  if (!isObject(scene.direction)) { repairs.push('direction:default'); scene.direction = {}; }
  {
    const direction: Json = {};
    for (const key of Object.keys(scene.direction)) if (!DIRECTION_KEYS.has(key)) repairs.push(`direction.${key}:removed`);
    for (const [key, max, min] of [['concept', 800, 10], ['typography', 400, 5], ['imagery', 400, 5], ['rhythm', 400, 5]] as const) {
      const value = note(scene.direction[key], max);
      direction[key] = value && value.length >= min ? value : (repairs.push(`direction.${key}:default`), key === 'concept' ? `Direção visual de ${String(scene.title ?? 'a peça')}`.slice(0, max) : 'Definida pela composição.');
    }
    const palette: Json = {};
    const source = isObject(scene.direction.palette) ? scene.direction.palette : {};
    for (const key of PALETTE_KEYS) {
      const value = color(source[key])?.slice(0, 7) ?? color(fallback[key])?.slice(0, 7) ?? ({ paper: '#FFFFFF', ink: '#111111', accent: '#E4572E', muted: '#6B6B6B', card: '#F2F2F2', alternate: '#2E86AB' } as Record<string, string>)[key];
      if (value !== source[key]) repairs.push(`direction.palette.${key}`);
      palette[key] = value;
    }
    direction.palette = palette;
    if (scene.direction.font_id !== undefined && scene.direction.font_id !== null) { const font = resolveFontReference(scene.direction.font_id, undefined, fonts); if (font) direction.font_id = font; else repairs.push('direction.font_id:removed'); }
    scene.direction = direction;
  }
  if (isObject(scene.resources)) {
    const resources: Json = {};
    for (const key of Object.keys(scene.resources)) if (RESOURCE_KEYS.has(key)) resources[key] = scene.resources[key]; else repairs.push(`resources.${key}:removed`);
    if (Array.isArray(resources.fonts)) {
      const declared = resources.fonts.map((font: unknown) => resolveFontReference(font, 700, fonts)).filter((font: string | undefined): font is string => Boolean(font)).map((font: string) => font.startsWith('font:gf-') ? font.slice(5) : font);
      if (declared.length !== resources.fonts.length || declared.some((font: string, i: number) => font !== resources.fonts[i])) repairs.push('resources.fonts');
      resources.fonts = [...new Set(declared)].slice(0, 8);
    }
    scene.resources = resources;
  }
  if (Array.isArray(scene.artboards)) scene.artboards = scene.artboards.map((input: unknown, boardIndex: number) => {
    if (!isObject(input)) return input;
    const where = `artboards.${boardIndex}`;
    const board: Json = {};
    for (const key of Object.keys(input)) if (BOARD_KEYS.has(key)) board[key] = input[key]; else repairs.push(`${where}.${key}:removed`);
    if (typeof board.name !== 'string' || !board.name.trim()) { board.name = `Página ${boardIndex + 1}`; repairs.push(`${where}.name`); }
    else if (board.name.length > 120) board.name = board.name.slice(0, 120);
    for (const key of ['width', 'height']) { const v = finite(board[key]); if (v !== undefined && v !== board[key]) { board[key] = v; repairs.push(`${where}.${key}`); } }
    const background = color(board.background) ?? color(fallback.paper);
    if (background !== board.background) { repairs.push(`${where}.background`); board.background = background ?? '#FFFFFF'; }
    if (Array.isArray(board.nodes)) {
      const nodes = board.nodes.map((node: unknown, index: number) => repairNode(node, index, repairs, `${where}.nodes.${index}`, fonts)).filter((node: Json | undefined): node is Json => Boolean(node));
      // Ids: valid characters, unique; references follow the rename.
      const renamed = new Map<string, string>(), used = new Set<string>();
      for (const [index, node] of nodes.entries()) {
        let id = sanitizeId(node.id, `node-${index + 1}`);
        while (used.has(id)) id = `${id.slice(0, 76)}-${index + 1}`;
        used.add(id);
        if (id !== String(node.id)) { repairs.push(`${where}.nodes.${index}.id`); renamed.set(String(node.id), id); }
        node.id = id;
      }
      const ref = (value: unknown) => (typeof value === 'string' || typeof value === 'number') ? renamed.get(String(value)) ?? String(value) : value;
      for (const node of nodes) {
        if (node.parent !== undefined) { node.parent = ref(node.parent); if (!used.has(node.parent) || node.parent === node.id) { delete node.parent; repairs.push(`${where}.parent:removed`); } }
        if (isObject(node.mask)) node.mask.node_id = ref(node.mask.node_id);
      }
      board.nodes = nodes;
      if (board.intent !== undefined) {
        const remapped = isObject(board.intent) ? { ...board.intent, ...Object.fromEntries(['focal_nodes', 'reading_order', 'bleed_nodes'].filter(key => Array.isArray(board.intent[key])).map(key => [key, board.intent[key].map(ref)])), ...(Array.isArray(board.intent.overlaps) ? { overlaps: board.intent.overlaps.map((link: unknown) => isObject(link) ? { ...link, front: ref(link.front), back: ref(link.back) } : link) } : {}) } : board.intent;
        const intent = repairIntent(remapped, used, nodes, note(scene.direction?.concept) ?? board.name, repairs, `${where}.intent`);
        if (intent) board.intent = intent; else { delete board.intent; repairs.push(`${where}.intent:removed`); }
      }
    }
    return board;
  });
  return { value: scene, repairs };
}
