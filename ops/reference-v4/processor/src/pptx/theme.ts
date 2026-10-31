import { ThemeConfig } from '../schemas/render.schema';

export type VisualStyle = 'editorial_minimal' | 'executive_dark' | 'bold_future';

export interface NormalizedTheme {
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  backgroundColor: string;
  textColor: string;
  mutedColor: string;
  surfaceColor: string;
  borderColor: string;
  fontDisplay: string;
  fontHeader: string;
  fontBody: string;
  aspectRatio: '16:9' | '4:3';
  visualStyle: VisualStyle;
  width: number;
  height: number;
  isDark: boolean;
  /** Original theme_config (brand palette, family) for renderers that need more than the normalized colors. */
  raw?: Record<string, unknown>;
}

const GOOGLE_FONT_FAMILIES = new Set<string>((require('../../assets/fonts/catalog.json').families as {family:string}[]).map(font => font.family));
const palettes: Record<VisualStyle, Omit<NormalizedTheme, 'fontDisplay' | 'fontHeader' | 'fontBody' | 'aspectRatio' | 'visualStyle' | 'width' | 'height'>> = {
  editorial_minimal: {
    primaryColor: '3A2726',
    secondaryColor: '7A3444',
    accentColor: 'C49A78',
    backgroundColor: 'F4EDE2',
    textColor: '382824',
    mutedColor: '796A62',
    surfaceColor: 'FFFCF7',
    borderColor: 'E3D5C9',
    isDark: false,
  },
  executive_dark: {
    primaryColor: '2A1C1B',
    secondaryColor: 'A65362',
    accentColor: 'D3B18F',
    backgroundColor: '2A1C1B',
    textColor: 'F7F0E7',
    mutedColor: 'C7B6A8',
    surfaceColor: '3B2927',
    borderColor: '5B403C',
    isDark: true,
  },
  bold_future: {
    primaryColor: '542A35',
    secondaryColor: '8D4352',
    accentColor: 'A96D58',
    backgroundColor: 'EFE3D4',
    textColor: '30211F',
    mutedColor: '715D56',
    surfaceColor: 'FBF6EE',
    borderColor: 'DCC7B6',
    isDark: false,
  },
};

function cleanHex(color: string, defaultColor: string): string {
  if (!color) return defaultColor;
  const cleaned = color.replace(/^#/, '').trim();
  return /^[0-9A-Fa-f]{6}$/.test(cleaned) ? cleaned.toUpperCase() : defaultColor;
}

export function curatedFont(value: string | undefined, fallback: string): string {
  const requested = String(value ?? '').trim();
  return GOOGLE_FONT_FAMILIES.has(requested) ? requested : fallback;
}

export function normalizeTheme(config?: Partial<ThemeConfig>): NormalizedTheme {
  const visualStyle = config?.visual_style || 'editorial_minimal';
  const palette = palettes[visualStyle];
  const aspectRatio = config?.aspect_ratio === '4:3' ? '4:3' : '16:9';
  return {
    ...palette,
    primaryColor: cleanHex(config?.primary_color || palette.primaryColor, palette.primaryColor),
    secondaryColor: cleanHex(config?.secondary_color || palette.secondaryColor, palette.secondaryColor),
    accentColor: cleanHex(config?.accent_color || palette.accentColor, palette.accentColor),
    backgroundColor: cleanHex(config?.background_color || palette.backgroundColor, palette.backgroundColor),
    fontDisplay: curatedFont(config?.font_display, 'Anton'),
    fontHeader: curatedFont(config?.font_header, 'Manrope'),
    fontBody: curatedFont(config?.font_body, 'Manrope'),
    aspectRatio,
    visualStyle,
    width: aspectRatio === '4:3' ? 10 : 13.333,
    height: 7.5,
    raw: (config ?? {}) as Record<string, unknown>,
  };
}
