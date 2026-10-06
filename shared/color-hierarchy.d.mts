import type { BrandPalette } from './palette.mjs';
export type ColorHierarchy = { strategy: 'restrained' | 'balanced' | 'expressive'; requested_strategy: string; reason: string; relationship: string; hue_distance: number; selected_by: string; roles: Record<string,string>; priority: string[]; primary_panels: boolean; support_panels: boolean; panel_area_limits: { primary: number; secondary: number }; full_bleed_roles: string[]; warnings: string[] };
export function paletteColorProfile(hex: string): { hue: number; saturation: number; lightness: number };
export function resolveColorHierarchy(palette: BrandPalette, request?: { strategy?: string; reason?: string }, brief?: Record<string,unknown>): ColorHierarchy;
export function applyColorHierarchy(slide: { background_color: string; elements: any[]; render_metadata?: { source_role?: string } }, palette: BrandPalette, hierarchy?: ColorHierarchy): { adjusted_surfaces: number; primary_panel_area: number; support_panel_area: number };
