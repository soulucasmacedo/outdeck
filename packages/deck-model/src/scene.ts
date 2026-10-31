import { Deck, DeckElement, TextElement } from './types';
import { chartDesign } from './families';
import { EMU_PER_PT, toUnit } from './units';

/** Font ids fixed by engine/CONTRACT.md. */
export const ENGINE_FONTS = [
  'Anton-Regular.ttf',
  'BarlowCondensed-Regular.ttf',
  'BarlowCondensed-Bold.ttf',
  'DMSerifDisplay-Regular.ttf',
  'Manrope-Regular.ttf',
  'Manrope-Bold.ttf',
  'Montserrat-Regular.ttf',
  'Montserrat-Bold.ttf',
  'Poppins-Regular.ttf',
  'Poppins-Bold.ttf',
] as const;

const FAMILY_FONT_IDS: Record<string, { regular: number; bold: number }> = {
  anton: { regular: 0, bold: 0 },
  'barlow condensed': { regular: 1, bold: 2 },
  'dm serif display': { regular: 3, bold: 3 },
  manrope: { regular: 4, bold: 5 },
  montserrat: { regular: 6, bold: 7 },
  poppins: { regular: 8, bold: 9 },
};

export function fontIdFor(element: TextElement, theme: Record<string, unknown>): number {
  const byRole: Record<string, unknown> = {
    display: theme.font_display,
    heading: theme.font_header,
    body: theme.font_body,
    caption: theme.font_body,
  };
  const family = String(element.font_face || byRole[element.font_role ?? 'body'] || 'Manrope').toLowerCase();
  const ids = FAMILY_FONT_IDS[family] ?? FAMILY_FONT_IDS.manrope;
  return element.bold ? ids.bold : ids.regular;
}

export interface EngineElement {
  id: string;
  kind: 'rect' | 'round_rect' | 'ellipse' | 'line' | 'cut_rect' | 'text' | 'image' | 'placeholder';
  x: number; y: number; w: number; h: number;
  rotation: number; opacity: number; z: number;
  fill?: string; fill_alpha?: number; stroke?: string; stroke_width?: number; corner_radius?: number;
  text?: string; font_id?: number; size_pt?: number; color?: string;
  align?: string; valign?: string; line_height?: number; margin?: number;
  texture_id?: number; fit?: 'cover' | 'contain';
  label?: string;
}

export interface EngineScene {
  slide_w: number;
  slide_h: number;
  slides: Array<{ id: string; background: string; elements: EngineElement[] }>;
}

const PLACEHOLDER_LABELS: Record<string, string> = { chart: 'Gráfico', d3_visual: 'Visual de dados', three_scene: 'Cena 3D' };

/** FNV-1a 32-bit, enough to key chart textures by content. */
function hash(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(36);
}

/** Payload for the chart preview endpoint (processor format: normalized frame, editor fields removed). */
export interface ChartPreviewRequest { element: Record<string, unknown>; theme_config: Record<string, unknown> }

/**
 * Maps the deck to the engine scene. `texture` resolves an asset key (storage key or svg asset)
 * to a texture id; unresolved keys are reported so the caller can load them and rebuild.
 */
export function toEngineScene(deck: Deck, texture: (key: string) => number | undefined): { scene: EngineScene; missing: string[]; charts: Record<string, ChartPreviewRequest> } {
  const missing = new Set<string>();
  const charts: Record<string, ChartPreviewRequest> = {};
  const background = String(deck.theme.background_color ?? 'FFFFFF').replace('#', '');

  const map = (element: DeckElement, slideBackground: string): EngineElement => {
    const base = {
      id: element.id,
      x: element.frame.x, y: element.frame.y, w: element.frame.w, h: element.frame.h,
      rotation: element.style.rotation, opacity: element.style.opacity, z: element.style.z_index,
    };
    switch (element.type) {
      case 'text':
        return {
          ...base, kind: 'text', text: element.text, font_id: fontIdFor(element, deck.theme), size_pt: element.font_size,
          color: element.color, align: element.align, valign: element.valign, line_height: 1, margin: element.margin * EMU_PER_PT,
          ...(element.fill_color ? { fill: element.fill_color, fill_alpha: 1 - (element.fill_transparency ?? 0) / 100 } : {}),
          ...(element.border_color && element.border_width ? { stroke: element.border_color, stroke_width: element.border_width * EMU_PER_PT } : {}),
          corner_radius: element.corner_radius ?? 0,
        };
      case 'shape':
        return {
          ...base, kind: element.shape, fill: element.fill_color, fill_alpha: 1 - (element.fill_transparency ?? 0) / 100,
          ...(element.stroke_color && element.stroke_width ? { stroke: element.stroke_color, stroke_width: element.stroke_width * EMU_PER_PT } : {}),
          corner_radius: element.corner_radius ?? 0.15,
        };
      case 'image':
      case 'texture': {
        const id = texture(element.storage_key);
        if (id === undefined) { missing.add(element.storage_key); return { ...base, kind: 'placeholder', label: 'Carregando imagem…' }; }
        const fit = element.fit === 'contain' ? 'contain' : 'cover';
        return { ...base, kind: 'image', texture_id: id, fit, corner_radius: element.type === 'image' ? element.corner_radius ?? 0 : 0 };
      }
      case 'svg_asset': {
        const key = `svg:${element.asset_id}:${element.variant ?? 'duotone'}:${element.color ?? ''}:${element.secondary_color ?? ''}`;
        const id = texture(key);
        if (id === undefined) { missing.add(key); return { ...base, kind: 'placeholder', label: 'Ícone' }; }
        return { ...base, kind: 'image', texture_id: id, fit: 'contain' };
      }
      case 'chart': {
        const { frame, locked: _locked, user_edited: _edited, name: _name, ...rest } = element;
        const request: ChartPreviewRequest = {
          element: { ...rest, design: chartDesign(element.design, deck.theme), frame: { x: 0, y: 0, width: toUnit(frame.w, deck.size.w), height: toUnit(frame.h, deck.size.h) } },
          theme_config: { ...deck.theme, background_color: slideBackground, brand_palette: { ...(deck.theme.brand_palette as Record<string, unknown> ?? {}), background: slideBackground } },
        };
        const key = `chart:${hash(JSON.stringify(request))}`;
        const id = texture(key);
        if (id === undefined) { missing.add(key); charts[key] = request; return { ...base, kind: 'placeholder', label: 'Desenhando gráfico…' }; }
        return { ...base, kind: 'image', texture_id: id, fit: 'contain' };
      }
      default:
        return { ...base, kind: 'placeholder', label: PLACEHOLDER_LABELS[element.type] ?? 'Elemento' };
    }
  };

  const scene: EngineScene = {
    slide_w: deck.size.w,
    slide_h: deck.size.h,
    slides: deck.slides.map((slide) => ({ id: slide.id, background: slide.background_color ?? background, elements: slide.elements.map((element) => map(element, slide.background_color ?? background)) })),
  };
  return { scene, missing: [...missing], charts };
}
