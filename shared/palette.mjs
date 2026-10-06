// Shared by the dashboard preview and the deterministic n8n compositor.
export const paletteHex = (value, fallback) => {
  const cleaned = String(value ?? fallback).trim().replace(/^#/, '').toUpperCase();
  if (!/^[0-9A-F]{6}$/.test(cleaned)) throw new Error('Cor inválida: use seis caracteres hexadecimais.');
  return cleaned;
};
export const paletteLuminance = value => [0, 2, 4].map(i => parseInt(value.slice(i, i + 2), 16) / 255).reduce((sum, c, i) => sum + (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4) * [.2126, .7152, .0722][i], 0);
export const paletteContrast = (a, b) => {
  const x = paletteLuminance(a), y = paletteLuminance(b);
  return (Math.max(x, y) + .05) / (Math.min(x, y) + .05);
};
export function resolvePalette(theme = {}) {
  const supplied = theme.brand_palette ?? {};
  return {
    background: paletteHex(supplied.background ?? theme.background_color, 'F6EFE4'),
    ink: paletteHex(supplied.ink ?? theme.brand_ink_color, '382824'),
    primary: paletteHex(supplied.primary ?? theme.accent_color ?? theme.primary_color, '542A35'),
    secondary: paletteHex(supplied.secondary ?? theme.secondary_color, 'A96D58'),
  };
}
export function paletteText(background, palette, preferred = palette.ink) {
  const brand = Object.values(palette);
  // A legacy template's preferred color must never outrank the user's palette.
  const candidates = [...new Set([...(brand.includes(preferred) ? [preferred] : []), palette.ink, palette.background, palette.primary, palette.secondary])];
  const match = candidates.find(color => paletteContrast(color, background) >= 4.5);
  return match ?? (paletteContrast('000000', background) > paletteContrast('FFFFFF', background) ? '000000' : 'FFFFFF');
}
export function applyPalette(reference, palette) {
  const family = { ...reference, paper: palette.background, ink: paletteText(palette.background, palette), accent: palette.primary, support: palette.secondary };
  family.dark = palette.ink;
  if (paletteContrast(family.dark, family.paper) < 3) family.dark = paletteText(family.paper, palette);
  family.onDark = paletteText(family.dark, palette, palette.background);
  family.onAccent = paletteText(family.accent, palette, palette.background);
  family.onSupport = paletteText(family.support, palette, palette.ink);
  return family;
}
