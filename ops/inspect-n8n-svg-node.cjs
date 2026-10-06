'use strict';

const fs = require('node:fs');

const file = process.argv[2] || '/tmp/outdeck-flow-v3.json';
const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
const workflows = Array.isArray(raw) ? raw : [raw];
const workflow = workflows.find((entry) => entry.id === '2QaYJOqfyK2WY58Q');
if (!workflow) throw new Error('OutDeck workflow export is missing');
const node = workflow.nodes.find((entry) => entry.name === 'Buscar SVGs');
if (!node) throw new Error('Buscar SVGs node is missing');

const params = node.parameters || {};
const headers = params.headerParameters?.parameters || params.headers?.parameters || [];
console.log(JSON.stringify({
  workflow: workflow.name,
  active: workflow.active ?? null,
  nodeUrl: params.url,
  hasHeaderParameters: Array.isArray(headers),
  headers: headers.map((header) => {
    const value = typeof header.value === 'string' ? header.value : '';
    return {
      name: header.name,
      valueLength: value.length,
      isExpression: value.startsWith('='),
      isInternalTokenHeader: String(header.name || '').toLowerCase() === 'x-internal-token',
    };
  }),
}));
