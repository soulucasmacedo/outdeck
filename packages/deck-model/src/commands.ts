import { clampFrame, newId } from './migrate';
import { Deck, DeckElement, ElementType, Frame, Slide } from './types';
import { normalizeHex } from './units';
import { FAMILY_IDS } from './families';

export type Actor = 'user' | 'agent' | 'system';

export interface Command {
  type: string;
  args: Record<string, any>;
}

export class CommandError extends Error {
  constructor(public code: string, message: string) {
    super(message);
    this.name = 'CommandError';
  }
}

export interface ApplyResult {
  deck: Deck;
  /** Commands that undo this change, in the order they must be applied. */
  inverse: Command[];
}

type Handler = (deck: Deck, args: Record<string, any>, actor: Actor) => ApplyResult;

const ELEMENT_TYPES: ElementType[] = ['text', 'shape', 'svg_asset', 'image', 'texture', 'chart', 'd3_visual', 'three_scene'];
const COLOR_FIELDS = ['color', 'fill_color', 'stroke_color', 'border_color', 'secondary_color'];
const IMMUTABLE_FIELDS = ['id', 'type'];
const MAX_ELEMENTS = 120;
const STORAGE_KEY_RE = /^assets\/[0-9a-f-]{36}\.(png|jpe?g|webp)$/i;
export const CATALOG_FONTS = ['Anton', 'Barlow Condensed', 'DM Serif Display', 'Manrope', 'Montserrat', 'Poppins'];
const THEME_FIELDS = ['primary_color', 'secondary_color', 'accent_color', 'background_color', 'font_display', 'font_header', 'font_body', 'design_family'];
export const CHART_TYPES = [
  'bar', 'bar_horizontal', 'bar_stacked', 'combo', 'waterfall', 'progress', 'line', 'area', 'area_stacked',
  'pie', 'doughnut', 'rose', 'radar', 'funnel', 'gauge', 'scatter', 'bubble', 'heatmap', 'treemap', 'sunburst', 'sankey',
];
const CATEGORY_CHARTS = ['bar', 'bar_horizontal', 'bar_stacked', 'combo', 'waterfall', 'progress', 'line', 'area', 'area_stacked', 'pie', 'doughnut', 'rose', 'radar', 'funnel', 'heatmap'];

/** Mirrors the processor's chart schema so bad data is rejected before export. */
function checkChart(out: Record<string, any>, deck: Deck, actor: Actor) {
  if (!CHART_TYPES.includes(out.chart_type)) fail('INVALID_CHART', `chart_type inválido: ${String(out.chart_type)}. Use um de: ${CHART_TYPES.join(', ')}.`);
  // A chart squeezed into a strip is unreadable: require a real area of the slide.
  if (actor === 'agent' && (out.frame.w < deck.size.w * 0.35 || out.frame.h < deck.size.h * 0.35)) {
    fail('CHART_TOO_SMALL', `Gráfico ${out.id} pequeno demais (${Math.round((out.frame.w / deck.size.w) * 100)}% × ${Math.round((out.frame.h / deck.size.h) * 100)}% do slide). Use pelo menos 35% da largura e 35% da altura; reorganize o slide se precisar.`);
  }
  if (CATEGORY_CHARTS.includes(out.chart_type)) {
    const categories = out.categories;
    const series = out.series;
    if (!Array.isArray(categories) || !categories.length || !Array.isArray(series) || !series.length) fail('INVALID_CHART', `${out.chart_type} precisa de categories e series [{name, values}].`);
    if (categories.length > 24 || series.length > 6) fail('INVALID_CHART', 'Use no máximo 24 categorias e 6 séries.');
    if (categories.length < 2 && out.chart_type !== 'progress') fail('INVALID_CHART', 'Use pelo menos 2 categorias (ex.: ["T2","T3"] ou ["Realizado","Meta"]); cada período ou item comparado é uma categoria.');
    series.forEach((item: any, index: number) => {
      if (!item?.name || !Array.isArray(item.values) || item.values.length !== categories.length || item.values.some((v: unknown) => typeof v !== 'number' || !Number.isFinite(v))) {
        fail('INVALID_CHART', `Série ${index + 1}: precisa de name e um valor numérico por categoria.`);
      }
    });
    if (['pie', 'doughnut', 'rose', 'funnel'].includes(out.chart_type) && series.length !== 1) fail('INVALID_CHART', `${out.chart_type} usa exatamente uma série.`);
  }
  if (['scatter', 'bubble'].includes(out.chart_type) && !(Array.isArray(out.points) && out.points.length)) fail('INVALID_CHART', `${out.chart_type} precisa de points [{x, y, size?, label?}].`);
  if (['treemap', 'sunburst'].includes(out.chart_type) && !(Array.isArray(out.tree) && out.tree.length)) fail('INVALID_CHART', `${out.chart_type} precisa de tree [{name, value?, children?}].`);
  if (out.chart_type === 'sankey' && !(Array.isArray(out.nodes) && out.nodes.length && Array.isArray(out.links) && out.links.length)) fail('INVALID_CHART', 'sankey precisa de nodes e links.');
  if (out.chart_type === 'gauge' && typeof out.value !== 'number') fail('INVALID_CHART', 'gauge precisa de value numérico (e max opcional).');
  if (out.render !== undefined && !['designed', 'native'].includes(out.render)) fail('INVALID_CHART', 'render precisa ser designed ou native.');
  if (out.design !== undefined && !['auto', 'editorial', 'bold', 'minimal'].includes(out.design)) fail('INVALID_CHART', 'design precisa ser auto, editorial, bold ou minimal.');
}

const fail = (code: string, message: string): never => { throw new CommandError(code, message); };
const clone = <T>(value: T): T => (value === undefined ? value : JSON.parse(JSON.stringify(value)));

function slideIndex(deck: Deck, slideId: unknown): number {
  const index = deck.slides.findIndex((slide) => slide.id === slideId);
  if (index < 0) fail('SLIDE_NOT_FOUND', `Slide "${String(slideId)}" não existe.`);
  return index;
}

function elementIndex(slide: Slide, elementId: unknown): number {
  const index = slide.elements.findIndex((element) => element.id === elementId);
  if (index < 0) fail('ELEMENT_NOT_FOUND', `Elemento "${String(elementId)}" não existe no slide "${slide.id}".`);
  return index;
}

function withSlide(deck: Deck, index: number, slide: Slide): Deck {
  const slides = deck.slides.slice();
  slides[index] = slide;
  return { ...deck, slides };
}

function guardAgent(actor: Actor, slide: Slide, element?: DeckElement) {
  if (actor !== 'agent') return;
  if (slide.locked) fail('LOCKED', `O slide "${slide.id}" está travado pelo usuário.`);
  if (element?.locked) fail('LOCKED', `O elemento "${element.id}" está travado pelo usuário.`);
}

function checkFrame(value: unknown, deck: Deck): Frame {
  const f = value as Partial<Frame> | undefined;
  if (!f || ![f.x, f.y, f.w, f.h].every((n) => typeof n === 'number' && Number.isFinite(n))) {
    fail('INVALID_FRAME', 'frame precisa de x, y, w e h numéricos (EMU).');
  }
  if ((f!.w as number) <= 0 || (f!.h as number) <= 0) fail('INVALID_FRAME', 'Largura e altura precisam ser positivas.');
  return clampFrame(f as Frame, deck.size);
}

/** Validates and normalizes element fields that the processor would reject. */
function sanitizeElement(element: Record<string, any>, deck: Deck, actor: Actor = 'system'): DeckElement {
  if (!ELEMENT_TYPES.includes(element.type)) fail('INVALID_ELEMENT', `Tipo de elemento inválido: ${String(element.type)}.`);
  const out: Record<string, any> = { ...element, frame: checkFrame(element.frame, deck) };
  if (actor === 'agent' && out.locked) fail('LOCKED', 'Só o usuário pode travar elementos.');
  for (const field of COLOR_FIELDS) {
    if (out[field] === undefined || out[field] === null) { delete out[field]; continue; }
    const hex = normalizeHex(out[field]);
    if (!hex) fail('INVALID_COLOR', `${field} precisa ser uma cor hexadecimal de 6 dígitos.`);
    out[field] = hex;
  }
  const style = out.style ?? {};
  out.style = {
    ...style,
    z_index: Math.round(Number(style.z_index) || 0),
    rotation: Math.max(-360, Math.min(360, Number(style.rotation) || 0)),
    opacity: style.opacity === undefined ? 1 : Math.max(0, Math.min(1, Number(style.opacity))),
  };
  if (out.type === 'text') {
    if (typeof out.text !== 'string') fail('INVALID_TEXT', 'Elemento de texto precisa de "text".');
    if (out.text.length > 5000) fail('INVALID_TEXT', 'Texto acima de 5000 caracteres.');
    out.font_size = Number(out.font_size ?? 18);
    if (!(out.font_size >= 6 && out.font_size <= 96)) fail('INVALID_TEXT', 'font_size precisa ficar entre 6 e 96 pt.');
    out.color = out.color ?? '382824';
    out.bold = Boolean(out.bold);
    out.italic = Boolean(out.italic);
    if (out.font_face !== undefined && out.font_face !== null && !CATALOG_FONTS.includes(String(out.font_face))) fail('INVALID_FONT', `font_face: use uma fonte do catálogo (${CATALOG_FONTS.join(', ')}).`);
    out.align = ['left', 'center', 'right', 'justify'].includes(out.align) ? out.align : 'left';
    out.valign = ['top', 'middle', 'bottom'].includes(out.valign) ? out.valign : 'top';
    out.margin = Math.max(0, Math.min(32, Number(out.margin) || 0));
  }
  if (out.type === 'shape') {
    if (!['rect', 'round_rect', 'ellipse', 'line', 'cut_rect'].includes(out.shape)) fail('INVALID_ELEMENT', 'shape precisa ser rect, round_rect, ellipse, line ou cut_rect.');
    out.fill_color = out.fill_color ?? 'C49A78';
  }
  if (out.type === 'chart') checkChart(out, deck, actor);
  if ((out.type === 'image' || out.type === 'texture') && !STORAGE_KEY_RE.test(String(out.storage_key))) {
    fail('INVALID_ASSET', 'Imagens precisam de storage_key no formato assets/<uuid>.png|jpg|webp (use uma imagem importada).');
  }
  return out as DeckElement;
}

/** Shallow merge where `null` removes the key (inverse patches use it for keys that did not exist). */
function mergePatch<T extends Record<string, any>>(target: T, patch: Record<string, any>): T {
  const next: Record<string, any> = { ...target };
  for (const [key, value] of Object.entries(patch)) {
    if (value === null) delete next[key];
    else next[key] = value;
  }
  return next as T;
}

function mergeElementPatch(element: DeckElement, patch: Record<string, any>): Record<string, any> {
  const next: Record<string, any> = mergePatch(element as unknown as Record<string, any>, patch);
  if (patch.frame) next.frame = { ...element.frame, ...patch.frame };
  if (patch.style) next.style = { ...element.style, ...patch.style };
  return next;
}

/** Previous values of the keys a patch touches, so the inverse restores exactly that. */
function previousValues(element: Record<string, any>, patch: Record<string, any>): Record<string, any> {
  const before: Record<string, any> = {};
  for (const key of Object.keys(patch)) before[key] = key in element ? clone(element[key]) : null;
  return before;
}

const handlers: Record<string, Handler> = {
  'deck.set_title': (deck, { title }) => {
    if (typeof title !== 'string' || !title.trim()) fail('INVALID_TITLE', 'Informe um título.');
    return { deck: { ...deck, title: title.trim().slice(0, 255) }, inverse: [{ type: 'deck.set_title', args: { title: deck.title } }] };
  },

  'theme.update': (deck, { patch }, actor) => {
    if (actor === 'agent' && deck.slides.some((slide) => slide.locked || slide.elements.some((element) => element.locked))) fail('LOCKED', 'O tema afeta conteúdo travado. Ajuste somente os elementos destravados.');
    if (!patch || typeof patch !== 'object') fail('INVALID_THEME', 'patch do tema precisa ser um objeto.');
    for (const [key, value] of Object.entries(patch)) {
      if (!THEME_FIELDS.includes(key)) fail('INVALID_THEME', `Campo de tema não editável: ${key}. Use: ${THEME_FIELDS.join(', ')}.`);
      if (/_color$/.test(key) && value !== null && !normalizeHex(value)) fail('INVALID_COLOR', `${key} precisa ser uma cor hexadecimal.`);
      if (/^font_/.test(key) && value !== null && !CATALOG_FONTS.includes(String(value))) fail('INVALID_FONT', `${key}: use uma fonte do catálogo (${CATALOG_FONTS.join(', ')}).`);
      if (key === 'design_family' && value !== null && !FAMILY_IDS.has(String(value))) fail('INVALID_THEME', 'Família visual inválida.');
    }
    return { deck: { ...deck, theme: mergePatch(deck.theme, patch) }, inverse: [{ type: 'theme.update', args: { patch: previousValues(deck.theme, patch) } }] };
  },

  'slide.add': (deck, { index, slide }, actor) => {
    const at = index === undefined ? deck.slides.length : Math.max(0, Math.min(deck.slides.length, Number(index)));
    const base: Record<string, any> = slide ?? {};
    const id = typeof base.id === 'string' && !deck.slides.some((s) => s.id === base.id) ? base.id : newId('slide');
    const used = new Set<string>();
    const elements = (Array.isArray(base.elements) ? base.elements : []).map((element: Record<string, any>) => {
      const clean = sanitizeElement({ ...element, id: element.id && !used.has(element.id) ? element.id : newId('el') }, deck, actor);
      used.add(clean.id);
      return clean;
    });
    if (elements.length > MAX_ELEMENTS) fail('TOO_MANY_ELEMENTS', `Um slide aceita no máximo ${MAX_ELEMENTS} elementos.`);
    const created: Slide = {
      id,
      name: base.name,
      layout_type: 'freeform',
      title: String(base.title ?? ''),
      background_color: normalizeHex(base.background_color) ?? normalizeHex(deck.theme.background_color),
      elements,
      speaker_notes: String(base.speaker_notes ?? ''),
    };
    const slides = deck.slides.slice();
    slides.splice(at, 0, created);
    return { deck: { ...deck, slides }, inverse: [{ type: 'slide.delete', args: { slide_id: id } }] };
  },

  'slide.delete': (deck, { slide_id }, actor) => {
    const index = slideIndex(deck, slide_id);
    guardAgent(actor, deck.slides[index]);
    if (actor === 'agent' && deck.slides[index].elements.some((element) => element.locked)) fail('LOCKED', 'O slide contém elementos travados pelo usuário.');
    if (deck.slides.length === 1) fail('LAST_SLIDE', 'O deck precisa de pelo menos um slide.');
    const removed = deck.slides[index];
    const slides = deck.slides.filter((_, i) => i !== index);
    return { deck: { ...deck, slides }, inverse: [{ type: 'slide.restore', args: { index, slide: clone(removed) } }] };
  },

  /** Internal: puts back a deleted slide exactly as it was (ids and flags included). */
  'slide.restore': (deck, { index, slide }) => {
    if (!slide?.id || deck.slides.some((s) => s.id === slide.id)) fail('INVALID_SLIDE', 'Slide inválido para restaurar.');
    const slides = deck.slides.slice();
    slides.splice(Math.max(0, Math.min(slides.length, Number(index) || 0)), 0, clone(slide));
    return { deck: { ...deck, slides }, inverse: [{ type: 'slide.delete', args: { slide_id: slide.id } }] };
  },

  'slide.duplicate': (deck, { slide_id }) => {
    const index = slideIndex(deck, slide_id);
    const copy: Slide = { ...clone(deck.slides[index]), id: newId('slide'), locked: false };
    const slides = deck.slides.slice();
    slides.splice(index + 1, 0, copy);
    return { deck: { ...deck, slides }, inverse: [{ type: 'slide.delete', args: { slide_id: copy.id } }] };
  },

  'slide.move': (deck, { slide_id, to_index }, actor) => {
    const from = slideIndex(deck, slide_id);
    guardAgent(actor, deck.slides[from]);
    const to = Math.max(0, Math.min(deck.slides.length - 1, Number(to_index)));
    if (!Number.isFinite(to)) fail('INVALID_INDEX', 'to_index precisa ser numérico.');
    const slides = deck.slides.slice();
    const [moved] = slides.splice(from, 1);
    slides.splice(to, 0, moved);
    return { deck: { ...deck, slides }, inverse: [{ type: 'slide.move', args: { slide_id, to_index: from } }] };
  },

  'slide.update': (deck, { slide_id, patch }, actor) => {
    const index = slideIndex(deck, slide_id);
    const slide = deck.slides[index];
    const allowed = ['title', 'name', 'background_color', 'speaker_notes', 'locked'];
    if (!patch || typeof patch !== 'object') fail('INVALID_PATCH', 'patch precisa ser um objeto.');
    const unknown = Object.keys(patch).filter((key) => !allowed.includes(key));
    if (unknown.length) fail('INVALID_PATCH', `Campos não editáveis no slide: ${unknown.join(', ')}.`);
    if (actor === 'agent' && 'locked' in patch) fail('LOCKED', 'Só o usuário pode travar ou destravar slides.');
    if (!('locked' in patch)) guardAgent(actor, slide);
    const clean: Record<string, any> = { ...patch };
    if ('background_color' in clean && clean.background_color !== null) {
      clean.background_color = normalizeHex(clean.background_color) ?? fail('INVALID_COLOR', 'background_color precisa ser hexadecimal.');
    }
    return {
      deck: withSlide(deck, index, mergePatch(slide, clean)),
      inverse: [{ type: 'slide.update', args: { slide_id, patch: previousValues(slide as unknown as Record<string, any>, clean) } }],
    };
  },

  /** Replaces a slide's content keeping its id and position (used when the agent redoes a slide). */
  'slide.replace': (deck, { slide_id, slide }, actor) => {
    const index = slideIndex(deck, slide_id);
    const current = deck.slides[index];
    guardAgent(actor, current);
    const keptByUser = actor === 'agent' ? current.elements.filter((element) => element.locked) : [];
    const used = new Set(keptByUser.map((element) => element.id));
    const elements = (Array.isArray(slide?.elements) ? slide.elements : [])
      .filter((element: Record<string, any>) => !used.has(element.id))
      .map((element: Record<string, any>) => {
        const clean = sanitizeElement({ ...element, id: element.id && !used.has(element.id) ? element.id : newId('el') }, deck, actor);
        used.add(clean.id);
        return clean;
      });
    const next: Slide = {
      ...current,
      title: String(slide?.title ?? current.title),
      background_color: normalizeHex(slide?.background_color) ?? current.background_color,
      speaker_notes: String(slide?.speaker_notes ?? current.speaker_notes),
      layout_type: 'freeform',
      elements: [...keptByUser, ...elements],
    };
    if (next.elements.length > MAX_ELEMENTS) fail('TOO_MANY_ELEMENTS', `Um slide aceita no máximo ${MAX_ELEMENTS} elementos.`);
    return { deck: withSlide(deck, index, next), inverse: [{ type: 'slide.restore_content', args: { slide_id, slide: clone(current) } }] };
  },

  /** Internal inverse of slide.replace: restores the exact previous slide. */
  'slide.restore_content': (deck, { slide_id, slide }) => {
    const index = slideIndex(deck, slide_id);
    return { deck: withSlide(deck, index, clone(slide)), inverse: [{ type: 'slide.restore_content', args: { slide_id, slide: clone(deck.slides[index]) } }] };
  },

  'element.add': (deck, { slide_id, element, index }, actor) => {
    const si = slideIndex(deck, slide_id);
    const slide = deck.slides[si];
    guardAgent(actor, slide);
    if (slide.elements.length >= MAX_ELEMENTS) fail('TOO_MANY_ELEMENTS', `Um slide aceita no máximo ${MAX_ELEMENTS} elementos.`);
    if (!element || typeof element !== 'object') fail('INVALID_ELEMENT', 'element precisa ser um objeto.');
    const id = element.id && !slide.elements.some((e) => e.id === element.id) ? String(element.id) : newId('el');
    const clean = sanitizeElement({ ...element, id, ...(actor === 'user' ? { user_edited: true } : {}) }, deck, actor);
    const elements = slide.elements.slice();
    elements.splice(index === undefined ? elements.length : Math.max(0, Math.min(elements.length, Number(index))), 0, clean);
    return { deck: withSlide(deck, si, { ...slide, elements }), inverse: [{ type: 'element.delete', args: { slide_id, element_id: id } }] };
  },

  'element.delete': (deck, { slide_id, element_id }, actor) => {
    const si = slideIndex(deck, slide_id);
    const slide = deck.slides[si];
    const ei = elementIndex(slide, element_id);
    guardAgent(actor, slide, slide.elements[ei]);
    const removed = slide.elements[ei];
    return {
      deck: withSlide(deck, si, { ...slide, elements: slide.elements.filter((_, i) => i !== ei) }),
      inverse: [{ type: 'element.add', args: { slide_id, element: clone(removed), index: ei } }],
    };
  },

  'element.update': (deck, { slide_id, element_id, patch }, actor) => {
    const si = slideIndex(deck, slide_id);
    const slide = deck.slides[si];
    const ei = elementIndex(slide, element_id);
    const element = slide.elements[ei];
    if (!patch || typeof patch !== 'object' || Array.isArray(patch)) fail('INVALID_PATCH', 'patch precisa ser um objeto.');
    const touched = Object.keys(patch).filter((key) => IMMUTABLE_FIELDS.includes(key));
    if (touched.length) fail('INVALID_PATCH', `Não é possível alterar ${touched.join(', ')} de um elemento.`);
    if (actor === 'agent' && 'locked' in patch) fail('LOCKED', 'Só o usuário pode travar ou destravar elementos.');
    if (actor === 'agent' && 'user_edited' in patch) fail('INVALID_PATCH', 'O agente não pode alterar o registro de edição manual.');
    if (!('locked' in patch && Object.keys(patch).length === 1)) guardAgent(actor, slide, element);
    const effective = actor === 'user' && !('user_edited' in patch) ? { ...patch, user_edited: true } : patch;
    const next = sanitizeElement(mergeElementPatch(element, effective), deck, actor);
    const elements = slide.elements.slice();
    elements[ei] = next;
    return {
      deck: withSlide(deck, si, { ...slide, elements }),
      inverse: [{ type: 'element.update', args: { slide_id, element_id, patch: previousValues(element as unknown as Record<string, any>, effective) } }],
    };
  },

  'element.set_frame': (deck, { slide_id, element_id, frame }, actor) =>
    handlers['element.update'](deck, { slide_id, element_id, patch: { frame } }, actor),

  'text.set': (deck, { slide_id, element_id, text }, actor) =>
    handlers['element.update'](deck, { slide_id, element_id, patch: { text } }, actor),

  'element.reorder': (deck, { slide_id, element_id, to }, actor) => {
    const slide = deck.slides[slideIndex(deck, slide_id)];
    const element = slide.elements[elementIndex(slide, element_id)];
    const zs = slide.elements.map((e) => e.style.z_index);
    const current = element.style.z_index;
    let z: number;
    if (to === 'front') z = Math.max(...zs) + 1;
    else if (to === 'back') z = Math.min(...zs) - 1;
    else if (to === 'forward') z = Math.min(...zs.filter((v) => v > current), current) + 1;
    else if (to === 'backward') z = Math.max(...zs.filter((v) => v < current), current) - 1;
    else return fail('INVALID_ORDER', 'to precisa ser front, back, forward ou backward.');
    return handlers['element.update'](deck, { slide_id, element_id, patch: { style: { z_index: z } } }, actor);
  },
};

/** Commands the agent may use, with the argument shape it must send. */
export const COMMAND_DOCS: Record<string, string> = {
  'deck.set_title': '{ title }',
  'theme.update': '{ patch: { primary_color?, secondary_color?, accent_color?, background_color?, font_display?, font_header?, font_body? } }',
  'slide.add': '{ index?, slide: { title, background_color?, speaker_notes?, elements: Element[] } }',
  'slide.delete': '{ slide_id }',
  'slide.duplicate': '{ slide_id }',
  'slide.move': '{ slide_id, to_index }',
  'slide.update': '{ slide_id, patch: { title?, name?, background_color?, speaker_notes? } }',
  'slide.replace': '{ slide_id, slide: { title, background_color?, speaker_notes?, elements: Element[] } }  (elementos travados são mantidos)',
  'element.add': '{ slide_id, element: Element (inclusive gráficos type:"chart"), index? }',
  'element.delete': '{ slide_id, element_id }',
  'element.update': '{ slide_id, element_id, patch: Partial<Element> }',
  'element.set_frame': '{ slide_id, element_id, frame: { x, y, w, h } }',
  'element.reorder': '{ slide_id, element_id, to: "front"|"back"|"forward"|"backward" }',
  'text.set': '{ slide_id, element_id, text }',
};

export function isKnownCommand(type: unknown): boolean {
  return typeof type === 'string' && Object.prototype.hasOwnProperty.call(COMMAND_DOCS, type);
}

export function applyCommand(deck: Deck, command: Command, actor: Actor): ApplyResult {
  if (actor !== 'system' && !isKnownCommand(command?.type)) fail('UNKNOWN_COMMAND', `Comando desconhecido ou não permitido: ${String(command?.type)}.`);
  if (!Object.prototype.hasOwnProperty.call(handlers, command?.type)) fail('UNKNOWN_COMMAND', `Comando desconhecido: ${String(command?.type)}.`);
  const handler = handlers[command?.type];
  if (!handler) fail('UNKNOWN_COMMAND', `Comando desconhecido: ${String(command?.type)}.`);
  return handler(deck, command.args ?? {}, actor);
}

/** Applies a batch atomically; the inverse list undoes the whole batch. */
export function applyCommands(deck: Deck, commands: Command[], actor: Actor): ApplyResult {
  let current = deck;
  const inverse: Command[] = [];
  commands.forEach((command, index) => {
    try {
      const result = applyCommand(current, command, actor);
      current = result.deck;
      inverse.unshift(...result.inverse);
    } catch (err) {
      if (err instanceof CommandError) throw new CommandError(err.code, `Comando ${index + 1} (${command?.type}): ${err.message}`);
      throw err;
    }
  });
  return { deck: current, inverse };
}
