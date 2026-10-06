import { typographyMetrics } from './font-metrics.mjs';
// Installed Google Fonts only. IDs are stable for future human curation.
export const typographyCatalog = [
  { id: 'anton', family: 'Anton', roles: ['display'], character: 'impacto editorial, títulos curtos e condensados', width: 'condensed', widthFactor: .48, weights: [400] },
  { id: 'barlow-condensed', family: 'Barlow Condensed', roles: ['display', 'heading'], character: 'editorial dinâmico, campanhas e apresentações de portfólio', width: 'condensed', widthFactor: .48, weights: [400, 700] },
  { id: 'dm-serif-display', family: 'DM Serif Display', roles: ['display', 'heading'], character: 'sofisticação, cultura, cuidado e histórias de marca', width: 'regular', widthFactor: .60, weights: [400] },
  { id: 'poppins', family: 'Poppins', roles: ['display', 'heading', 'body'], character: 'clareza acolhedora, serviços e marcas contemporâneas', width: 'regular', widthFactor: .58, weights: [400, 700] },
  { id: 'montserrat', family: 'Montserrat', roles: ['display', 'heading', 'body'], character: 'estrutura, autoridade, estratégia e comunicação institucional', width: 'regular', widthFactor: .60, weights: [400, 700] },
  { id: 'manrope', family: 'Manrope', roles: ['heading', 'body'], character: 'leitura limpa, tecnologia e sistemas de informação', width: 'regular', widthFactor: .56, weights: [400, 700] },
];

export function typographyFont(value) {
  const key = String(value ?? '').trim().toLowerCase();
  return typographyCatalog.find(font => font.id === key || font.family.toLowerCase() === key);
}

export function typographyWidthFactor(value) {
  return typographyFont(value)?.widthFactor ?? .60;
}

export function typographyTextWidth(value, family, points) {
  const metrics=typographyMetrics[typographyFont(family)?.id];
  if(!metrics)return String(value).length*typographyWidthFactor(family)*points;
  // Maximum across installed weights plus a small safety margin. Advance
  // widths omit kerning, making fitting conservative and reproducible.
  return Math.max(...metrics.map(font=>[...String(value)].reduce((sum,char)=>sum+(font.advances[char]??1),0)))*points*1.025;
}

export function resolveTypography(request = {}, reference = {}, brief = {}) {
  if (!request || typeof request !== 'object' || Array.isArray(request)) request = {};
  const context = [brief.audience, brief.tone, brief.objective, brief.visual_direction, brief.presentation_title].join(' ').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const care = /saude|medic|paciente|cuidado|beleza|luxo|cultura/.test(context);
  const executive = /executiv|gestor|instituc|financeir|investidor|corporativ/.test(context);
  const bold = /provocador|ousad|impacto|brutal|esport/.test(context);
  const compact = Boolean(reference.condensed);
  const fallbackDisplay = compact ? (bold ? 'Anton' : 'Barlow Condensed') : care ? 'DM Serif Display' : executive ? 'Montserrat' : 'Poppins';
  const fallbackBody = care ? 'Poppins' : executive ? 'Montserrat' : 'Manrope';
  const warnings = [];
  const choose = (value, role, fallback) => {
    const font = typographyFont(value);
    if (font?.roles.includes(role) && (role !== 'display' || !compact || font.width === 'condensed')) return font;
    if (value) warnings.push('Fonte de '+role+' indisponível ou incompatível: aplicada combinação contextual.');
    return typographyFont(fallback);
  };
  const display = choose(request.display, 'display', fallbackDisplay);
  let body = choose(request.body, 'body', fallbackBody);
  if (body.id === display.id) {
    body = typographyFont(display.id === 'manrope' ? 'Poppins' : 'Manrope');
    warnings.push('Display e texto receberam famílias distintas para preservar a hierarquia.');
  }
  const heading = choose(request.heading, 'heading', body.family);
  const ids = [...new Set([display.id, heading.id, body.id])];
  const supplied = Boolean(typographyFont(request.display) && typographyFont(request.body));
  const reason = supplied && !warnings.length && String(request.reason ?? '').trim()
    ? String(request.reason).trim().slice(0,600)
    : 'Títulos '+(compact ? 'condensados' : care ? 'com expressão editorial' : 'estruturados')+' e texto '+(care ? 'acolhedor' : executive ? 'institucional' : 'limpo')+', conforme público, tom e geometria da referência.';
  return { display: display.family, heading: heading.family, body: body.family, caption: body.family, font_ids: ids, reason, selected_by: supplied && !warnings.length ? 'agent' : 'contextual_fallback', warnings };
}
