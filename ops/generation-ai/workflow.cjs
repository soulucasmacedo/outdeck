const fs = require('node:fs');
const path = require('node:path');

const writers = ['Workers AI - Copy e Storyboard', 'Workers AI - Revisar copy'];
const checkers = ['Conferir resposta Workers AI - Copy', 'Conferir resposta Workers AI - Revisão'];
const nativeUrl = /^(https:\/\/api\.cloudflare\.com\/client\/v4\/accounts\/)([a-fA-F0-9]{32})(\/ai\/run\/@cf\/openai\/gpt-oss-120b)$/;

function exactKeys(value, expected, label) {
  const prototype = value && typeof value === 'object' ? Object.getPrototypeOf(value) : undefined;
  if (!value || typeof value !== 'object' || Array.isArray(value) || (prototype !== Object.prototype && prototype !== null)) throw new Error(label + ' inválida.');
  const keys = Reflect.ownKeys(value);
  if (keys.length !== expected.length || keys.some((key) => typeof key !== 'string' || !expected.includes(key))) throw new Error(label + ' deve conter somente as referências esperadas, sem tokens ou campos extras.');
}

function validateConnection(connection) {
  exactKeys(connection, ['accountId', 'authentication', 'nodeCredentialType', 'credentials'], 'Conexão de geração');
  if (typeof connection.accountId !== 'string' || !/^[a-fA-F0-9]{32}$/.test(connection.accountId)) throw new Error('Conta de geração inválida: use um ID hexadecimal de 32 caracteres.');
  if (connection.authentication !== 'predefinedCredentialType' || connection.nodeCredentialType !== 'cloudflareApi') throw new Error('A geração deve usar a credencial Cloudflare existente.');
  exactKeys(connection.credentials, ['cloudflareApi'], 'Credenciais da geração');
  const credential = connection.credentials.cloudflareApi;
  exactKeys(credential, ['id', 'name'], 'Referência Cloudflare');
  if (typeof credential.id !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(credential.id) || typeof credential.name !== 'string' || !credential.name.trim() || credential.name !== credential.name.trim() || credential.name.length > 256 || /[\x00-\x1f\x7f]/.test(credential.name)) throw new Error('Referência Cloudflare inválida: informe somente ID e nome da credencial existente.');
}

/** Switches only the n8n generation account. The chat and its server configuration are untouched. */
function switchGenerationAccount(workflow, connection) {
  validateConnection(connection);
  if (!workflow || typeof workflow !== 'object' || Array.isArray(workflow) || !Array.isArray(workflow.nodes)) throw new Error('Workflow inválido: nodes deve ser uma lista.');
  const node = (name, type) => {
    const matches = workflow.nodes.filter((item) => item && item.name === name);
    if (matches.length !== 1) throw new Error('Nó ausente ou duplicado: ' + name);
    const current = matches[0];
    if (current.type !== type || !current.parameters || typeof current.parameters !== 'object' || Array.isArray(current.parameters)) throw new Error('Tipo ou parâmetros inesperados: ' + name);
    return current;
  };
  const requests = writers.map((name) => node(name, 'n8n-nodes-base.httpRequest'));
  for (const current of requests) if (typeof current.parameters.url !== 'string' || !nativeUrl.test(current.parameters.url)) throw new Error('URL Workers AI inesperada no nó: ' + current.name);
  const gates = checkers.map((name) => node(name, 'n8n-nodes-base.code'));
  const code = fs.readFileSync(path.join(__dirname, '../incidents/20261006/provider-response.js'), 'utf8');
  new Function('$input', '$runIndex', code);

  for (const current of requests) {
    current.parameters.url = current.parameters.url.replace(nativeUrl, (_match, prefix, _account, suffix) => prefix + connection.accountId + suffix);
    current.parameters.authentication = connection.authentication;
    current.parameters.nodeCredentialType = connection.nodeCredentialType;
    delete current.parameters.genericAuthType;
    current.credentials = structuredClone(connection.credentials);
    current.retryOnFail = false;
  }
  for (const current of gates) current.parameters.jsCode = code;
  return [...writers, ...checkers];
}

module.exports = { switchGenerationAccount };
