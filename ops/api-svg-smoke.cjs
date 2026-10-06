'use strict';

async function search(query) {
  const baseUrl = process.env.API_URL || 'http://127.0.0.1:8084';
  const url = new URL('/internal/design/svg/search', baseUrl);
  url.searchParams.set('q', query);
  url.searchParams.set('limit', '6');
  url.searchParams.set('variant', 'duotone');
  const response = await fetch(url, {
    headers: { 'X-Internal-Token': process.env.INTERNAL_API_TOKEN || '' },
  });
  const body = await response.json();
  if (!response.ok || !Array.isArray(body.results)) {
    throw new Error(`SVG search failed for ${query}: HTTP ${response.status}`);
  }
  return body;
}

async function main() {
  const [brain, brainstorming] = await Promise.all([
    search('brain'),
    search('brainstorming'),
  ]);
  if (!brain.results.some((item) => item.id === 'phosphor:brain')) {
    throw new Error('Phosphor query did not return phosphor:brain');
  }
  if (!brainstorming.results.some((item) => item.id === 'flowbite:group-brainstorming')) {
    throw new Error('Flowbite query did not return group-brainstorming');
  }
  console.log(JSON.stringify({
    result: 'passed',
    http: 200,
    totalCatalogAssets: brain.total_catalog_icons,
    phosphorMatch: 'phosphor:brain',
    flowbiteMatch: 'flowbite:group-brainstorming',
  }));
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
