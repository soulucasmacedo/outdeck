const input = $input.first().json;
const source = input.body ?? input;
const payload = source.payload ?? {};
const jobId = source.jobId ?? source.job_id;
const presentationId = source.presentationId ?? source.presentation_id;
if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(jobId ?? ''))) throw new Error('jobId inválido');
const prompt = String(payload.prompt ?? source.prompt ?? '').trim();
if (prompt.length < 10) throw new Error('Briefing muito curto. Informe objetivo, público e mensagem.');
const slideCount = Math.max(3, Math.min(20, Number(payload.slideCount ?? payload.slide_count ?? 8) || 8));
const themeConfig = payload.themeConfig ?? payload.theme_config ?? { visual_style: 'editorial_minimal' };
const styleDirections = {
  editorial_minimal: 'Base bege clara, texto marrom escuro, marsala em pontos de ênfase e acentos suaves em couro/caramelo. Respiro amplo e tipografia editorial.',
  executive_dark: 'Base marrom profunda, texto bege de alto contraste, marsala para hierarquia e detalhes em areia. Composição executiva sem excesso de ornamentos.',
  bold_future: 'Base bege quente, marsala como cor de impacto, marrom para leitura e terracota como acento. Formas fortes com equilíbrio e legibilidade.',
};
const assets = Array.isArray(payload.assets) ? payload.assets : Array.isArray(source.assets) ? source.assets : [];

const families = {"brand_mono":{"name":"01 · Branding monocromático","display":"Poppins","body":"Manrope","accentFont":"Poppins","paper":"F5F5F2","ink":"252525","accent":"646464","dark":"262626","condensed":false,"uppercase":true,"grid":"brand","texture":false,"radius":0},"portfolio_coral":{"name":"02 · Portfólio coral","display":"Montserrat","body":"Manrope","accentFont":"Montserrat","paper":"FAF9F7","ink":"27262A","accent":"EF4A46","dark":"27262A","condensed":false,"uppercase":true,"grid":"portfolio","texture":false,"radius":0.035},"power_lime":{"name":"03 · Power fitness","display":"Barlow Condensed","body":"Manrope","accentFont":"Barlow Condensed","paper":"080A08","ink":"F5F7EE","accent":"C5F41A","dark":"080A08","condensed":true,"uppercase":true,"grid":"power","texture":false,"radius":0.025},"resume_olive":{"name":"04 · Currículo editorial","display":"Barlow Condensed","body":"Manrope","accentFont":"Barlow Condensed","paper":"F1F0E5","ink":"20211D","accent":"8A8D56","dark":"242520","condensed":true,"uppercase":true,"grid":"resume","texture":true,"radius":0},"fashion_grid":{"name":"05 · Moda e grade editorial","display":"Montserrat","body":"Manrope","accentFont":"DM Serif Display","paper":"F8F4EA","ink":"282721","accent":"6C6558","dark":"292923","condensed":false,"uppercase":true,"grid":"fashion","texture":true,"radius":0},"campaign_cream":{"name":"06 · Campanha fotográfica","display":"Barlow Condensed","body":"Manrope","accentFont":"DM Serif Display","paper":"F6EFE4","ink":"28221E","accent":"542A35","dark":"382824","condensed":true,"uppercase":true,"grid":"campaign","texture":true,"radius":0.02},"pitch_orange":{"name":"07 · Pitch arquitetônico","display":"Montserrat","body":"Manrope","accentFont":"Montserrat","paper":"F9F7F5","ink":"252627","accent":"E9531C","dark":"28292A","condensed":false,"uppercase":true,"grid":"pitch","texture":false,"radius":0}};
const requested = String(themeConfig.design_family ?? payload.designFamily ?? '').trim();
const declared = /(?:estilo|style|referencia|referência)\s*[:=]\s*(brand_mono|portfolio_coral|power_lime|resume_olive|fashion_grid|campaign_cream|pitch_orange)/i.exec(prompt)?.[1];
const familyId = requested || declared || 'campaign_cream';
if (!families[familyId]) throw new Error('Família de referência desconhecida: ' + familyId);
const family = { ...families[familyId] };
// A custom brand palette can be explicitly enabled, otherwise keep the selected reference palette.
if (themeConfig.preserve_brand_palette === true) {
  const validHex=v=>/^[0-9a-f]{6}$/i.test(String(v??'').replace(/^#/,''));
  if(validHex(themeConfig.background_color))family.paper=themeConfig.background_color.replace(/^#/,'');
  if(validHex(themeConfig.primary_color))family.accent=themeConfig.primary_color.replace(/^#/,'');
}
const referenceTheme = { ...themeConfig, aspect_ratio: '16:9', design_family:familyId,
  font_display:family.display,font_header:family.body,font_body:family.body,
  background_color:family.paper,primary_color:family.accent,secondary_color:family.ink,
  accent_color:family.accent,visual_style:'editorial_minimal' };

return [{ json: {
  job_id: String(jobId), presentation_id: presentationId ? String(presentationId) : null,
  presentation_title: String(payload.title ?? prompt.slice(0, 120)),
  slide_count: slideCount, prompt,
  language: String(payload.language ?? 'pt-BR'),
  audience: String(payload.audience ?? 'geral'),
  objective: String(payload.objective ?? 'Comunicar a ideia com clareza'),
  key_message: String(payload.keyMessage ?? payload.key_message ?? ''),
  source_material: String(payload.sourceMaterial ?? payload.source_material ?? ''),
  call_to_action: String(payload.callToAction ?? payload.call_to_action ?? ''),
  tone: String(payload.tone ?? 'Claro e confiante'),
  visual_direction: String(payload.visualDirection ?? payload.visual_direction ?? ''),
  design_contract: String(payload.designContract ?? payload.design_contract ?? ''),
  assets,
  theme_config: referenceTheme,
  design_family:familyId, reference_family:family,
  style_direction: styleDirections[themeConfig.visual_style] ?? styleDirections.editorial_minimal
} }];