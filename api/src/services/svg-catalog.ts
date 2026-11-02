import { icons } from '@phosphor-icons/core';
import flowbiteIllustrations from './flowbite-illustrations.json';

export const SVG_CATALOG_SOURCE = '@phosphor-icons/core';
export const SVG_CATALOG_VERSION = '2.1.1';
export const SVG_CATALOG_LICENSE = 'MIT';
export const SVG_VARIANTS = ['thin', 'light', 'regular', 'bold', 'fill', 'duotone'] as const;
export type SvgVariant = (typeof SVG_VARIANTS)[number];
export type CatalogVariant = SvgVariant | 'dark';

export interface SvgCatalogRow {
  id: string;
  slug: string;
  name: string;
  svg_path: string;
  summary: string;
  categories: string[];
  tags: string[];
  variants: CatalogVariant[];
  default_variant: CatalogVariant;
  variant_paths?: Partial<Record<'light' | 'dark', string>>;
  library: 'phosphor' | 'flowbite';
  source: string;
  license: string;
  attribution?: string;
}

const portugueseSearchTerms: Record<string, string[]> = {
  automacao: ['automation', 'robot', 'gear', 'flow', 'circuit'],
  fluxo: ['flow', 'arrows', 'diagram', 'nodes', 'process'],
  processo: ['process', 'flow', 'arrows', 'gear', 'function'],
  producao: ['factory', 'assembly', 'conveyor', 'gear'],
  conteudo: ['article', 'file-text', 'note', 'text', 'images'],
  criacao: ['creativity', 'sparkles', 'lightbulb', 'brain', 'pen-nib'],
  criatividade: ['creativity', 'sparkles', 'lightbulb', 'brain', 'pen-nib'],
  ideia: ['idea', 'lightbulb', 'brain', 'sparkles'],
  estrategia: ['strategy', 'compass', 'target', 'chart-line-up'],
  marketing: ['megaphone', 'chart-line-up', 'users', 'target'],
  equipe: ['users', 'users-three', 'handshake', 'team'],
  time: ['users', 'users-three', 'handshake', 'team'],
  crescimento: ['growth', 'trend-up', 'arrow-up-right', 'chart-line-up'],
  metricas: ['chart-bar', 'gauge', 'analytics', 'chart-line'],
  resultado: ['check-circle', 'chart-line-up', 'target', 'trophy'],
  imagem: ['image', 'images', 'landscape', 'camera'],
  foto: ['image', 'images', 'landscape', 'camera'],
  apresentacao: ['presentation', 'projector-screen', 'slides', 'presentation-chart'],
  documento: ['file-text', 'article', 'files', 'note'],
  dinheiro: ['money', 'currency', 'coins', 'wallet'],
  seguranca: ['shield', 'lock', 'check-circle'],
  tempo: ['clock', 'timer', 'stopwatch', 'hourglass'],
  parceria: ['handshake', 'users', 'network'],
  automation: ['robot', 'gear', 'circuit', 'flow'],
  automated: ['robot', 'gear', 'circuit', 'flow'],
  workflow: ['flow', 'arrows', 'diagram', 'process'],
  process: ['flow', 'arrows', 'gear', 'function'],
  content: ['article', 'file-text', 'note', 'text', 'images'],
  creative: ['sparkles', 'lightbulb', 'brain', 'pen-nib', 'paint-brush'],
  creativity: ['sparkles', 'lightbulb', 'brain', 'pen-nib', 'paint-brush'],
  strategy: ['compass', 'target', 'chart-line-up', 'lightbulb'],
  team: ['users', 'users-three', 'handshake', 'network'],
  growth: ['trend-up', 'arrow-up-right', 'chart-line-up'],
  metrics: ['chart-bar', 'gauge', 'chart-line', 'analytics'],
  review: ['eye', 'magnifying-glass', 'check-circle', 'pencil-line'],
  approval: ['check-circle', 'seal-check', 'thumbs-up', 'stamp'],
  human: ['person', 'user', 'users'],
  collaboration: ['users-three', 'handshake', 'network'],
};

const normalize = (value: string): string => value
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .toLocaleLowerCase('en-US')
  .replace(/[^a-z0-9]+/g, ' ')
  .trim();

const displayName = (value: string): string => value
  .split('-')
  .map((part) => part.charAt(0).toLocaleUpperCase('en-US') + part.slice(1))
  .join(' ');

const phosphorRows: SvgCatalogRow[] = icons.map((icon) => {
  const categories = [...icon.categories];
  const tags = [...icon.tags].filter((tag) => !tag.startsWith('*'));
  const name = displayName(icon.name);
  const context = [...categories, ...tags.slice(0, 6)].join(', ');
  return {
    id: `phosphor:${icon.name}`,
    slug: icon.name,
    name,
    svg_path: `assets/duotone/${icon.name}-duotone.svg`,
    summary: context
      ? `Ícone vetorial de ${name}, relacionado a ${context}.`
      : `Ícone vetorial de ${name}.`,
    categories,
    tags,
    variants: [...SVG_VARIANTS],
    default_variant: 'duotone',
    library: 'phosphor',
    source: SVG_CATALOG_SOURCE,
    license: SVG_CATALOG_LICENSE,
  };
});

const flowbiteRows: SvgCatalogRow[] = flowbiteIllustrations as SvgCatalogRow[];
const catalogRows = [...phosphorRows, ...flowbiteRows];

function scoreRow(row: SvgCatalogRow, query: string, tokens: string[]): number {
  const name = normalize(row.name);
  const searchable = normalize([
    row.name,
    ...row.categories,
    ...row.tags,
  ].join(' '));
  const expanded = tokens.map((token) => ({
    token,
    synonyms: portugueseSearchTerms[token] ?? [],
  }));

  let score = name === query ? 100 : name.includes(query) ? 65 : 0;
  for (const { token, synonyms } of expanded) {
    if (searchable.split(' ').includes(token)) score += name.split(' ').includes(token) ? 24 : 10;
    else if (searchable.includes(token)) score += 5;
    else if (synonyms.some((synonym) => searchable.includes(normalize(synonym)))) score += 4;
  }
  return score;
}

export function searchSvgCatalog(input: { query?: string; limit?: number; variant?: SvgVariant }) {
  const query = normalize(input.query ?? '');
  const tokens = query.split(' ').filter((token) => token.length > 1);
  const limit = Math.max(1, Math.min(input.limit ?? 8, 20));
  const variant = input.variant ?? 'duotone';

  const results = catalogRows
    .map((row) => ({ row, score: tokens.length ? scoreRow(row, query, tokens) : 1 }))
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score || a.row.name.localeCompare(b.row.name))
    .slice(0, limit)
    .map(({ row, score }) => ({
      ...row,
      svg_path: row.library === 'phosphor'
        ? `assets/${variant}/${row.slug}${variant === 'regular' ? '' : `-${variant}`}.svg`
        : row.svg_path,
      selected_variant: row.library === 'phosphor' ? variant : row.default_variant,
      score,
    }));

  return {
    query: input.query ?? '',
    source: 'outdeck-svg-catalog',
    version: `phosphor-${SVG_CATALOG_VERSION}+flowbite-illustrations`,
    libraries: [
      { name: SVG_CATALOG_SOURCE, version: SVG_CATALOG_VERSION, license: SVG_CATALOG_LICENSE, icons: phosphorRows.length },
      { name: 'themesberg/flowbite-illustrations', version: 'main', license: 'MIT', illustrations: flowbiteRows.length },
    ],
    license: 'MIT',
    total_catalog_icons: catalogRows.length,
    results,
  };
}
export function resolveSvgCatalogEntry(id:string,variant:string){
 const row=catalogRows.find(row=>row.id===id);if(!row)throw new Error('SVG catalog ID not found');
 if(row.library==='phosphor'){if(!SVG_VARIANTS.includes(variant as SvgVariant))throw new Error('SVG variant not available');return {...row,svg_path:`assets/${variant}/${row.slug}${variant==='regular'?'':`-${variant}`}.svg`};}
 return {...row,svg_path:row.variant_paths?.[variant as 'light'|'dark']??row.svg_path};
}
