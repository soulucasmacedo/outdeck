'use strict';

const fs = require('node:fs');

async function main() {
  const raw = JSON.parse(fs.readFileSync('/tmp/outdeck-flow-v3.json', 'utf8'));
  const workflows = Array.isArray(raw) ? raw : [raw];
  const workflow = workflows.find((entry) => entry.id === '2QaYJOqfyK2WY58Q');
  if (!workflow?.active) throw new Error('OutDeck workflow is not active');
  const node = workflow.nodes.find((entry) => entry.name === 'Buscar SVGs');
  if (!node) throw new Error('Buscar SVGs node is missing');
  const headers = node.parameters.headerParameters?.parameters || [];
  const token = headers.find((entry) => String(entry.name).toLowerCase() === 'x-internal-token')?.value;
  if (typeof token !== 'string' || !token) throw new Error('Workflow internal header is missing');

  async function search(query) {
    const url = new URL(node.parameters.url);
    url.searchParams.set('q', query);
    url.searchParams.set('limit', '6');
    url.searchParams.set('variant', 'duotone');
    const response = await fetch(url, { headers: { 'X-Internal-Token': token } });
    const body = await response.json();
    if (!response.ok || !Array.isArray(body.results)) throw new Error(`SVG search returned HTTP ${response.status}`);
    return body;
  }

  const [brain, brainstorming] = await Promise.all([search('brain'), search('brainstorming')]);
  if (!brain.results.some((item) => item.id === 'phosphor:brain')) throw new Error('Phosphor match is missing');
  if (!brainstorming.results.some((item) => item.id === 'flowbite:group-brainstorming')) throw new Error('Flowbite match is missing');
  console.log(JSON.stringify({
    result: 'passed',
    workflow: workflow.name,
    active: workflow.active,
    endpoint: node.parameters.url,
    catalogAssets: brain.total_catalog_icons,
    phosphorMatch: 'phosphor:brain',
    flowbiteMatch: 'flowbite:group-brainstorming',
  }));
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
