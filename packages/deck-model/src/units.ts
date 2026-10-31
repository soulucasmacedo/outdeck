export const EMU_PER_INCH = 914400;
export const EMU_PER_PT = 12700;

export const SLIDE_SIZES = {
  '16:9': { w: 12192000, h: 6858000 },
  '4:3': { w: 9144000, h: 6858000 },
} as const;

export function slideSize(aspect: unknown) {
  return aspect === '4:3' ? { ...SLIDE_SIZES['4:3'] } : { ...SLIDE_SIZES['16:9'] };
}

/** Normalized (0..1) → EMU, rounded to whole EMU. */
export function toEmu(value: number, total: number): number {
  return Math.round(value * total);
}

/** EMU → normalized with 6 decimals, which is below 1/100 pt on a 16:9 slide. */
export function toUnit(value: number, total: number): number {
  return Math.round((value / total) * 1e6) / 1e6;
}

export const HEX_RE = /^[0-9A-Fa-f]{6}$/;

export function normalizeHex(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const hex = value.replace(/^#/, '');
  return HEX_RE.test(hex) ? hex.toUpperCase() : undefined;
}
