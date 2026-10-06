import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const assetRoot = path.join(root, 'pptx-studio/apps/processor/assets/flowbite/3d');
const outputPath = path.join(root, 'api/src/services/flowbite-illustrations.json');

const summaries = {
  'employees-working-charts': ['Profissionais analisam gráficos em equipe; ideal para métricas, resultados, estratégia e planejamento.', ['equipe', 'colaboração', 'dados', 'métricas', 'resultados', 'marketing']],
  'employees-working-office': ['Equipe colaborando em um escritório; ideal para processos, organização e cultura de trabalho.', ['equipe', 'colaboração', 'escritório', 'processo', 'negócios']],
  'group-brainstorming': ['Equipe desenvolve ideias em conjunto; ideal para criatividade, inovação e planejamento.', ['equipe', 'criatividade', 'ideias', 'inovação', 'brainstorming']],
  'man-working-programs': ['Pessoa trabalha com programas no computador; ideal para software, tecnologia e automação.', ['tecnologia', 'software', 'computador', 'automação', 'desenvolvimento']],
  'woman-working-servers': ['Profissional administra servidores; ideal para infraestrutura, confiabilidade e tecnologia.', ['tecnologia', 'servidores', 'infraestrutura', 'segurança', 'operações']],
  'woman-laptop-chart': ['Profissional consulta indicadores no notebook; ideal para análise, marketing e crescimento.', ['dados', 'indicadores', 'análise', 'marketing', 'crescimento']],
  'smartphone-charts': ['Painéis de dados em um celular; ideal para métricas, análise e acompanhamento de resultados.', ['celular', 'dados', 'métricas', 'análise', 'resultados']],
  'smartphone-application-features': ['Aplicativo móvel com recursos em destaque; ideal para produto digital e experiência do cliente.', ['celular', 'aplicativo', 'produto', 'tecnologia', 'cliente']],
  'woman-laptop-chatting': ['Pessoa participa de uma conversa online pelo notebook; ideal para comunicação e atendimento.', ['comunicação', 'reunião', 'atendimento', 'cliente', 'equipe']],
  'people-connecting': ['Pessoas conectadas por uma rede; ideal para colaboração, parcerias e comunidades.', ['rede', 'conexões', 'parceria', 'colaboração', 'comunidade']],
  'man-review-stars': ['Pessoa avalia uma experiência com estrelas; ideal para feedback, qualidade e satisfação.', ['feedback', 'avaliação', 'qualidade', 'cliente', 'satisfação']],
  'woman-tutoring-classroom': ['Professora orienta uma turma; ideal para treinamento, educação e aprendizagem.', ['educação', 'treinamento', 'aprendizagem', 'ensino', 'equipe']],
  'man-drawing': ['Pessoa desenha em uma prancheta; ideal para design, criação e produção visual.', ['design', 'criação', 'criatividade', 'ilustração', 'conteúdo']],
  'woman-rocket-flying': ['Pessoa acompanha um foguete em lançamento; ideal para inovação, novos projetos e crescimento.', ['inovação', 'projeto', 'lançamento', 'crescimento', 'startup']],
  'woman-cyber-security': ['Profissional trabalha com cibersegurança; ideal para privacidade, proteção e tecnologia.', ['segurança', 'privacidade', 'cibersegurança', 'tecnologia', 'proteção']],
  'password-lock-key': ['Cadeado, chave e senha; ideal para segurança digital, controle de acesso e privacidade.', ['segurança', 'senha', 'acesso', 'privacidade', 'proteção']],
  'authentication-form-fields': ['Campos de autenticação em uma tela; ideal para cadastro, login e experiência digital.', ['autenticação', 'cadastro', 'login', 'formulário', 'produto digital']],
  'document-folders': ['Documentos organizados em pastas; ideal para arquivos, conteúdo e gestão da informação.', ['documentos', 'arquivos', 'organização', 'conteúdo', 'processo']],
  'credit-card-payment-receipt': ['Pagamento com cartão acompanhado de recibo; ideal para cobrança e comércio.', ['pagamento', 'cartão', 'recibo', 'finanças', 'comércio']],
  'wallet-money': ['Carteira com dinheiro; ideal para orçamento, finanças e planejamento financeiro.', ['dinheiro', 'finanças', 'orçamento', 'planejamento']],
  'woman-exchanging-money': ['Pessoa realiza uma troca financeira; ideal para pagamentos, câmbio e transações.', ['dinheiro', 'pagamento', 'transação', 'finanças']],
  'woman-shopping-cart': ['Pessoa escolhe produtos em um carrinho; ideal para e-commerce e jornada de compra.', ['e-commerce', 'compras', 'cliente', 'comércio', 'conversão']],
  'woman-shopping-online': ['Pessoa compra pela internet; ideal para comércio digital e experiência de compra.', ['e-commerce', 'compras', 'cliente', 'comércio', 'produto digital']],
  'woman-shopping-discount': ['Pessoa encontra uma oferta; ideal para campanhas, descontos e varejo.', ['oferta', 'desconto', 'campanha', 'varejo', 'marketing']],
  'woman-shopping-window': ['Pessoa observa produtos em uma vitrine; ideal para varejo e descoberta de produtos.', ['varejo', 'produto', 'cliente', 'descoberta', 'comércio']],
  'store-discount-open': ['Loja aberta com oferta em destaque; ideal para promoção, campanha e comércio.', ['loja', 'promoção', 'desconto', 'campanha', 'comércio']],
  'balloon-package-flying': ['Pacote segue em direção ao destino; ideal para entrega, logística e operação.', ['entrega', 'pacote', 'logística', 'operação', 'serviço']],
  'man-adjusting-settings': ['Pessoa ajusta controles de configuração; ideal para otimização e gestão de sistemas.', ['configuração', 'ajuste', 'otimização', 'sistema', 'processo']],
  'man-repairing': ['Pessoa faz um reparo técnico; ideal para manutenção e resolução de problemas.', ['manutenção', 'reparo', 'suporte', 'solução de problemas']],
  'man-car-service-repairing': ['Profissional conserta um veículo; ideal para manutenção e serviços.', ['manutenção', 'reparo', 'serviço', 'operação']],
  'man-clock-shopping-charts': ['Pessoa acompanha tempo e gráficos de compra; ideal para gestão e análise comercial.', ['tempo', 'dados', 'e-commerce', 'análise', 'comércio']],
  'woman-mindfulness-yoga': ['Pessoa pratica meditação e yoga; ideal para bem-estar e equilíbrio.', ['bem-estar', 'saúde', 'equilíbrio', 'pausa']],
  'woman-reading-paper-receipt': ['Pessoa lê um recibo; ideal para prestação de contas e controle financeiro.', ['recibo', 'finanças', 'controle', 'documento']],
};

const termMap = {
  employees: ['equipe', 'colaboradores'], working: ['trabalho', 'operação'], charts: ['gráficos', 'dados', 'métricas'], office: ['escritório', 'negócios'],
  brainstorming: ['criatividade', 'ideias', 'inovação'], woman: ['pessoa', 'profissional'], man: ['pessoa', 'profissional'], laptop: ['notebook', 'computador', 'tecnologia'],
  smartphone: ['celular', 'mobile'], servers: ['servidores', 'infraestrutura'], shopping: ['compras', 'varejo'], payment: ['pagamento', 'finanças'],
  credit: ['crédito', 'finanças'], card: ['cartão'], money: ['dinheiro', 'finanças'], review: ['avaliação', 'feedback'], stars: ['avaliação', 'qualidade'],
  rocket: ['lançamento', 'inovação'], password: ['senha', 'segurança'], security: ['segurança', 'proteção'], authentication: ['login', 'cadastro'],
  document: ['documentos', 'arquivos'], folders: ['organização', 'arquivos'], connecting: ['rede', 'parcerias'], package: ['entrega', 'logística'],
  classroom: ['educação', 'treinamento'], drawing: ['design', 'criação'], chatting: ['comunicação', 'atendimento'], discount: ['oferta', 'promoção'],
};

function categoryFor(slug) {
  if (/chart|crypto|credit|wallet|money|receipt/.test(slug)) return 'business analytics and finance';
  if (/employee|office|brainstorm|connecting|chatting|tutoring/.test(slug)) return 'workplace and collaboration';
  if (/server|security|password|authentication|program|smartphone|laptop|vr/.test(slug)) return 'technology and digital products';
  if (/shopping|store|discount|package|payment/.test(slug)) return 'commerce and customer experience';
  if (/rocket|drawing|balloon/.test(slug)) return 'creativity and innovation';
  if (/yoga|fitness|cooking|dancing|earth/.test(slug)) return 'lifestyle and wellbeing';
  if (/404|error|question/.test(slug)) return 'product states and support';
  return 'business and lifestyle';
}

function humanize(slug) {
  return slug.split('-').map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join(' ');
}

const lightDir = path.join(assetRoot, 'light');
const darkDir = path.join(assetRoot, 'dark');
const lightFiles = fs.readdirSync(lightDir).filter((file) => file.endsWith('.svg'));
const rows = lightFiles.map((file) => {
  const slug = file.replace(/\.svg$/, '');
  const darkExists = fs.existsSync(path.join(darkDir, file.replace(/\.svg$/, '-dark.svg')));
  const [summary, customTags] = summaries[slug] ?? [
    `Ilustração 3D de ${humanize(slug).toLocaleLowerCase('pt-BR')}, relacionada a ${categoryFor(slug)}.`,
    [],
  ];
  const tags = [...new Set([
    ...slug.split('-'),
    ...slug.split('-').flatMap((word) => termMap[word] ?? []),
    ...customTags,
  ])];
  return {
    id: `flowbite:${slug}`,
    slug,
    name: humanize(slug),
    svg_path: `assets/flowbite/3d/light/${file}`,
    variant_paths: {
      light: `assets/flowbite/3d/light/${file}`,
      ...(darkExists ? { dark: `assets/flowbite/3d/dark/${slug}-dark.svg` } : {}),
    },
    summary,
    categories: [categoryFor(slug)],
    tags,
    variants: darkExists ? ['light', 'dark'] : ['light'],
    default_variant: 'light',
    library: 'flowbite',
    source: 'themesberg/flowbite-illustrations',
    license: 'MIT',
    attribution: 'Berin Holy; Robert Tanislav; Zoltán Szőgyényi',
  };
});

fs.writeFileSync(outputPath, JSON.stringify(rows, null, 2) + '\n', 'utf8');
console.log(JSON.stringify({ outputPath, illustrations: rows.length, darkVariants: rows.filter((row) => row.variants.includes('dark')).length }));
