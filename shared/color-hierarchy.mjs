import { paletteContrast, paletteText } from './palette.mjs';

export function paletteColorProfile(hex) {
  const [r,g,b]=[0,2,4].map(i=>parseInt(hex.slice(i,i+2),16)/255),max=Math.max(r,g,b),min=Math.min(r,g,b),delta=max-min,lightness=(max+min)/2;
  const saturation=delta===0?0:delta/(1-Math.abs(2*lightness-1));
  let hue=delta===0?0:max===r?((g-b)/delta)%6:max===g?(b-r)/delta+2:(r-g)/delta+4;
  hue=(hue*60+360)%360;
  return { hue, saturation, lightness };
}

export function resolveColorHierarchy(palette, request = {}, brief = {}) {
  if (!request || typeof request !== 'object' || Array.isArray(request)) request = {};
  const context = [brief.tone, brief.visual_direction, brief.objective].join(' ').toLowerCase();
  const primaryContrast = paletteContrast(palette.primary, palette.background);
  const supportContrast = paletteContrast(palette.secondary, palette.background);
  const separation = paletteContrast(palette.primary, palette.secondary);
  const mainProfile=paletteColorProfile(palette.primary),supportProfile=paletteColorProfile(palette.secondary);
  const hueDistance=Math.min(Math.abs(mainProfile.hue-supportProfile.hue),360-Math.abs(mainProfile.hue-supportProfile.hue));
  const relationship=Math.min(mainProfile.saturation,supportProfile.saturation)<.14?'neutral_support':hueDistance<=35?'analogous':hueDistance>=150?'complementary':'contrasting';
  const competing=mainProfile.saturation>.65&&supportProfile.saturation>.65&&hueDistance>85;
  const lowSeparation = primaryContrast < 1.8 || separation < 1.25;
  const proposed = ['restrained','balanced','expressive'].includes(request.strategy) ? request.strategy : /ousad|provoc|impact|esport/.test(context) ? 'expressive' : 'balanced';
  const strategy = lowSeparation ? 'restrained' : competing && proposed==='expressive' ? 'balanced' : proposed;
  const limits = { restrained: [.12,.04], balanced: [.28,.09], expressive: [.40,.14] }[strategy];
  const dark = paletteContrast(palette.ink,palette.background) >= 3 ? palette.ink : paletteText(palette.background,palette);
  const warnings = [];
  if (lowSeparation) warnings.push('Cores próximas: destaque concentrado e apoio discreto para preservar a hierarquia.');
  if (competing) warnings.push('Duas cores intensas: a secundária ocupa áreas menores para apoiar a principal.');
  if (paletteContrast(palette.ink,palette.background) < 4.5) warnings.push('Texto precisa de outra cor disponível com maior contraste.');
  const reason = String(request.reason ?? '').trim().slice(0,600);
  return {
    strategy, requested_strategy: proposed, reason: reason || 'Fundo sustenta a leitura; tinta organiza o contraste; a cor principal marca mensagens decisivas e a secundária apoia divisões e detalhes.',
    relationship, hue_distance: hueDistance, selected_by: request.strategy===strategy?'agent':'palette_and_briefing',
    roles: { surface: palette.background, ink: paletteText(palette.background,palette), emphasis: palette.primary, support: palette.secondary, inverted_surface: dark },
    priority: ['surface','ink','emphasis','support'],
    primary_panels: primaryContrast >= 1.8,
    support_panels: supportContrast >= 1.8 && separation >= 1.25,
    panel_area_limits: { primary: limits[0], secondary: Math.min(limits[1],competing ? .06 : relationship==='complementary' ? .07 : limits[1]) },
    full_bleed_roles: strategy === 'expressive' && primaryContrast >= 3 ? ['cover','manifesto','closing','image_story'] : [],
    warnings,
  };
}

// Conservative area budget for solid color panels, not an estimate of visible
// pixels. Text, photographs, transparency and thin rules retain their roles.
export function applyColorHierarchy(slide, palette, hierarchy) {
  if (!hierarchy) return { adjusted_surfaces: 0, primary_panel_area: 0, support_panel_area: 0 };
  let adjusted = 0, primaryArea = 0, supportArea = 0;
  const role = slide.render_metadata?.source_role ?? 'editorial_split';
  if (slide.background_color === palette.primary && !hierarchy.full_bleed_roles.includes(role) && palette.primary !== palette.background) {
    slide.background_color = palette.background; adjusted++;
  }
  const groups=new Map();
  for (const element of slide.elements) {
    if (element.type !== 'shape' || (element.fill_transparency ?? 0) > 15 || (element.style?.opacity ?? 1) < .85) continue;
    const area = element.frame.width * element.frame.height;
    if (area < .008) continue;
    const primary = element.fill_color === palette.primary && palette.primary !== palette.background && palette.primary !== palette.ink;
    const support = !primary && element.fill_color === palette.secondary && palette.secondary !== palette.background && palette.secondary !== palette.ink;
    if (!primary && !support) continue;
    // Repeated stages and cards have equal meaning. Keep their treatment
    // together instead of making early items look selected or completed.
    const key=(primary?'primary':'secondary')+':'+element.id.replace(/\d+$/,'*');
    if(!groups.has(key))groups.set(key,{primary,area:0,elements:[]});
    const group=groups.get(key);group.area+=area;group.elements.push(element);
  }
  for(const {primary,area,elements} of groups.values()) {
    const used = primary ? primaryArea : supportArea;
    const limit = hierarchy.panel_area_limits[primary ? 'primary' : 'secondary'];
    const allowed = primary ? hierarchy.primary_panels : hierarchy.support_panels;
    if (allowed && used + area <= limit + .00001) {
      if (primary) primaryArea += area; else supportArea += area;
      continue;
    }
    for(const element of elements){
      const original = element.fill_color;
      element.fill_color = palette.background;
      element.stroke_color = paletteContrast(original,palette.background) >= 3 ? original : paletteText(palette.background,palette);
      element.stroke_width = Math.max(.6, element.stroke_width ?? 0);
      adjusted++;
    }
  }
  return { adjusted_surfaces: adjusted, primary_panel_area: primaryArea, support_panel_area: supportArea };
}
