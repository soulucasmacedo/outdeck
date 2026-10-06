type D3Visual = {
  id: string;
  visual_type: 'network' | 'flow' | 'radial' | 'area';
  title: string;
  alt_text: string;
  nodes?: Array<{ id: string; label: string; visual_weight: 'focal' | 'secondary' | 'supporting' }>;
  links?: Array<{ source: string; target: string; visual_weight: 'subtle' | 'regular' | 'strong' }>;
  categories?: string[];
  series?: Array<{ name: string; values: number[] }>;
  colors: string[];
};

type D3Module = Record<string, any>;
type DynamicImport = (specifier: string) => Promise<any>;

const importModule = new Function('specifier', 'return import(specifier)') as DynamicImport;
let d3Promise: Promise<D3Module> | undefined;

async function d3(): Promise<D3Module> {
  d3Promise ??= importModule('d3');
  return d3Promise;
}

const WIDTH = 960;
const HEIGHT = 540;
const xml = (value: string): string => value.replace(/[&<>"']/g, (char) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;',
}[char] as string));
const colorHex = (value: string): string => `#${value.replace(/^#/, '')}`;
const safeId = (value: string): string => value.replace(/[^a-zA-Z0-9_-]/g, '-');
const nodeRadius = (weight: string): number => weight === 'focal' ? 28 : weight === 'supporting' ? 13 : 20;

function shell(id: string, title: string, altText: string, children: string): string {
  const token = safeId(id);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}" role="img" aria-labelledby="${token}-title ${token}-desc"><title id="${token}-title">${xml(title || 'Visualização D3 do OutDeck')}</title><desc id="${token}-desc">${xml(altText || title || 'Diagrama vetorial gerado com D3.js')}</desc><defs><linearGradient id="${token}-stroke" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#F2D6B3"/><stop offset="48%" stop-color="#A94E60"/><stop offset="100%" stop-color="#493039"/></linearGradient><radialGradient id="${token}-glow"><stop offset="0%" stop-color="#D88773" stop-opacity=".24"/><stop offset="100%" stop-color="#D88773" stop-opacity="0"/></radialGradient><filter id="${token}-shadow" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="8"/></filter></defs><ellipse cx="480" cy="278" rx="420" ry="245" fill="url(#${token}-glow)"/>${children}</svg>`;
}

function renderNetwork(visual: D3Visual, d3m: D3Module, colors: string[], fontFamily: string): string {
  const sourceNodes = (visual.nodes ?? []).map((node, index) => ({ ...node, index }));
  const nodes = sourceNodes.map((node, index) => ({
    ...node,
    x: 480 + Math.cos(index * 2.39996) * 120,
    y: 270 + Math.sin(index * 2.39996) * 95,
  }));
  const links = (visual.links ?? []).map((link) => ({ ...link }));
  const simulation = d3m.forceSimulation(nodes)
    .force('link', d3m.forceLink(links).id((node: { id: string }) => node.id).distance(160).strength(0.38))
    .force('charge', d3m.forceManyBody().strength(-330))
    .force('center', d3m.forceCenter(480, 275))
    .force('collide', d3m.forceCollide((node: { visual_weight: string }) => nodeRadius(node.visual_weight) + 18).iterations(3))
    .randomSource(d3m.randomLcg(0.327));
  simulation.stop();
  for (let tick = 0; tick < 240; tick += 1) simulation.tick();

  const path = d3m.linkHorizontal().x((point: any) => point.x).y((point: any) => point.y);
  const edgeMarkup = links.map((link: any, index: number) => {
    const d = path(link);
    if (!d) return '';
    const stroke = colors[(index + 1) % colors.length];
    const width = link.visual_weight === 'strong' ? 4.5 : link.visual_weight === 'subtle' ? 1.3 : 2.6;
    return `<path d="${d}" fill="none" stroke="${stroke}" stroke-opacity=".56" stroke-width="${width}" stroke-linecap="round"/><path d="${d}" fill="none" stroke="#F7EDE0" stroke-opacity=".32" stroke-width=".7" stroke-dasharray="2 10"/>`;
  }).join('');
  const nodeMarkup = nodes.map((node: any, index: number) => {
    const x = Math.max(64, Math.min(WIDTH - 64, node.x));
    const y = Math.max(70, Math.min(HEIGHT - 50, node.y));
    const r = nodeRadius(node.visual_weight);
    const fill = colors[index % colors.length];
    return `<g><circle cx="${x}" cy="${y}" r="${r + 13}" fill="${fill}" opacity=".12" filter="url(#${safeId(visual.id)}-shadow)"/><circle cx="${x}" cy="${y}" r="${r}" fill="${fill}" stroke="#F7EDE0" stroke-opacity=".86" stroke-width="2.4"/><circle cx="${x - r * .28}" cy="${y - r * .3}" r="${Math.max(2, r * .2)}" fill="#FFFFFF" opacity=".72"/><text x="${x}" y="${y + r + 23}" text-anchor="middle" fill="#382824" font-family="${xml(fontFamily)}, sans-serif" font-size="17" font-weight="600">${xml(node.label || node.id)}</text></g>`;
  }).join('');
  return shell(visual.id, visual.title, visual.alt_text, `<g>${edgeMarkup}${nodeMarkup}</g>`);
}

function renderFlow(visual: D3Visual, d3m: D3Module, colors: string[], fontFamily: string): string {
  const nodes = visual.nodes ?? [];
  const x = d3m.scalePoint().domain(nodes.map((node) => node.id)).range([110, 850]).padding(0.5);
  const positions = nodes.map((node, index) => ({
    ...node,
    x: x(node.id),
    y: HEIGHT / 2 + Math.sin((index / Math.max(1, nodes.length - 1)) * Math.PI * 2 - Math.PI / 2) * 62,
  }));
  const byId = new Map(positions.map((node) => [node.id, node]));
  const links = visual.links?.length
    ? visual.links
    : nodes.slice(0, -1).map((node, index) => ({ source: node.id, target: nodes[index + 1].id, visual_weight: 'regular' as const }));
  const linkPath = d3m.linkHorizontal().x((point: any) => point.x).y((point: any) => point.y);
  const edgeMarkup = links.map((link, index) => {
    const source = byId.get(link.source);
    const target = byId.get(link.target);
    if (!source || !target) return '';
    const d = linkPath({ source, target });
    const stroke = colors[index % colors.length];
    return `<path d="${d}" fill="none" stroke="${stroke}" stroke-opacity=".3" stroke-width="20" stroke-linecap="round"/><path d="${d}" fill="none" stroke="url(#${safeId(visual.id)}-stroke)" stroke-opacity=".95" stroke-width="3" stroke-linecap="round" stroke-dasharray="7 8"/>`;
  }).join('');
  const nodeMarkup = positions.map((node, index) => {
    const fill = colors[index % colors.length];
    return `<g><circle cx="${node.x}" cy="${node.y}" r="33" fill="${fill}" fill-opacity=".13"/><circle cx="${node.x}" cy="${node.y}" r="22" fill="#FBF4EA" stroke="${fill}" stroke-width="3"/><circle cx="${node.x}" cy="${node.y}" r="7" fill="${fill}"/><text x="${node.x}" y="${node.y + 64}" text-anchor="middle" fill="#382824" font-family="${xml(fontFamily)}, sans-serif" font-size="17" font-weight="600">${xml(node.label || node.id)}</text></g>`;
  }).join('');
  return shell(visual.id, visual.title, visual.alt_text, `<g>${edgeMarkup}${nodeMarkup}</g>`);
}

function renderRadial(visual: D3Visual, d3m: D3Module, colors: string[], fontFamily: string): string {
  const nodes = visual.nodes ?? [];
  const angle = d3m.scalePoint().domain(nodes.map((node) => node.id)).range([0, Math.PI * 2]).padding(0.3);
  const positions = nodes.map((node, index) => ({
    ...node,
    angle: angle(node.id) ?? index * Math.PI * 2 / nodes.length,
    radius: 162 + (index % 2) * 22,
  }));
  const linkRadial = d3m.linkRadial().angle((point: any) => point.angle).radius((point: any) => point.radius);
  const links = visual.links?.length
    ? visual.links
    : nodes.map((node, index) => ({ source: nodes[0].id, target: nodes[(index + 1) % nodes.length].id, visual_weight: 'regular' as const })).slice(1);
  const byId = new Map(positions.map((node) => [node.id, node]));
  const edgeMarkup = links.map((link, index) => {
    const source = byId.get(link.source);
    const target = byId.get(link.target);
    if (!source || !target) return '';
    return `<path d="${linkRadial({ source, target })}" transform="translate(480 270)" fill="none" stroke="${colors[index % colors.length]}" stroke-opacity=".43" stroke-width="2.2"/>`;
  }).join('');
  const nodeMarkup = positions.map((node, index) => {
    const x = 480 + Math.sin(node.angle) * node.radius;
    const y = 270 - Math.cos(node.angle) * node.radius;
    const r = nodeRadius(node.visual_weight);
    return `<g><circle cx="${x}" cy="${y}" r="${r + 10}" fill="${colors[index % colors.length]}" opacity=".14"/><circle cx="${x}" cy="${y}" r="${r}" fill="${colors[index % colors.length]}" stroke="#FBF4EA" stroke-width="2"/><text x="${x}" y="${y + r + 22}" text-anchor="middle" fill="#382824" font-family="${xml(fontFamily)}, sans-serif" font-size="15" font-weight="600">${xml(node.label || node.id)}</text></g>`;
  }).join('');
  const rings = [82, 126, 174].map((r, index) => `<circle cx="480" cy="270" r="${r}" fill="none" stroke="${colors[index % colors.length]}" stroke-opacity=".18" stroke-width="1" stroke-dasharray="2 9"/>`).join('');
  return shell(visual.id, visual.title, visual.alt_text, `<g>${rings}${edgeMarkup}${nodeMarkup}<circle cx="480" cy="270" r="34" fill="#F4E7D8" stroke="url(#${safeId(visual.id)}-stroke)" stroke-width="3"/><circle cx="480" cy="270" r="10" fill="${colors[0]}"/></g>`);
}

function renderArea(visual: D3Visual, d3m: D3Module, colors: string[], fontFamily: string): string {
  const categories = visual.categories ?? [];
  const series = visual.series ?? [];
  const margin = { top: 52, right: 54, bottom: 58, left: 64 };
  const x = d3m.scalePoint().domain(categories).range([margin.left, WIDTH - margin.right]).padding(0.1);
  const allValues = series.flatMap((item) => item.values);
  const maxValue = d3m.max(allValues) ?? 1;
  const minValue = d3m.min(allValues) ?? 0;
  const y = d3m.scaleLinear().domain([Math.min(0, minValue), maxValue || 1]).nice().range([HEIGHT - margin.bottom, margin.top]);
  const area = d3m.area()
    .x((point: any) => x(categories[point.index]))
    .y0(HEIGHT - margin.bottom)
    .y1((point: any) => y(point.value))
    .curve(d3m.curveCatmullRom.alpha(0.6));
  const line = d3m.line()
    .x((point: any) => x(categories[point.index]))
    .y((point: any) => y(point.value))
    .curve(d3m.curveCatmullRom.alpha(0.6));
  const seriesMarkup = series.map((item, seriesIndex) => {
    const points = item.values.map((value, index) => ({ value, index }));
    const color = colors[seriesIndex % colors.length];
    const areaPath = area(points);
    const linePath = line(points);
    const dots = points.map((point) => `<circle cx="${x(categories[point.index])}" cy="${y(point.value)}" r="4.5" fill="${color}" stroke="#FBF4EA" stroke-width="2"/>`).join('');
    return `<path d="${areaPath}" fill="${color}" fill-opacity=".13"/><path d="${linePath}" fill="none" stroke="${color}" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>${dots}`;
  }).join('');
  const gridValues = y.ticks(4);
  const grid = gridValues.map((value: number) => `<line x1="${margin.left}" y1="${y(value)}" x2="${WIDTH - margin.right}" y2="${y(value)}" stroke="#A78A78" stroke-opacity=".16"/><text x="${margin.left - 12}" y="${y(value) + 5}" text-anchor="end" fill="#806D61" font-family="${xml(fontFamily)}, sans-serif" font-size="13">${xml(d3m.format('~s')(value))}</text>`).join('');
  const labels = categories.map((label) => `<text x="${x(label)}" y="${HEIGHT - 22}" text-anchor="middle" fill="#806D61" font-family="${xml(fontFamily)}, sans-serif" font-size="13">${xml(label)}</text>`).join('');
  const legend = series.map((item, index) => `<g transform="translate(${margin.left + index * 190},26)"><circle r="5" fill="${colors[index % colors.length]}"/><text x="12" y="5" fill="#382824" font-family="${xml(fontFamily)}, sans-serif" font-size="14">${xml(item.name)}</text></g>`).join('');
  return shell(visual.id, visual.title, visual.alt_text, `<g>${legend}${grid}${seriesMarkup}${labels}</g>`);
}

export async function renderD3Visual(visual: D3Visual, themeColors: string[], fontFamily = 'Manrope'): Promise<string> {
  const d3m = await d3();
  const colors = (visual.colors.length ? visual.colors : themeColors).map(colorHex);
  if (visual.visual_type === 'network') return renderNetwork(visual, d3m, colors, fontFamily);
  if (visual.visual_type === 'flow') return renderFlow(visual, d3m, colors, fontFamily);
  if (visual.visual_type === 'radial') return renderRadial(visual, d3m, colors, fontFamily);
  return renderArea(visual, d3m, colors, fontFamily);
}
