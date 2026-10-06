import fs from 'node:fs';

const workflow = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'))[0];
console.log(JSON.stringify({
  id: workflow.id,
  name: workflow.name,
  settings: workflow.settings,
  nodes: workflow.nodes.map(({ name, type, disabled, onError, continueOnFail, retryOnFail, maxTries, parameters }) => ({
    name, type, disabled,
    onError: onError ?? null,
    continueOnFail: continueOnFail ?? null,
    retryOnFail: retryOnFail ?? null,
    maxTries: maxTries ?? null,
    httpMethod: parameters?.method ?? null,
    url: typeof parameters?.url === 'string' ? parameters.url.replace(/\?.*$/, '') : null,
    responseBody: parameters?.responseBody ?? null,
  })),
  connections: Object.fromEntries(Object.entries(workflow.connections).map(([source, types]) => [
    source,
    Object.fromEntries(Object.entries(types).map(([type, outputs]) => [
      type,
      outputs.map((edges) => edges.map(({ node, index }) => ({ node, index }))),
    ])),
  ])),
}, null, 2));
