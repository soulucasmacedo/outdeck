export type BrandPalette = { background: string; ink: string; primary: string; secondary: string };
export type PaletteTheme = { brand_palette?: Partial<BrandPalette>; background_color?: string; brand_ink_color?: string; primary_color?: string; accent_color?: string; secondary_color?: string };
export function paletteHex(value: unknown, fallback?: string): string;
export function paletteLuminance(value: string): number;
export function paletteContrast(a: string, b: string): number;
export function resolvePalette(theme?: PaletteTheme): BrandPalette;
export function paletteText(background: string, palette: BrandPalette, preferred?: string): string;
export function applyPalette<T extends object>(reference: T, palette: BrandPalette): T & { paper: string; ink: string; accent: string; support: string; dark: string; onDark: string; onAccent: string; onSupport: string };
