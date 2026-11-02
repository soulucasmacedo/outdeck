// Fresh private export in, scoped draft out. Publishing is a separate operation.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const { switchGenerationAccount } = require('./workflow.cjs');
const [input, connectionFile, output] = process.argv.slice(2);
if (!input || !connectionFile || !output) throw new Error('Uso: node patch-workflow.cjs <export-atual> <conexao-existente> <private/workflow-patched.json>');
if (!path.resolve(output).split(/[\\/]/).includes('private') || path.resolve(input) === path.resolve(output)) throw new Error('Preserve a origem e grave a saída em private.');
const exported = JSON.parse(fs.readFileSync(input, 'utf8'));
if (!Array.isArray(exported) || exported.length !== 1 || exported[0].id !== 'outdeckrefv5a1005') throw new Error('Exporte somente o workflow OutDeck v5 atual.');
const workflow = exported[0], before = structuredClone(workflow);
const connection = JSON.parse(fs.readFileSync(connectionFile, 'utf8'));
const changed = switchGenerationAccount(workflow, connection);
assert.deepEqual(workflow.connections, before.connections);
assert.equal(workflow.nodes.length, before.nodes.length);
for (const original of before.nodes) {
  if (!changed.includes(original.name)) assert.deepEqual(workflow.nodes.find((node) => node.id === original.id), original);
}
workflow.versionId = crypto.randomUUID();
for (const key of ['activeVersionId', 'activeVersion', 'triggerCount', 'shared', 'createdAt', 'updatedAt']) delete workflow[key];
fs.mkdirSync(path.dirname(output), { recursive: true, mode: 0o700 });
fs.writeFileSync(output, JSON.stringify(exported, null, 2), { flag: 'wx', mode: 0o600 });
console.log(JSON.stringify({ workflow: workflow.id, changed, connections: 'preserved', credentials: 'existing_cloudflare_account', publication: 'not_performed' }));
