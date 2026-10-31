import { DECK_SCHEMA, Deck, DeckElement, Frame, Slide } from './types';
import { chartDesign } from './families';
import { normalizeHex, slideSize, toEmu, toUnit } from './units';

type Json = Record<string, any>;

let idCounter = 0;
/** Short unique id for new slides/elements (time + counter + random, base36). */
export function newId(prefix: string): string {
  idCounter = (idCounter + 1) % 1296;
  return `${prefix}-${Date.now().toString(36)}${idCounter.toString(36).padStart(2, '0')}${Math.random().toString(36).slice(2, 6)}`;
}

/** Drops undefined keys so the deck survives a JSON/JSONB round trip unchanged. */
function compact<T extends Record<string, any>>(value: T): T {
  for (const key of Object.keys(value)) if (value[key] === undefined) delete value[key];
  return value;
}

function frameFromUnit(frame: Json | undefined, size: Deck['size']): Frame {
  const f = frame ?? {};
  return {
    x: toEmu(Number(f.x) || 0, size.w),
    y: toEmu(Number(f.y) || 0, size.h),
    w: Math.max(1, toEmu(Number(f.width) || 0, size.w)),
    h: Math.max(1, toEmu(Number(f.height) || 0, size.h)),
  };
}

/** Clamps a frame inside the slide, keeping at least 1 EMU of size. */
export function clampFrame(frame: Frame, size: Deck['size']): Frame {
  const x = Math.min(Math.max(0, Math.round(frame.x)), size.w - 1);
  const y = Math.min(Math.max(0, Math.round(frame.y)), size.h - 1);
  return {
    x, y,
    w: Math.max(1, Math.min(Math.round(frame.w), size.w - x)),
    h: Math.max(1, Math.min(Math.round(frame.h), size.h - y)),
  };
}

function migrateElement(raw: Json, size: Deck['size'], usedIds: Set<string>): DeckElement {
  const { frame, style, ...rest } = raw;
  let id = String(rest.id || newId('el'));
  while (usedIds.has(id)) id = `${id}-2`;
  usedIds.add(id);
  return {
    ...rest,
    id,
    frame: frameFromUnit(frame, size),
    style: {
      z_index: Number(style?.z_index) || 0,
      rotation: Number(style?.rotation) || 0,
      opacity: style?.opacity === undefined ? 1 : Number(style.opacity),
      ...(style?.shadow ? { shadow: style.shadow } : {}),
    },
  } as DeckElement;
}

/**
 * Builds a v2 deck from a revision snapshot (reference-v4/v5 `presentation_spec`) or returns the
 * embedded v2 deck when the snapshot was saved by the editor.
 */
export function deckFromSnapshot(snapshot: Json): Deck {
  if (snapshot?.deck?.schema === DECK_SCHEMA) return snapshot.deck as Deck;
  const theme: Json = snapshot?.theme_config ?? {};
  const spec: Json = snapshot?.presentation_spec ?? snapshot ?? {};
  const size = slideSize(theme.aspect_ratio);
  const slides: Slide[] = (Array.isArray(spec.slides) ? spec.slides : []).map((raw: Json, index: number) => {
    const used = new Set<string>();
    return compact({
      id: `slide-${index + 1}`,
      layout_type: String(raw.layout_type || 'freeform'),
      title: String(raw.title ?? ''),
      subtitle: raw.subtitle ? String(raw.subtitle) : undefined,
      background_color: normalizeHex(raw.background_color),
      elements: (Array.isArray(raw.elements) ? raw.elements : []).map((element: Json) => migrateElement(element, size, used)),
      speaker_notes: String(raw.speaker_notes ?? ''),
      structured_content: raw.structured_content,
      asset_mappings: raw.asset_mappings,
      render_metadata: raw.render_metadata,
    });
  });
  return compact({
    schema: DECK_SCHEMA,
    title: String(spec.presentation?.title || snapshot?.title || 'Apresentação'),
    size,
    theme,
    design_direction: snapshot?.design_direction,
    design_audit: snapshot?.design_audit,
    source_version: snapshot?.version ? String(snapshot.version) : undefined,
    slides,
  });
}

/** Converts v2 slides to the processor's render payload (normalized frames, editor-only fields removed). */
export function renderSlides(deck: Deck): Json[] {
  return deck.slides.map((slide, index) => ({
    slide_index: index,
    layout_type: slide.layout_type,
    title: slide.title,
    subtitle: slide.subtitle ?? '',
    ...(slide.background_color ? { background_color: slide.background_color } : {}),
    elements: slide.elements.map((element) => {
      const { frame, locked: _locked, user_edited: _edited, name: _name, ...rest } = element;
      const f = clampFrame(frame, deck.size);
      return {
        ...rest,
        ...(element.type === 'chart' ? { design: chartDesign(element.design, deck.theme) } : {}),
        frame: { x: toUnit(f.x, deck.size.w), y: toUnit(f.y, deck.size.h), width: toUnit(f.w, deck.size.w), height: toUnit(f.h, deck.size.h) },
      };
    }),
    structured_content: slide.structured_content ?? {},
    speaker_notes: slide.speaker_notes ?? '',
    asset_mappings: slide.asset_mappings ?? [],
  }));
}

export function renderRequest(deck: Deck, jobId: string): Json {
  return {
    job_id: jobId,
    presentation_title: deck.title.slice(0, 255) || 'Apresentação',
    theme_config: deck.theme,
    slides: renderSlides(deck),
  };
}

/** Revision snapshot written by the editor: legacy readers keep working, the v2 deck rides along. */
export function snapshotFromDeck(deck: Deck): Json {
  return {
    version: 'deck-v2',
    theme_config: deck.theme,
    design_direction: deck.design_direction,
    design_audit: deck.design_audit,
    presentation_spec: { presentation: { title: deck.title }, slides: renderSlides(deck) },
    deck,
  };
}
