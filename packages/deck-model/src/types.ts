/**
 * OutDeck document model v2.
 *
 * Element payloads keep the processor's field names (render.schema.ts) so that export stays a
 * mechanical conversion; v2 adds integer EMU geometry, stable slide ids and editing flags.
 */

export const DECK_SCHEMA = 'outdeck.deck/2' as const;

export type Hex = string; // 6-digit hex without '#'

/** Geometry in EMU relative to the slide's top-left corner. */
export interface Frame { x: number; y: number; w: number; h: number }

export interface ElementStyle {
  z_index: number;
  rotation: number;
  opacity: number;
  shadow?: { color: Hex; blur: number; offset: number; angle: number; opacity: number };
}

interface BaseElement {
  id: string;
  frame: Frame;
  style: ElementStyle;
  /** Locked elements cannot be changed by the agent nor moved on the canvas. */
  locked?: boolean;
  /** Set when a person changed the element by hand; the agent must preserve it unless asked. */
  user_edited?: boolean;
  name?: string;
}

export interface TextElement extends BaseElement {
  type: 'text';
  text: string;
  font_role?: 'display' | 'heading' | 'body' | 'caption';
  font_face?: string;
  font_size: number;
  color: Hex;
  bold: boolean;
  italic: boolean;
  align: 'left' | 'center' | 'right' | 'justify';
  valign: 'top' | 'middle' | 'bottom';
  margin: number;
  fill_color?: Hex;
  fill_transparency?: number;
  corner_radius?: number;
  border_color?: Hex;
  border_width?: number;
}

export interface ShapeElement extends BaseElement {
  type: 'shape';
  shape: 'rect' | 'round_rect' | 'ellipse' | 'line' | 'cut_rect';
  fill_color: Hex;
  fill_transparency?: number;
  stroke_color?: Hex;
  stroke_width?: number;
  corner_radius?: number;
}

export interface SvgAssetElement extends BaseElement {
  type: 'svg_asset';
  asset_id: string;
  variant?: string;
  color?: Hex;
  secondary_color?: Hex;
  alt_text?: string;
  flip_horizontal?: boolean;
}

export interface ImageElement extends BaseElement {
  type: 'image';
  storage_key: string;
  fit?: 'cover' | 'contain';
  treatment?: 'original' | 'grayscale';
  corner_radius?: number;
  alt_text?: string;
  asset_source?: 'upload' | 'pexels' | 'cloudinary';
  photographer?: string;
  photographer_url?: string;
  source_url?: string;
}

export interface TextureElement extends BaseElement {
  type: 'texture';
  storage_key: string;
  fit?: 'tile' | 'cover' | 'contain';
  tile_width_in?: number;
  alt_text?: string;
}

/** Data visuals keep their processor payload untouched; the canvas shows them as placeholders for now. */
export interface DataVisualElement extends BaseElement {
  type: 'chart' | 'd3_visual' | 'three_scene';
  [key: string]: unknown;
}

export type DeckElement = TextElement | ShapeElement | SvgAssetElement | ImageElement | TextureElement | DataVisualElement;
export type ElementType = DeckElement['type'];

export interface Slide {
  id: string;
  name?: string;
  layout_type: string;
  title: string;
  subtitle?: string;
  background_color?: Hex;
  elements: DeckElement[];
  speaker_notes: string;
  structured_content?: Record<string, unknown>;
  asset_mappings?: Array<{ placeholder_id: string; storage_key: string }>;
  render_metadata?: Record<string, unknown>;
  locked?: boolean;
}

export interface Deck {
  schema: typeof DECK_SCHEMA;
  title: string;
  size: { w: number; h: number };
  theme: Record<string, unknown>;
  design_direction?: Record<string, unknown>;
  design_audit?: Record<string, unknown>;
  source_version?: string;
  slides: Slide[];
}
