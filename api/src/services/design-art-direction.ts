import { createHash } from 'node:crypto';
import {explicitDesignConstraints} from './design-creation-brief.js';
import type { DesignDocument } from '@outdeck/design-model';
import { googleFontFamilies } from './design-fonts.js';
import { visualWords } from './design-visual-anatomy.js';
import { DesignError } from './design-core.js';

/*
 * Server-side art director.
 *
 * A language model given the same instructions converges to the same "average"
 * answer, so a varied brief alone does not produce varied design. Before each
 * new creation the server chooses a concrete visual direction from a broad
 * design space: composition grammar, typographic voice (real catalog fonts),
 * a palette computed from the subject's colour, a signature graphic device and
 * a page rhythm. Options are weighted by the subject, explicit user style wins,
 * and anything the same owner used in recent creations is penalised. The seed
 * comes from the message id, so a resumed turn keeps the same direction while a
 * new request gets a new one.
 */

type Option = { id: string; name: string; tags: string; brief: string; avoid?: string };
type Composition = Option & { prefers?: { typography?: string[]; color?: string[] } };
type Typography = Option & { display: string; text: string; accent?: string; usage: string };
type ColorStrategy = Option & { usage: string };

const compositions: Composition[] = [
  { id: 'monumental-type', name: 'Tipografia monumental', tags: 'cartaz poster manifesto festival evento lancamento impacto frase slogan musica show urbano ousado brutalista', brief: 'A palavra é a imagem. Uma massa tipográfica enorme, cortada pela borda da página, ocupa 50–80% da área; o apoio é pequeno e preciso. Quebras de linha editoriais, sem caixas.', prefers: { typography: ['condensed-shout', 'display-wide', 'condensed-editorial'] } },
  { id: 'swiss-grid', name: 'Grade suíça', tags: 'tecnologia software empresa corporativo relatorio dados processo arquitetura engenharia sistema metodo institucional', brief: 'Grade modular rígida e assimétrica, alinhamento à esquerda, réguas finas, numeração e legendas pequenas. A tensão vem da proporção entre colunas vazias e cheias.', prefers: { typography: ['grotesk-neutral', 'tech-mono', 'modern-sans'], color: ['paper-ink-spot', 'newsprint'] } },
  { id: 'editorial-magazine', name: 'Revista editorial', tags: 'historia cultura entrevista pessoa biografia literatura livro jornalismo artigo ensaio educacao pesquisa', brief: 'Página de revista: título com serifa expressiva, colunas de texto com boa medida, citação em destaque, legenda e fólio. Imagem ou bloco de cor em proporção editorial.', prefers: { typography: ['editorial-serif', 'literary', 'bodoni-fashion', 'condensed-editorial'] } },
  { id: 'cinematic-bleed', name: 'Quadro cinematográfico', tags: 'viagem turismo natureza paisagem filme cinema fotografia aventura esporte oceano montanha cidade gastronomia', brief: 'Cada página é um plano de cinema: cor ou foto sangrada de borda a borda, faixas horizontais tipo letterbox e legendas sóbrias. Pouco texto por quadro, grande escala.', prefers: { color: ['dark-luminous', 'noir-plus-one', 'color-field'] } },
  { id: 'layered-collage', name: 'Colagem em planos', tags: 'arte cultura juventude moda musica criatividade experimental retro vintage memoria comunidade social movimento', brief: 'Planos sobrepostos com profundidade: recortes, faixas de papel, leves rotações (2–6°), sombra curta e sobreposições deliberadas entre título e formas.', prefers: { typography: ['retro-display', 'condensed-editorial', 'handwritten-note'] } },
  { id: 'diagrammatic', name: 'Diagrama explicativo', tags: 'processo como funciona fluxo etapa metodo ciencia sistema logica arquitetura algoritmo engenharia biologia ciclo', brief: 'O conteúdo vira diagrama: nós, conectores, setas finas, agrupamentos e anotações. O olho segue um caminho; o texto se ancora aos elementos do diagrama.', prefers: { typography: ['grotesk-neutral', 'tech-mono', 'modern-sans'] }, avoid: 'moda perfume beleza luxo poesia casamento' },
  { id: 'data-landscape', name: 'Números protagonistas', tags: 'dados numeros resultado financeiro vendas metricas crescimento estatistica mercado economia investimento kpi', brief: 'Números e proporções são a imagem: algarismos gigantes, barras e áreas como formas de composição, escalas comparativas. Rótulos discretos e precisos.', prefers: { typography: ['condensed-shout', 'grotesk-neutral', 'display-wide'] }, avoid: 'infantil crianca poesia perfume moda casamento spa meditacao' },
  { id: 'asymmetric-field', name: 'Campos de cor assimétricos', tags: 'marca identidade produto startup lancamento estrategia proposta negocio marketing campanha', brief: 'A página se divide em grandes campos de cor em proporção 1:2 ou 1:3; o texto mora num campo e a forma dominante no outro. Bordas retas, nenhuma caixa de cartão.', prefers: { color: ['complementary-bold', 'color-field', 'duotone'] } },
  { id: 'quiet-ma', name: 'Silêncio e foco (ma)', tags: 'luxo premium bem-estar saude meditacao spa arquitetura design minimalista calma elegante joia perfume', brief: 'Muito espaço vazio intencional; um único objeto ou frase com presença, posicionado fora do centro óptico. Hierarquia por escala e espaço, não por cor.', prefers: { typography: ['classic-serif', 'literary', 'bodoni-fashion'], color: ['paper-ink-spot', 'earth-muted', 'monochrome'] } },
  { id: 'bento-modular', name: 'Módulos bento', tags: 'produto recursos aplicativo app funcionalidades plataforma servico beneficios catalogo menu cardapio', brief: 'Módulos de tamanhos muito diferentes encaixados numa grade (um módulo herói grande, outros médios e pequenos), cantos consistentes e respiro uniforme entre módulos.', prefers: { typography: ['geometric-friendly', 'modern-sans', 'display-wide'] } },
  { id: 'timeline-axis', name: 'Linha condutora', tags: 'historia cronologia linha do tempo evolucao jornada trajetoria roadmap planejamento etapas futuro passado', brief: 'Um eixo (linha, faixa ou trilho) atravessa todas as páginas e organiza o conteúdo; marcos, datas e rótulos se penduram nele. A continuidade entre páginas é visível.', prefers: { typography: ['grotesk-neutral', 'slab-sturdy', 'editorial-serif'] } },
  { id: 'constructivist-diagonal', name: 'Diagonais construtivistas', tags: 'revolucao mudanca energia movimento esporte acao protesto politica transformacao inovacao disrupcao velocidade', brief: 'Composição em diagonais fortes (15–35°): blocos rotacionados, faixas cruzadas, títulos inclinados e poucas cores chapadas. Tensão e direção.', prefers: { typography: ['condensed-shout', 'condensed-editorial'], color: ['complementary-bold', 'duotone', 'newsprint'] }, avoid: 'spa meditacao luxo perfume hospital luto' },
  { id: 'notebook-sketch', name: 'Caderno anotado', tags: 'escola educacao aula ideia brainstorm criatividade infantil crianca aprender estudo rascunho oficina workshop', brief: 'Página de caderno ou quadro: anotações manuscritas, sublinhados, círculos e setas desenhados como paths irregulares, post-its. O texto principal continua legível.', prefers: { typography: ['handwritten-note', 'geometric-friendly', 'humanist-warm'], color: ['pastel-soft', 'paper-ink-spot'] }, avoid: 'luxo financeiro juridico corporativo formal' },
  { id: 'blueprint-technical', name: 'Prancha técnica', tags: 'engenharia arquitetura construcao tecnico projeto industria manufatura ciencia tecnologia hardware infraestrutura', brief: 'Prancha de projeto: linhas finas, cotas, retículas, marcas de corte, legendas em mono e numeração de desenho. Precisão como estética.', prefers: { typography: ['tech-mono', 'grotesk-neutral'], color: ['dark-luminous', 'monochrome'] }, avoid: 'infantil crianca moda perfume beleza casamento gastronomia cafe' },
  { id: 'organic-flow', name: 'Formas orgânicas', tags: 'natureza sustentabilidade meio ambiente saude cuidado agua floresta vida bem-estar alimentacao organico biologia', brief: 'Formas fluidas desenhadas em paths Bézier (manchas, folhas, ondas com propósito) que conduzem o olhar e recortam imagens; o texto acompanha as curvas.', prefers: { typography: ['humanist-warm', 'geometric-friendly', 'classic-serif'], color: ['earth-muted', 'pastel-soft', 'monochrome'] } },
  { id: 'print-overprint', name: 'Impressão em duas cores', tags: 'arte cultura musica zine independente retro gravura cartaz cafe artesanal local comunidade', brief: 'Estética de risografia/serigrafia: duas cores chapadas sobrepostas com blend multiply, leve desalinhamento de registro, retículas de pontos e textura de papel.', prefers: { color: ['duotone', 'newsprint'], typography: ['condensed-editorial', 'retro-display', 'slab-sturdy'] }, avoid: 'juridico financeiro hospital banco seguro' },
  { id: 'index-catalog', name: 'Índice e catálogo', tags: 'lista portfolio colecao catalogo inventario glossario guia manual referencia arquivo museu', brief: 'Organização tipo índice/catálogo: entradas numeradas, colunas de metadados, régua entre itens, um item em destaque por página em escala maior.', prefers: { typography: ['tech-mono', 'literary', 'grotesk-neutral'] } },
];

const typographies: Typography[] = [
  { id: 'condensed-shout', name: 'Condensada de impacto', tags: 'impacto evento esporte urbano poster forte ousado', display: 'Anton', text: 'Inter', accent: 'IBM Plex Mono', usage: 'Títulos em caixa alta muito grandes e compactos; texto corrido em Inter; mono apenas para rótulos e números.', brief: 'Vozes altas e diretas.' },
  { id: 'grotesk-neutral', name: 'Grotesca técnica', tags: 'tecnologia sistema dados software moderno', display: 'Space Grotesk', text: 'IBM Plex Mono', usage: 'Títulos em Space Grotesk 700 com entrelinha curta; apoio e legendas em IBM Plex Mono.', brief: 'Racional, contemporânea.' },
  { id: 'classic-serif', name: 'Serifa clássica', tags: 'luxo elegante classico arquitetura calmo', display: 'Cormorant Garamond', text: 'Source Sans 3', usage: 'Títulos em Cormorant grande, com itálico para ênfase; texto em Source Sans 3 pequeno e espaçado.', brief: 'Refinada e silenciosa.' },
  { id: 'editorial-serif', name: 'Serifa editorial', tags: 'revista editorial cultura historia', display: 'Playfair Display', text: 'Lato', usage: 'Títulos em Playfair com contraste alto; corpo em Lato; capitular ou citação em itálico.', brief: 'Jornalística e elegante.' },
  { id: 'bodoni-fashion', name: 'Didone de moda', tags: 'moda beleza perfume luxo fotografia', display: 'Bodoni Moda', text: 'Work Sans', usage: 'Títulos em Bodoni Moda com grande contraste de traço; apoio em Work Sans com tracking aberto em caixa alta.', brief: 'Sofisticada, de capa de revista.' },
  { id: 'humanist-warm', name: 'Humanista acolhedora', tags: 'saude educacao cuidado comunidade natureza', display: 'Lora', text: 'Nunito Sans', usage: 'Títulos em Lora 700; texto em Nunito Sans com entrelinha generosa.', brief: 'Calorosa e próxima.' },
  { id: 'geometric-friendly', name: 'Geométrica amigável', tags: 'app produto startup infantil educacao jovem', display: 'Poppins', text: 'Figtree', usage: 'Títulos em Poppins 700; texto em Figtree; números grandes em Poppins.', brief: 'Simpática e clara.' },
  { id: 'tech-mono', name: 'Monoespaçada de engenharia', tags: 'engenharia codigo tecnico blueprint dados', avoid: 'infantil crianca moda perfume casamento', display: 'JetBrains Mono', text: 'Manrope', usage: 'Títulos e números em JetBrains Mono; texto corrido em Manrope; rótulos em caixa alta pequenos.', brief: 'Precisa e técnica.' },
  { id: 'display-wide', name: 'Display expandida', tags: 'lancamento marca futuro inovacao musica festival', display: 'Unbounded', text: 'DM Sans', usage: 'Títulos em Unbounded largos e curtos (poucas palavras); apoio em DM Sans.', brief: 'Larga, presente, contemporânea.' },
  { id: 'slab-sturdy', name: 'Slab robusta', tags: 'industria construcao trabalho cafe artesanal tradicao', display: 'Roboto Slab', text: 'Roboto', accent: 'Arvo', usage: 'Títulos em Roboto Slab 700; texto em Roboto; serifas quadradas dão peso de cartaz impresso.', brief: 'Sólida e honesta.' },
  { id: 'literary', name: 'Literária', tags: 'livro literatura pesquisa academico historia ensaio', display: 'EB Garamond', text: 'Spectral', usage: 'Títulos em EB Garamond com versaletes simulados por tracking; texto em Spectral; notas e fólios pequenos.', brief: 'Erudita e calma.' },
  { id: 'retro-display', name: 'Display retrô', tags: 'retro vintage cafe musica cinema cartaz', display: 'Abril Fatface', text: 'Libre Baskerville', usage: 'Títulos em Abril Fatface com contraste extremo; texto em Libre Baskerville.', brief: 'Nostálgica e expressiva.' },
  { id: 'handwritten-note', name: 'Manuscrita com apoio', tags: 'escola ideia rascunho infantil pessoal oficina', display: 'Caveat', text: 'Rubik', usage: 'Anotações, destaques e títulos curtos em Caveat; texto principal e listas em Rubik para legibilidade.', brief: 'Pessoal e espontânea.' },
  { id: 'condensed-editorial', name: 'Condensada editorial', tags: 'jornal noticia politica cultura revista', display: 'Oswald', text: 'Merriweather', usage: 'Títulos em Oswald caixa alta; corpo em Merriweather; contraste entre grotesca estreita e serifa robusta.', brief: 'Jornalística e enérgica.' },
  { id: 'modern-sans', name: 'Sans contemporânea', tags: 'negocio corporativo produto servico estrategia', display: 'Sora', text: 'Plus Jakarta Sans', usage: 'Títulos em Sora 700; texto em Plus Jakarta Sans; hierarquia por peso e tamanho.', brief: 'Limpa e atual.' },
  { id: 'narrow-urban', name: 'Estreita urbana', tags: 'urbano arquitetura cidade mobilidade esporte', display: 'Antonio', text: 'Urbanist', usage: 'Títulos em Antonio altos e estreitos; texto em Urbanist; números em Antonio.', brief: 'Vertical, urbana.' },
  { id: 'righteous-pop', name: 'Pop arredondada', tags: 'jovem festa evento musica jogo diversao infantil', display: 'Righteous', text: 'Outfit', usage: 'Títulos em Righteous; texto em Outfit; cores vivas e formas arredondadas.', brief: 'Divertida e pop.' },
  { id: 'baskerville-sober', name: 'Transicional sóbria', tags: 'juridico financeiro institucional governo relatorio', display: 'Libre Baskerville', text: 'Public Sans', usage: 'Títulos em Libre Baskerville; texto em Public Sans; rigor e confiança.', brief: 'Institucional e confiável.' },
];

const colorStrategies: ColorStrategy[] = [
  { id: 'paper-ink-spot', name: 'Papel, tinta e uma cor', tags: 'editorial classico livro revista minimalista', brief: 'Fundo de papel quente, tinta quase preta e uma única cor de destaque usada com parcimônia.', usage: 'Destaque só no elemento-assinatura e em um ou dois pontos de leitura.' },
  { id: 'dark-luminous', name: 'Escuro luminoso', tags: 'tecnologia noite cinema premium futuro espaco', avoid: 'infantil crianca', brief: 'Fundo escuro profundo com uma cor luminosa que parece emitir luz.', usage: 'Fundo escuro em quase todas as páginas; destaque luminoso para foco e dados.' },
  { id: 'monochrome', name: 'Monocromático', tags: 'calma natureza saude arquitetura foco', brief: 'Uma única matiz em vários valores de claro/escuro; contraste por luminosidade.', usage: 'Varie o valor (claro/escuro) entre páginas para ritmo; nenhuma segunda matiz.' },
  { id: 'duotone', name: 'Duotono', tags: 'cartaz arte musica zine retro', brief: 'Duas cores fortes que se sobrepõem; fotos e formas tratadas nessas duas cores.', usage: 'Fundo em uma das cores; formas e tipografia na outra; sobreposições com multiply.' },
  { id: 'complementary-bold', name: 'Complementares ousadas', tags: 'marca lancamento campanha esporte energia', brief: 'Duas matizes opostas em blocos chapados de alto contraste.', usage: 'Grandes campos de cor em uma matiz, intervenções na complementar.' },
  { id: 'earth-muted', name: 'Terrosos suaves', tags: 'natureza cafe artesanal organico sustentabilidade', brief: 'Tons terrosos de baixa saturação, como argila, folha seca e linho.', usage: 'Cor como matéria e superfície; destaque terroso mais escuro.' },
  { id: 'pastel-soft', name: 'Pastéis', tags: 'infantil educacao bem-estar beleza leve', brief: 'Pastéis luminosos com tinta escura para manter contraste.', usage: 'Blocos pastel diferentes por página; texto sempre escuro.' },
  { id: 'color-field', name: 'Campo de cor saturado', tags: 'impacto poster evento lancamento ousado', brief: 'A página inteira em uma cor saturada; tipografia em branco ou preto.', usage: 'Alterne o campo saturado com páginas de respiro claras.' },
  { id: 'noir-plus-one', name: 'Preto, branco e um acento', tags: 'moda luxo fotografia cinema urbano', avoid: 'infantil crianca', brief: 'Preto e branco puros com um único acento elétrico.', usage: 'Acento só onde está a ideia central.' },
  { id: 'newsprint', name: 'Papel jornal', tags: 'jornal noticia politica historia retro impressao', brief: 'Papel de jornal amarelado, tinta preta e uma cor de impressão.', usage: 'Texturas de retícula e fios; cor de impressão em faixas e destaques.' },
];

const devices: Option[] = [
  { id: 'giant-numerals', name: 'Numeração gigante', tags: 'etapas processo lista dados ranking', brief: 'Algarismos enormes (300–600 px) como forma gráfica, parcialmente cortados, marcando seções ou etapas.' },
  { id: 'hairline-rules', name: 'Fios finos', tags: 'editorial suico tecnico relatorio', brief: 'Fios de 1–2 px que estruturam a grade, separam blocos e conduzem a leitura.' },
  { id: 'cutout-masks', name: 'Recortes e máscaras', tags: 'fotografia moda colagem tipografia', brief: 'Imagens ou cor vistas através de letras ou formas usando máscara de grupo.' },
  { id: 'connectors', name: 'Conectores e setas', tags: 'processo fluxo diagrama sistema', brief: 'Setas e conectores desenhados em path que ligam ideias entre si.' },
  { id: 'dot-grid', name: 'Retícula de pontos', tags: 'tecnico dados impressao retro', brief: 'Campo de pontos regulares como textura e referência de escala.' },
  { id: 'stamp-labels', name: 'Selos e etiquetas', tags: 'produto cafe artesanal evento retro', brief: 'Selos circulares, etiquetas e carimbos com texto curto girados levemente.' },
  { id: 'marker-highlight', name: 'Marca-texto', tags: 'educacao ideia anotacao aula', brief: 'Faixas irregulares de marca-texto atrás de palavras-chave e sublinhados manuais.' },
  { id: 'oversized-quote', name: 'Aspas monumentais', tags: 'citacao entrevista pessoa depoimento cultura', brief: 'Aspas ou sinais tipográficos gigantes como elemento gráfico.' },
  { id: 'single-primitive', name: 'Forma primária recorrente', tags: 'marca identidade sistema minimalista', brief: 'Uma única forma primária (semicírculo, quadrado ou triângulo) repetida em escalas e posições diferentes como assinatura da identidade.' },
  { id: 'frame-crop', name: 'Molduras e cortes', tags: 'fotografia arte galeria museu catalogo', brief: 'Molduras finas, marcas de corte e imagens enquadradas como peças de exposição.' },
  { id: 'tape-paper', name: 'Fita e papel', tags: 'colagem escola memoria pessoal retro', brief: 'Faixas de fita adesiva translúcida e pedaços de papel prendendo conteúdo.' },
  { id: 'bars-as-shapes', name: 'Barras como forma', tags: 'dados financeiro resultado crescimento', avoid: 'perfume moda poesia casamento spa', brief: 'Barras e áreas proporcionais aos dados usadas como grandes formas da composição.' },
  { id: 'pictograms', name: 'Pictogramas', tags: 'servico produto app recursos sinalizacao', brief: 'Pictogramas do catálogo (search_svgs) em traço consistente, grandes o bastante para serem imagem.' },
  { id: 'paper-texture', name: 'Textura de superfície', tags: 'artesanal natureza retro arte cultura', brief: 'Uma textura do catálogo (search_textures) aplicada com baixa opacidade sobre o fundo, como matéria.' },
];

const rhythms: Option[] = [
  { id: 'crescendo', name: 'Crescendo', tags: 'historia jornada narrativa', brief: 'A densidade e a escala crescem até uma página-clímax e depois respiram.' },
  { id: 'alternating', name: 'Alternância cheio/vazio', tags: 'apresentacao relatorio proposta', brief: 'Páginas densas alternam com páginas de respiro de uma só ideia.' },
  { id: 'chapters', name: 'Capítulos', tags: 'relatorio manual guia curso', brief: 'Páginas-divisórias de capítulo em cor plena abrem cada seção de conteúdo.' },
  { id: 'constant-grid', name: 'Grade constante, escala variável', tags: 'sistema identidade catalogo', brief: 'A grade não muda; a escala do elemento dominante muda radicalmente de página para página.' },
  { id: 'sequence-shots', name: 'Sequência de planos', tags: 'viagem cinema produto demonstracao', brief: 'Cada página é um plano diferente (geral, médio, detalhe) da mesma ideia.' },
  { id: 'zine', name: 'Zine variado', tags: 'cultura arte juventude criatividade', brief: 'Cada página tem composição própria; a unidade vem só da paleta e da tipografia.' },
];

// Subject words mapped to hue ranges (degrees). Unknown subjects get a hue far
// from the owner's recent hues.
const hueCues: Array<[RegExp, number, number]> = [
  [/\b(?:oceano|mar|marinh|agua|praia|azul|navega|rio|chuva|gelo|frio)/, 185, 225],
  [/\b(?:floresta|natureza|verde|planta|sustentab|ecolog|agro|folha|jardim|organic|vegan|clima)/, 95, 150],
  [/\b(?:fogo|energia|urgente|paixao|sangue|vermelh|pimenta|calor|alerta|luta)/, 355, 15],
  [/\b(?:cafe|chocolate|madeira|terra|artesan|couro|padaria|pao|vinho)/, 18, 35],
  [/\b(?:sol|verao|ver[aã]o|alegria|crianca|infantil|amarelo|limao|festa)/, 40, 58],
  [/\b(?:financ|banco|investiment|juridic|advoca|seguro|governo|institucional|confian)/, 205, 235],
  [/\b(?:tecnolog|software|digital|dados|inteligencia|ia\b|algoritmo|cripto|futuro|espaco|galaxia)/, 245, 285],
  [/\b(?:saude|medic|hospital|clinica|cuidado|bem.estar|farmac)/, 165, 190],
  [/\b(?:beleza|moda|cosmetic|feminin|rosa|amor|casamento|flor)/, 320, 350],
  [/\b(?:luxo|premium|ouro|joia|elegant|exclusiv)/, 38, 48],
  [/\b(?:noite|cinema|musica|show|balada|neon|jogo|game)/, 270, 320],
];

export interface DirectionMemory {
  id?: string;
  composition?: string;
  typography?: string;
  color?: string;
  device?: string;
  rhythm?: string;
  hue?: number;
  fonts?: string[];
  backgrounds?: string[];
}

export interface ArtDirectionSeed {
  version: 1;
  id: string;
  mode: 'new' | 'continue';
  composition?: { id: string; name: string; brief: string };
  typography?: { id: string; name: string; families: Array<{ role: 'display' | 'text' | 'accent'; family: string; variant_ids: string[] }>; usage: string; user_defined?: boolean };
  color?: { id: string; name: string; brief: string; usage: string; hue: number; palette: Palette; user_defined?: boolean };
  device?: { id: string; name: string; brief: string };
  rhythm?: { id: string; name: string; brief: string };
  avoid?: { recent_compositions: string[]; recent_fonts: string[] };
}

const plain = (value: string) => value.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

function random(seed: string) {
  let state = parseInt(createHash('sha256').update(seed).digest('hex').slice(0, 8), 16) >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function relevance(tags: string, words: string[]) {
  const vocabulary = visualWords(tags);
  return words.reduce((score, word) => score + (vocabulary.some(tag => tag === word || (tag.length > 4 && word.length > 4 && (tag.startsWith(word.slice(0, 5)) || word.startsWith(tag.slice(0, 5))))) ? 1 : 0), 0);
}

// Explicit style vocabulary in the request outranks subject relevance and memory.
const explicitStyles: Array<[RegExp, string]> = [
  [/\bminimalis/, 'quiet-ma'], [/\bsuic|\bswiss|\bgrade\s+modular/, 'swiss-grid'], [/\brevista|\beditorial\b/, 'editorial-magazine'],
  [/\bcinemat/, 'cinematic-bleed'], [/\bcolage/, 'layered-collage'], [/\bdiagrama|\bfluxograma|\binfografic/, 'diagrammatic'],
  [/\bbento\b|\bmodular\b/, 'bento-modular'], [/\blinha do tempo|\btimeline|\bcronolog/, 'timeline-axis'], [/\bconstrutiv|\bdiagona/, 'constructivist-diagonal'],
  [/\bcaderno|\bmanuscrit|\brascunho|\bsketch/, 'notebook-sketch'], [/\bblueprint|\bprancha tecnica|\bdesenho tecnico/, 'blueprint-technical'],
  [/\borganic/, 'organic-flow'], [/\brisograf|\bserigraf|\bzine\b/, 'print-overprint'], [/\bbrutalis|\btipografia\s+(?:gigante|expressiva|monumental)/, 'monumental-type'],
  [/\bcatalogo|\bindice\b/, 'index-catalog'],
];

function choose<T extends Option>(options: T[], words: string[], rng: () => number, recentIds: Array<string | undefined>, extra: (option: T) => number = () => 0): T {
  let best = options[0], bestScore = -Infinity;
  for (const option of options) {
    const penalty = recentIds.reduce((sum, id, index) => sum + (id === option.id ? 5 / (index + 1) : 0), 0);
    const avoid = option.avoid ? relevance(option.avoid, words) * 4 : 0;
    // Relevance is capped: several suitable options compete instead of one
    // keyword-matched option winning every time.
    const score = Math.min(relevance(option.tags, words), 2) * 1.5 + rng() * 3.5 + extra(option) - penalty - avoid;
    if (score > bestScore) { best = option; bestScore = score; }
  }
  return best;
}

const family = (name: string) => googleFontFamilies.find(item => item.family === name);
const variantIds = (name: string) => family(name)?.variants.map(variant => variant.id) ?? [];

function hsl(h: number, s: number, l: number) {
  h = ((h % 360) + 360) % 360; s = Math.max(0, Math.min(100, s)) / 100; l = Math.max(0, Math.min(100, l)) / 100;
  const k = (n: number) => (n + h / 30) % 12, a = s * Math.min(l, 1 - l);
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return '#' + [f(0), f(8), f(4)].map(value => Math.round(value * 255).toString(16).padStart(2, '0')).join('').toUpperCase();
}
function luminance(hex: string) {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(c => c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
export function contrastRatio(a: string, b: string) {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}
function readableInk(paper: string, hue: number) {
  const dark = luminance(paper) > 0.18;
  for (let step = 0; step <= 12; step++) {
    const ink = dark ? hsl(hue, 30 - step * 2, 12 - step) : hsl(hue, 20 - step, 96 + step / 3);
    if (contrastRatio(paper, ink) >= 7) return ink;
  }
  return contrastRatio(paper, '#0A0A0A') >= contrastRatio(paper, '#FAFAFA') ? '#0A0A0A' : '#FAFAFA';
}

// A saturated full-page ground must still carry black or white type at >= 4.5:1.
function legibleGround(h: number, s: number, l: number) {
  for (let step = 0; step < 10; step++) {
    const ground = hsl(h, s, l - step * 4);
    if (Math.max(contrastRatio(ground, '#0A0A0A'), contrastRatio(ground, '#FAFAFA')) >= 4.5) return ground;
  }
  return hsl(h, s, 30);
}
type Palette = Record<'paper' | 'ink' | 'accent' | 'muted' | 'card' | 'alternate', string>;
function palette(strategy: string, hue: number, rng: () => number): Palette {
  const j = (n: number) => (rng() - 0.5) * n;
  const comp = hue + 180 + j(30), near = hue + 35 + j(20);
  let paper: string, accent: string, alternate: string, card: string, muted: string;
  switch (strategy) {
    case 'dark-luminous': paper = hsl(hue, 35 + j(10), 7 + j(3)); accent = hsl(hue + j(20), 90, 62); alternate = hsl(near, 80, 68); card = hsl(hue, 30, 13); muted = hsl(hue, 12, 66); break;
    case 'monochrome': paper = hsl(hue, 30 + j(10), 93 + j(3)); accent = hsl(hue, 65, 38); alternate = hsl(hue, 45, 72); card = hsl(hue, 35, 85); muted = hsl(hue, 18, 42); break;
    case 'duotone': paper = legibleGround(hue, 72 + j(10), 58 + j(8)); accent = hsl(comp, 70, 22); alternate = hsl(comp, 65, 40); card = hsl(hue, 70, 70); muted = hsl(comp, 30, 28); break;
    case 'complementary-bold': paper = hsl(hue, 18, 96); accent = hsl(hue, 85, 48); alternate = hsl(comp, 78, 45); card = hsl(hue, 30, 90); muted = hsl(hue, 10, 40); break;
    case 'earth-muted': { const h = 20 + ((hue % 60) + 60) % 60; paper = hsl(h + j(10), 28, 89); accent = hsl(h - 8, 45, 34); alternate = hsl(h + 70, 22, 45); card = hsl(h, 25, 82); muted = hsl(h, 12, 42); break; }
    case 'pastel-soft': paper = hsl(hue, 70, 95); accent = hsl(hue + 25, 65, 78); alternate = hsl(comp, 55, 82); card = hsl(near, 60, 88); muted = hsl(hue, 15, 42); break;
    case 'color-field': paper = legibleGround(hue, 78 + j(10), 47 + j(8)); accent = hsl(comp, 90, 60); alternate = hsl(hue, 70, 30); card = hsl(hue, 60, 60); muted = hsl(hue, 30, 82); break;
    case 'noir-plus-one': paper = hsl(0, 0, 5 + j(3)); accent = hsl(hue, 95, 56); alternate = hsl(0, 0, 92); card = hsl(0, 0, 13); muted = hsl(0, 0, 62); break;
    case 'newsprint': paper = hsl(46, 30, 90); accent = hsl(hue, 75, 45); alternate = hsl(hue, 45, 75); card = hsl(46, 22, 84); muted = hsl(30, 6, 38); break;
    default: paper = hsl(hue + j(10), 25, 95); accent = hsl(hue, 78, 46); alternate = hsl(comp, 55, 50); card = hsl(hue, 22, 89); muted = hsl(hue, 10, 40);
  }
  const ink = readableInk(paper, hue);
  return { paper, ink, accent, muted, card, alternate };
}

const hueDistance = (a: number, b: number) => { const d = Math.abs(((a - b) % 360 + 360) % 360); return Math.min(d, 360 - d); };

function chooseHue(words: string[], rng: () => number, recentHues: number[]) {
  const text = words.join(' ');
  const cue = hueCues.find(([pattern]) => pattern.test(text));
  const candidates = Array.from({ length: 16 }, () => cue ? cue[1] + ((cue[2] - cue[1] + 360) % 360) * rng() + (rng() - 0.5) * 30 : rng() * 360);
  // Prefer a hue away from the last creations; a subject cue keeps the family.
  return Math.round(candidates.map(h => ({ h: ((h % 360) + 360) % 360, d: Math.min(180, ...recentHues.slice(0, 3).map(r => hueDistance(h, r))) })).sort((a, b) => b.d - a.d)[0].h);
}

const continuation = /\b(?:continue|continuar|continua|prossiga|proxim[ao]s|mesm[oa]\s+(?:estilo|identidade|design|visual|linguagem|direcao)|mantenha\s+(?:o|a)\s+(?:estilo|identidade|design|visual|linguagem|direcao)|na\s+mesma\s+linha|seguindo\s+(?:o|a)\s+(?:estilo|identidade))\b/;
const userColor = /#[0-9a-f]{6}\b|\b(?:paleta|cores?)\s+(?:da\s+marca|azul|verde|vermelh|amarel|laranja|roxo|rosa|preto|branco|cinza|marrom|bege|dourad|prata)/;

/** Choose the art direction for a new creation. Deterministic for (seed, memory). */
export function sampleArtDirection(brief: string, options: { seed: string; recent?: DirectionMemory[]; document?: DesignDocument }): ArtDirectionSeed {
  const text = plain(brief);
  const constraints=explicitDesignConstraints(brief);
  const id = createHash('sha256').update(options.seed).digest('hex').slice(0, 12);
  if (continuation.test(text) && options.document?.artboards.some(board => board.metadata?.art_direction)) return { version: 1, id, mode: 'continue' };
  const rng = random(options.seed);
  const words = visualWords(brief);
  const recent = (options.recent ?? []).slice(0, 12);
  const explicit = explicitStyles.find(([pattern]) => pattern.test(plain(constraints.style??text)))?.[1];
  const composition = choose(compositions, words, rng, recent.map(item => item.composition), option => option.id === explicit ? 40 : 0);
  const recentFonts = new Set(recent.slice(0, 4).flatMap(item => item.fonts ?? []));
  const requestedFamily = !constraints.typography.display.instruction&&!constraints.typography.text.instruction?googleFontFamilies.find(item => new RegExp(`\\b${plain(item.family).replace(/\s+/g, '\\s+')}\\b`).test(text)):undefined;
  const typography = choose(typographies.filter(item => family(item.display) && family(item.text)), words, rng, recent.map(item => item.typography), option =>
    (composition.prefers?.typography?.includes(option.id) ? 2.5 : 0) - [option.display, option.text].filter(name => recentFonts.has(name)).length * 2.5);
  const strategy = choose(colorStrategies, words, rng, recent.map(item => item.color), option => composition.prefers?.color?.includes(option.id) ? 2.5 : 0);
  const hue = chooseHue(words, rng, recent.map(item => item.hue).filter((value): value is number => typeof value === 'number'));
  const device = choose(devices, words, rng, recent.map(item => item.device));
  const rhythm = choose(rhythms, words, rng, recent.map(item => item.rhythm));
  let families = requestedFamily
    ? [{ role: 'display' as const, family: requestedFamily.family, variant_ids: requestedFamily.variants.map(variant => variant.id) }]
    : [{ role: 'display' as const, family: typography.display, variant_ids: variantIds(typography.display) }, { role: 'text' as const, family: typography.text, variant_ids: variantIds(typography.text) },
       ...(typography.accent && family(typography.accent) ? [{ role: 'accent' as const, family: typography.accent, variant_ids: variantIds(typography.accent) }] : [])];
  if(constraints.typography.display.instruction||constraints.typography.text.instruction){
    const display=constraints.typography.display.available[0]??(constraints.typography.display.instruction&&/geometric|espacia|arredond|larga/.test(plain(constraints.typography.display.instruction))?'Space Grotesk':typography.display);
    const body=constraints.typography.text.available[0]??typography.text;
    families=[{role:'display',family:display,variant_ids:variantIds(display)},{role:'text',family:body,variant_ids:variantIds(body)}];
  }
  let colors=palette(strategy.id,hue,rng);
  if(constraints.palette.length){
    const requested=constraints.palette, paper=requested[0],ink=[...requested].sort((a,b)=>contrastRatio(paper,b)-contrastRatio(paper,a))[0];
    colors={paper,ink,accent:requested[1]??paper,alternate:requested[2]??paper,card:requested[3]??paper,muted:requested[4]??ink};
  }
  return {
    version: 1, id, mode: 'new',
    composition: constraints.style?{id:'user',name:constraints.style,brief:constraints.visual_direction??constraints.style}:{ id: composition.id, name: composition.name, brief: composition.brief },
    typography: { id: requestedFamily||constraints.typography.display.instruction||constraints.typography.text.instruction ? 'user' : typography.id, name: requestedFamily ? `Fonte pedida: ${requestedFamily.family}` : typography.name, families, usage: constraints.typography.display.instruction||constraints.typography.text.instruction?'Preserve os papéis de título e corpo. Para fontes indisponíveis, escolha e informe uma alternativa do catálogo com a mesma função.':requestedFamily ? 'Use a família pedida pelo usuário como voz principal e escolha um apoio legível do catálogo.' : typography.usage, ...(requestedFamily||constraints.typography.display.instruction||constraints.typography.text.instruction ? { user_defined: true } : {}) },
    color: { id: constraints.palette.length?'user':strategy.id, name: strategy.name, brief: strategy.brief, usage: constraints.palette.length?'Preserve os HEX fornecidos e distribua os papéis pela legibilidade e pela instrução do usuário.':strategy.usage, hue, palette: colors, ...(userColor.test(text) ? { user_defined: true } : {}) },
    device: { id: device.id, name: device.name, brief: device.brief },
    rhythm: { id: rhythm.id, name: rhythm.name, brief: rhythm.brief },
    avoid: { recent_compositions: [...new Set(recent.slice(0, 3).map(item => item.composition).filter((value): value is string => Boolean(value)))], recent_fonts: [...recentFonts] },
  };
}

/** Compact record persisted on generated artboards, the memory of later creations. */
export function directionRecord(seed: ArtDirectionSeed | undefined, actual: { fonts: string[]; backgrounds: string[] }): DirectionMemory | undefined {
  if (!seed || seed.mode !== 'new') return actual.fonts.length || actual.backgrounds.length ? { fonts: actual.fonts.slice(0, 6), backgrounds: actual.backgrounds.slice(0, 6) } : undefined;
  return { id: seed.id, composition: seed.composition?.id, typography: seed.typography?.id, color: seed.color?.id, device: seed.device?.id, rhythm: seed.rhythm?.id, hue: seed.color?.hue, fonts: actual.fonts.slice(0, 6), backgrounds: actual.backgrounds.slice(0, 6) };
}

/** Read the per-artboard records of a document, newest creation first, one per creation. */
export function documentDirectionMemory(document: DesignDocument): DirectionMemory[] {
  const seen = new Set<string>(), result: DirectionMemory[] = [];
  for (const board of [...document.artboards].reverse()) {
    const record = board.metadata?.direction_record as DirectionMemory | undefined;
    const key = String(record?.id ?? board.metadata?.generation_request_id ?? '');
    if (!record || !key || seen.has(key)) continue;
    seen.add(key); result.push(record);
  }
  return result;
}

function rgb(hex: string) { return [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)); }
function colorDistance(a: string, b: string) { const [x, y] = [rgb(a), rgb(b)]; return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]); }

/**
 * Reject only a blatant repeat: the same font families AND the same page
 * backgrounds as one of the owner's last creations. Requested continuation,
 * user-defined fonts or colours are exempt.
 */
export function assertDistinctDirection(seed: ArtDirectionSeed | undefined, scene: { fonts: string[]; backgrounds: string[] }, recent: DirectionMemory[]) {
  if (!seed || seed.mode !== 'new' || seed.typography?.user_defined || seed.color?.user_defined) return;
  const fonts = [...new Set(scene.fonts)].sort();
  if (!fonts.length || !scene.backgrounds.length) return;
  for (const previous of recent.slice(0, 3)) {
    const previousFonts = [...new Set(previous.fonts ?? [])].sort();
    if (previousFonts.join('|') !== fonts.join('|') || !previous.backgrounds?.length) continue;
    const sameGround = scene.backgrounds.every(color => previous.backgrounds!.some(other => /^#[0-9a-f]{6}$/i.test(other) && /^#[0-9a-f]{6}$/i.test(color) && colorDistance(color, other) < 40));
    if (sameGround) throw new DesignError(422, 'DESIGN_DIRECTION_REPEATED', `A proposta repete a direção de uma criação recente (mesmas fontes ${fonts.join(', ')} e mesmos fundos). Siga creative_context.art_direction_seed: ${seed.composition?.name}, ${seed.typography?.families.map(item => item.family).join(' + ')}, paleta ${seed.color?.name} (fundo ${seed.color?.palette.paper}).`);
  }
}

/** Short user-facing label for the activity stream. */
export function describeDirection(seed: ArtDirectionSeed | undefined) {
  if (!seed) return;
  if (seed.mode === 'continue') return 'Direção visual: continuação da identidade existente';
  return `Direção visual: ${seed.composition?.name} · ${seed.typography?.families.map(item => item.family).join(' + ')} · ${seed.color?.name} · ${seed.device?.name}`;
}
