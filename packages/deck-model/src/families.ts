/**
 * Purpose guide for the 10 reference families (visual tokens live in ops/reference-v5/families.json).
 * The agent uses it to pick a family for the briefing instead of guessing from the family name.
 */
export interface FamilyGuide {
  id: string;
  name: string;
  look: string;
  best_for: string[];
  avoid_for: string[];
  data: 'forte' | 'boa' | 'leve';
  energy: 'sóbria' | 'equilibrada' | 'alta';
  chart_design: 'editorial' | 'bold' | 'minimal';
}

export const FAMILY_GUIDE: FamilyGuide[] = [
  {
    id: 'brand_mono', name: 'Branding monocromático', look: 'Monocromático, títulos em caixa alta, alternância de fundos claro/escuro, fotos em P&B.',
    best_for: ['institucional', 'relatório executivo sóbrio', 'proposta B2B', 'rebranding', 'jurídico/consultoria'],
    avoid_for: ['campanha vibrante', 'público jovem', 'lançamento de produto colorido'], data: 'boa', energy: 'sóbria', chart_design: 'minimal',
  },
  {
    id: 'portfolio_coral', name: 'Portfólio coral', look: 'Fundo claro, acento coral, composição assimétrica e fotos com cantos suaves.',
    best_for: ['agência e serviços criativos', 'cases de clientes', 'proposta comercial criativa', 'apresentação de produto a clientes'],
    avoid_for: ['diretoria conservadora', 'relatório financeiro denso'], data: 'boa', energy: 'equilibrada', chart_design: 'editorial',
  },
  {
    id: 'power_lime', name: 'Power fitness', look: 'Fundo quase preto, verde-limão neon, títulos condensados enormes e fotos de alto contraste.',
    best_for: ['lançamento de produto', 'esporte e performance', 'tecnologia', 'kickoff de vendas', 'evento de alta energia'],
    avoid_for: ['saúde e clínica', 'finanças conservadoras', 'conteúdo sensível'], data: 'forte', energy: 'alta', chart_design: 'bold',
  },
  {
    id: 'resume_olive', name: 'Currículo editorial', look: 'Papel texturizado oliva, grandes títulos condensados e colunas editoriais.',
    best_for: ['relatório narrativo', 'proposta consultiva', 'treinamento', 'perfil profissional', 'conteúdo educacional'],
    avoid_for: ['dashboard com muitos números', 'lançamento vibrante'], data: 'boa', energy: 'sóbria', chart_design: 'editorial',
  },
  {
    id: 'fashion_grid', name: 'Moda e grade editorial', look: 'Grade com divisores finos, detalhes serifados, ritmo de revista.',
    best_for: ['moda e beleza', 'estética e luxo', 'lifestyle', 'lookbook', 'clínica estética premium'],
    avoid_for: ['relatório com muitos gráficos', 'tecnologia B2B'], data: 'leve', energy: 'equilibrada', chart_design: 'minimal',
  },
  {
    id: 'campaign_cream', name: 'Campanha fotográfica', look: 'Fotografia ampla, creme e marsala, ritmo editorial de campanha.',
    best_for: ['marketing e campanha', 'lançamento de marca', 'comunicação institucional emocional', 'saúde e bem-estar'],
    avoid_for: ['relatório técnico denso'], data: 'boa', energy: 'equilibrada', chart_design: 'editorial',
  },
  {
    id: 'pitch_orange', name: 'Pitch arquitetônico', look: 'Fundo claro, laranja intenso, fotografia arquitetônica e cantos cortados.',
    best_for: ['pitch para investidores', 'startup', 'plano de negócios', 'estratégia', 'imobiliário e arquitetura'],
    avoid_for: ['conteúdo sensível de saúde'], data: 'forte', energy: 'alta', chart_design: 'bold',
  },
  {
    id: 'brutal_editorial', name: 'Editorial tipográfico', look: 'Títulos condensados gigantes, papel amarelo e vermelho, painéis retos.',
    best_for: ['manifesto', 'cultura e eventos', 'keynote de opinião', 'campanha ousada'],
    avoid_for: ['diretoria conservadora', 'saúde', 'relatório financeiro'], data: 'leve', energy: 'alta', chart_design: 'bold',
  },
  {
    id: 'creator_portfolio', name: 'Portfólio de criador', look: 'Fundo areia, índigo, fundos alternados e etapas em cápsulas arredondadas.',
    best_for: ['criador de conteúdo', 'curso e workshop', 'onboarding', 'processo passo a passo'],
    avoid_for: ['relatório executivo formal'], data: 'boa', energy: 'equilibrada', chart_design: 'editorial',
  },
  {
    id: 'rounded_brand', name: 'Marca em blocos arredondados', look: 'Cartões grandes arredondados em grade (bento), amarelo vivo, números em destaque.',
    best_for: ['resultados trimestrais', 'dashboard de indicadores', 'produto digital e SaaS', 'apresentação de métricas', 'startup amigável'],
    avoid_for: ['luxo', 'tom solene'], data: 'forte', energy: 'alta', chart_design: 'bold',
  },
];

export const FAMILY_IDS = new Set(FAMILY_GUIDE.map((family) => family.id));

export function familyGuide(id: unknown): FamilyGuide | undefined {
  return FAMILY_GUIDE.find((family) => family.id === id);
}

export function chartDesign(design: unknown, theme: Record<string, unknown>): FamilyGuide['chart_design'] {
  if (design === 'editorial' || design === 'bold' || design === 'minimal') return design;
  return familyGuide(theme.design_family ?? theme.resolved_design_family)?.chart_design ?? 'editorial';
}
