const fs = require('node:fs');
const crypto = require('node:crypto');

const [exportPath, promptPath, parserPath, composerPath, outputPath] = process.argv.slice(2);
if (![exportPath, promptPath, parserPath, composerPath, outputPath].every(Boolean)) {
  throw new Error('Usage: node build-cloudflare-editorial-workflow.js export.json prompt.md parser.js composer.js output.json');
}
const exported = JSON.parse(fs.readFileSync(exportPath, 'utf8'));
const workflow = Array.isArray(exported) ? exported[0] : exported;
if (!workflow?.nodes?.length || workflow.id !== '2QaYJOqfyK2WY58Q') {
  throw new Error('Expected the live OutDeck workflow export; no import was created.');
}

const prompt = fs.readFileSync(promptPath, 'utf8');
const parserCode = fs.readFileSync(parserPath, 'utf8');
const composerCode = fs.readFileSync(composerPath, 'utf8');
const removed = new Set([
  'Compositor Visual', 'Google Gemini Chat Model', 'Groq Chat Model',
  'Groq Chat Model1', 'Mistral Cloud Chat Model',
  'Postgres Chat Memory', 'Postgres Chat Memory1',
]);
workflow.nodes = workflow.nodes.filter((node) => !removed.has(node.name));
for (const key of Object.keys(workflow.connections ?? {})) {
  if (removed.has(key)) delete workflow.connections[key];
}
for (const connection of Object.values(workflow.connections ?? {})) {
  for (const channel of Object.keys(connection)) {
    connection[channel] = connection[channel].map((edges) => edges.filter((edge) => !removed.has(edge.node)));
  }
}

const byName = (name) => workflow.nodes.find((node) => node.name === name);
const planner = byName('Planejador de Narrativa');
const validator = byName('Validar presentation_spec');
const dispatch = byName('Status - DISPATCHED');
const failNode = byName('Status - FAILED (AI providers exhausted)');
if (!planner || !validator || !dispatch || !failNode) throw new Error('Required OutDeck nodes are missing.');

const model = '@cf/meta/llama-3.3-70b-instruct-fp8-fast';
const systemPrompt = prompt;
const jsonBody = '={{ { model: ' + JSON.stringify(model)
  + ', response_format: { type: "json_object" }, temperature: 0.35, max_tokens: 5000, stream: false, messages: ['
  + '{ role: "system", content: ' + JSON.stringify(systemPrompt) + ' },'
  + '{ role: "user", content: JSON.stringify({'
  + 'presentation_title: $(\'Normalizar Briefing\').item.json.presentation_title,'
  + 'objective: $(\'Normalizar Briefing\').item.json.objective,'
  + 'audience: $(\'Normalizar Briefing\').item.json.audience,'
  + 'key_message: $(\'Normalizar Briefing\').item.json.key_message,'
  + 'source_material: String($(\'Normalizar Briefing\').item.json.source_material || \'\').slice(0, 9000),'
  + 'prompt: String($(\'Normalizar Briefing\').item.json.prompt || \'\').slice(0, 12000),'
  + 'call_to_action: $(\'Normalizar Briefing\').item.json.call_to_action,'
  + 'tone: $(\'Normalizar Briefing\').item.json.tone,'
  + 'language: $(\'Normalizar Briefing\').item.json.language,'
  + 'slide_count: $(\'Normalizar Briefing\').item.json.slide_count,'
  + 'theme_config: $(\'Normalizar Briefing\').item.json.theme_config'
  + '}) } ] } }}';

const cloudflareNode = {
  id: crypto.randomUUID(),
  name: 'Workers AI - Copy e Storyboard',
  type: 'n8n-nodes-base.httpRequest',
  typeVersion: 4.4,
  position: [-240, -1120],
  onError: 'continueErrorOutput',
  retryOnFail: true,
  maxTries: 2,
  waitBetweenTries: 2500,
  notesInFlow: true,
  notes: 'Configure a URL com seu Cloudflare Account ID e selecione uma credencial HTTP Bearer criada no n8n. Prefira o modelo oficial de token Workers AI API Token; tokens customizados precisam de Workers AI - Read e Workers AI - Edit. Não cole o token neste node.',
  parameters: {
    method: 'POST',
    url: 'https://api.cloudflare.com/client/v4/accounts/REPLACE_WITH_CLOUDFLARE_ACCOUNT_ID/ai/v1/chat/completions',
    authentication: 'genericCredentialType',
    genericAuthType: 'httpBearerAuth',
    sendHeaders: true,
    headerParameters: { parameters: [{ name: 'Content-Type', value: 'application/json' }] },
    sendBody: true,
    specifyBody: 'json',
    jsonBody,
    options: {},
  },
};
workflow.nodes.push(cloudflareNode);

planner.type = 'n8n-nodes-base.code';
planner.typeVersion = 2;
planner.position = [0, -1120];
planner.onError = 'continueErrorOutput';
planner.retryOnFail = false;
planner.parameters = { mode: 'runOnceForAllItems', jsCode: parserCode };
delete planner.credentials;

const composerNode = {
  id: crypto.randomUUID(),
  name: 'Compor slides - Regras editoriais OutDeck',
  type: 'n8n-nodes-base.code',
  typeVersion: 2,
  position: [2128, -1120],
  onError: 'continueErrorOutput',
  parameters: { mode: 'runOnceForAllItems', jsCode: composerCode },
};
workflow.nodes.push(composerNode);

const oldFailName = failNode.name;
const newFailName = 'Status - FAILED (Workers AI ou validação)';
if (workflow.connections[oldFailName]) {
  workflow.connections[newFailName] = workflow.connections[oldFailName];
  delete workflow.connections[oldFailName];
}
for (const connection of Object.values(workflow.connections ?? {})) {
  for (const channel of Object.keys(connection)) {
    for (const output of connection[channel]) {
      for (const edge of output) if (edge.node === oldFailName) edge.node = newFailName;
    }
  }
}
failNode.name = newFailName;
failNode.parameters.jsonBody = "={{ { jobId: $('Normalizar Briefing').item.json.job_id, status: 'FAILED', stepName: 'FAILED', progress: 100, message: 'A narrativa, a composição editorial ou a validação do deck não foi concluída. Tente novamente.' } }}";

workflow.connections['Status - DISPATCHED'] = {
  main: [[{ node: cloudflareNode.name, type: 'main', index: 0 }]],
};
workflow.connections[cloudflareNode.name] = {
  main: [
    [{ node: planner.name, type: 'main', index: 0 }],
    [{ node: failNode.name, type: 'main', index: 0 }],
  ],
};
workflow.connections[planner.name] = {
  main: [
    [
      { node: 'Status - GENERATING OUTLINE', type: 'main', index: 0 },
      { node: 'Preparar buscas Pexels', type: 'main', index: 0 },
    ],
    [{ node: failNode.name, type: 'main', index: 0 }],
  ],
};
delete workflow.connections['Status - GENERATING OUTLINE'];
workflow.connections['Juntar SVGs'] = {
  main: [[{ node: composerNode.name, type: 'main', index: 0 }]],
};
workflow.connections[composerNode.name] = {
  main: [
    [{ node: 'Validar presentation_spec', type: 'main', index: 0 }],
    [{ node: failNode.name, type: 'main', index: 0 }],
  ],
};
workflow.connections['Validar presentation_spec'] = {
  main: [
    [{ node: 'Status - EXPANDING SLIDES', type: 'main', index: 0 }],
    [{ node: failNode.name, type: 'main', index: 0 }],
  ],
};
validator.onError = 'continueErrorOutput';

workflow.name = 'OutDeck - Workers AI + Compositor Editorial';
workflow.description = 'Workflow paralelo e inativo para teste. Workers AI gera somente copy e storyboard em JSON; regras determinísticas montam composições editoriais editáveis com Pexels, uploads, catálogo SVG, D3, cenas Three.js e patterns tiled do Cloudinary. Inspirado na gramática editorial suíça/brutalista fornecida, sem copiar templates.';
workflow.active = false;
workflow.settings = { ...(workflow.settings ?? {}), executionOrder: 'v1' };
const webhook = byName('Webhook');
webhook.parameters.path = 'pptx-generate-cloudflare-editorial';
workflow.id = crypto.randomUUID().replace(/-/g, '').slice(0, 16);
for (const field of ['createdAt','updatedAt','versionId','activeVersionId','versionCounter','triggerCount','staticData','pinData','shared','tags','versionMetadata']) {
  delete workflow[field];
}
for (const node of workflow.nodes) {
  node.id = crypto.randomUUID();
}
const nodeNames = new Set(workflow.nodes.map((node) => node.name));
for (const [source, connection] of Object.entries(workflow.connections)) {
  if (!nodeNames.has(source)) throw new Error('Dangling connection source: ' + source);
  for (const channel of Object.values(connection)) {
    for (const output of channel) {
      for (const edge of output) {
        if (!nodeNames.has(edge.node)) throw new Error('Dangling connection target: ' + edge.node);
      }
    }
  }
}
fs.writeFileSync(outputPath, JSON.stringify([workflow], null, 2));
console.log(JSON.stringify({
  name: workflow.name,
  active: workflow.active,
  nodeCount: workflow.nodes.length,
  model,
  webhookPath: webhook.parameters.path,
  removedModelNodes: removed.size,
  hasCredentialValues: Boolean(cloudflareNode.credentials),
}));
