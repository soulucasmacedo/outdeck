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
  theme_config: themeConfig,
  style_direction: styleDirections[themeConfig.visual_style] ?? styleDirections.editorial_minimal
} }];