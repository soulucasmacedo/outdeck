// Browser UI contract test. All API, OAuth and model responses are synthetic.
// Run from pptx-studio/apps/web after npm run build; no remote credentials required.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { readFile, writeFile, mkdir, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { resolve, join, sep, extname } from 'node:path';

const web = resolve('dist'), repo = resolve('../../..'), out = join(repo, 'tmp/browser-conversation');
const id = '11111111-2222-4333-8444-555555555555';
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let turn = 0, stopObserved = false;
const modes = [], errors = [];
const server = createServer(async (req, res) => {
  try {
    const pathname = new URL(req.url, 'http://localhost').pathname;
    if (pathname === '/favicon.ico') { res.writeHead(204); res.end(); return; }
    const json = (data) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(data)); };
    if (pathname.endsWith('/chat') && req.method === 'POST') {
      const parts = []; for await (const part of req) parts.push(part);
      const body = JSON.parse(Buffer.concat(parts).toString()); modes.push(body.mode); turn += 1;
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' });
      const send = (event, data) => { if (!res.destroyed) res.write(`event: ${event}\r\ndata: ${JSON.stringify(data)}\r\n\r\n`); };
      const messageId = `reply-${turn}`;
      send('session', { sessionId: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee' });
      send('status', { text: 'Avaliando a narrativa…' });
      send('activity', { id: 'analysis', label: 'Comparando direções visuais', status: 'running' });
      if (turn === 1) {
        send('assistant_delta', { messageId, delta: '**Direção sugerida**\n\n' });
        await sleep(1000);
        send('assistant_delta', { messageId, delta: '- Comece pela decisão que o público precisa tomar.\n' });
        await sleep(1000);
        const content = '**Direção sugerida**\n\n- Comece pela decisão que o público precisa tomar.\n- Use um gráfico para sustentar a recomendação.\n\nQuer explorar um caminho mais editorial?\n\n<script>window.chatUnsafe=true</script> [link bloqueado](javascript:alert)';
        send('activity', { id: 'analysis', label: 'Comparando direções visuais', status: 'complete' });
        send('message', { id: messageId, content }); send('done', {}); res.end();
      } else if (turn === 2) {
        send('assistant_delta', { messageId, delta: 'Vou comparar duas possibilidades de narrativa.' });
        await new Promise((resolve) => { const timer = setTimeout(resolve, 10000); res.on('close', () => { clearTimeout(timer); stopObserved = true; resolve(); }); });
        if (!res.destroyed) { send('message', { id: messageId, content: 'Resposta que deveria ter sido interrompida.' }); send('done', {}); res.end(); }
      } else if (turn === 3) {
        send('assistant_delta', { messageId, delta: 'Este trecho chegou antes da falha de conexão.' });
        await sleep(450); res.destroy();
      } else {
        send('assistant_delta', { messageId, delta: 'Proposta ainda não confirmada.' });
        await sleep(200);
        send('message', { id: messageId, content: 'Não foi possível aplicar: a versão do documento mudou.', error: true, errorCode: 'VERSION_CONFLICT' });
        send('error', { messageId, code: 'VERSION_CONFLICT', message: 'Não foi possível aplicar: a versão do documento mudou.' });
        send('done', {}); res.end();
      }
      return;
    }
    if (pathname.startsWith('/api/')) {
      if (pathname.endsWith('/document')) return json({ status: 'empty' });
      if (pathname.endsWith('/chat')) return json({ sessionId: null, messages: [] });
      if (pathname === '/api/v1/overview') return json({ totals: { projects: 0, presentations: 0, activeJobs: 0, completedJobs: 0, failedJobs: 0, storageBytes: 0 }, statusCounts: {}, recentJobs: [] });
      if (pathname === '/api/v1/studio/config') return json({ families: [], limits: {}, media: {} });
      if (pathname.includes(`/presentations/${id}`)) return json({ presentation: { id, activeJobId: null } });
      return json({ items: [], meta: { limit: 24, offset: 0, total: 0 } });
    }
    const file = resolve(web, `.${decodeURIComponent(pathname === '/' ? '/index.html' : pathname)}`);
    assert.ok(file.startsWith(web + sep));
    const types = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.wasm': 'application/wasm', '.ttf': 'font/ttf' };
    res.writeHead(200, { 'content-type': types[extname(file)] || 'application/octet-stream' }); res.end(await readFile(file));
  } catch (error) {
    if (res.headersSent) res.destroy(); else { res.writeHead(500); res.end('Synthetic UI test server failed'); }
    errors.push(error.message);
  }
});

let browser, ws;
const profile = join(out, `profile-${Date.now()}`);
try {
  await mkdir(profile, { recursive: true });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const executable = [process.env.OUTDECK_BROWSER, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/usr/bin/chromium', '/usr/bin/google-chrome'].filter(Boolean).find(existsSync);
  assert.ok(executable, 'Set OUTDECK_BROWSER to a Chromium executable');
  browser = spawn(executable, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', 'about:blank'], { windowsHide: true, stdio: 'ignore' });
  let targets;
  for (let i = 0; i < 100; i += 1) {
    try { const debugPort = Number((await readFile(join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0]); targets = await (await fetch(`http://127.0.0.1:${debugPort}/json/list`)).json(); if (targets.some((target) => target.type === 'page')) break; } catch { /* browser startup */ }
    await sleep(100);
  }
  assert.ok(targets?.some((target) => target.type === 'page'), 'Browser did not start');
  ws = new WebSocket(targets.find((target) => target.type === 'page').webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  let sequence = 0; const pending = new Map();
  ws.onmessage = (event) => { const message = JSON.parse(event.data); if (message.id) { const request = pending.get(message.id); if (request) { pending.delete(message.id); message.error ? request.reject(new Error(message.error.message)) : request.resolve(message.result); } } else if (message.method === 'Runtime.exceptionThrown') errors.push(message.params.exceptionDetails.text); };
  const cdp = (method, params = {}) => new Promise((resolve, reject) => { const messageId = ++sequence; pending.set(messageId, { resolve, reject }); ws.send(JSON.stringify({ id: messageId, method, params })); });
  const evaluate = async (expression) => { const result = await cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }); if (result.exceptionDetails) throw new Error(result.exceptionDetails.text); return result.result?.value; };
  const wait = async (expression) => { const started = Date.now(); while (Date.now() - started < 15000) { if (await evaluate(`Boolean(${expression})`)) return; await sleep(60); } throw new Error(`UI timeout: ${expression}`); };
  const send = async (text) => { await evaluate("document.querySelector('.studio-chat-input textarea').focus()"); await cdp('Input.insertText', { text }); await evaluate("document.querySelector('.studio-chat-input').requestSubmit()"); };
  await cdp('Runtime.enable'); await cdp('Page.enable');
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1600, height: 1000, deviceScaleFactor: 1, mobile: false });
  const record = { id: 'synthetic-ui-user', email: 'synthetic@local.test', nome: 'Teste sintético', verified: true, status: 'ativo', collectionName: 'users_copylot' };
  const token = `e30.${Buffer.from(JSON.stringify({ id: record.id, type: 'auth', exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64url')}.synthetic`;
  await cdp('Page.addScriptToEvaluateOnNewDocument', { source: `localStorage.setItem('pocketbase_auth',JSON.stringify({token:${JSON.stringify(token)},record:${JSON.stringify(record)}}));const original=window.fetch;window.fetch=(url,init)=>String(url).includes('pocketbase.figueira.cloud')?Promise.resolve(new Response(JSON.stringify({token:${JSON.stringify(token)},record:${JSON.stringify(record)}}),{headers:{'content-type':'application/json'}})):original(url,init);` });
  await cdp('Page.navigate', { url: `http://127.0.0.1:${port}/#/studio/${id}` });
  await wait("document.querySelector('.studio-chat-mode button') && document.querySelector('.studio-chat-empty')");
  await evaluate("[...document.querySelectorAll('.studio-chat-mode button')].find(b=>b.textContent.includes('Conversar')).click()");
  await send('Como melhorar a narrativa?');
  await wait("document.querySelector('.studio-msg.streaming')?.textContent.includes('Direção sugerida') && document.querySelector('[aria-label=\"Interromper resposta\"]')");
  assert.equal(modes[0], 'discuss');
  assert.ok(await evaluate("document.querySelector('.studio-message-draft')?.textContent.includes('preparação')"));
  await writeFile(join(out, 'streaming.png'), Buffer.from((await cdp('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
  await wait("!document.querySelector('.studio-msg.streaming') && document.querySelectorAll('.studio-chat-content li').length===2");
  assert.equal(await evaluate("document.querySelectorAll('.studio-msg.assistant').length"), 1);
  assert.equal(await evaluate("document.querySelectorAll('.studio-chat-content script,.studio-chat-content a').length"), 0);
  assert.equal(await evaluate('window.chatUnsafe'), undefined);
  await writeFile(join(out, 'conversation.png'), Buffer.from((await cdp('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
  await send('Compare os caminhos');
  await wait("document.querySelector('.studio-msg.streaming')?.textContent.includes('duas possibilidades')");
  await evaluate("document.querySelector('[aria-label=\"Interromper resposta\"]').click()");
  await wait("!document.querySelector('[aria-label=\"Interromper resposta\"]') && document.querySelector('.studio-message-interrupted')");
  assert.ok(stopObserved, 'Stop did not disconnect the upstream stream');
  assert.ok(await evaluate("document.querySelector('.studio-chat-list').textContent.includes('duas possibilidades')"));
  await evaluate("[...document.querySelectorAll('.studio-chat-mode button')].find(b=>b.textContent.includes('Criar e editar')).click()");
  await send('Teste uma falha de conexão');
  await wait("document.querySelector('.studio-msg.error')?.textContent.includes('conexão foi interrompida')");
  assert.ok(await evaluate("document.querySelector('.studio-chat-list').textContent.includes('trecho chegou antes da falha')"));
  assert.equal(modes[2], 'auto');
  const beforeError = await evaluate("document.querySelectorAll('.studio-msg.assistant').length");
  await send('Teste um conflito de versão');
  await wait("[...document.querySelectorAll('.studio-msg.error')].some(e=>e.textContent.includes('versão do documento mudou')) && !document.querySelector('[aria-label=\"Interromper resposta\"]')");
  assert.equal(await evaluate("[...document.querySelectorAll('.studio-msg.error')].filter(e=>e.textContent.includes('versão do documento mudou')).length"), 1, 'Persisted error and error event produced duplicate rows');
  assert.equal(await evaluate("document.querySelectorAll('.studio-msg.assistant').length"), beforeError + 1);
  await cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await sleep(200);
  assert.ok(await evaluate("document.querySelector('.studio-chat').scrollWidth<=document.querySelector('.studio-chat').clientWidth"), 'Chat overflows mobile width');
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ status: 'passed', streaming: true, draftReceipt: true, discussMode: true, stop: true, partialPreserved: true, errorDeduplicated: true, safeMarkdown: true, mobileWidth: true, screenshots: out }));
} finally {
  ws?.close(); browser?.kill(); await new Promise((resolve) => server.close(resolve));
  await sleep(500);
  if (profile.startsWith(out + sep) && out.startsWith(join(repo, 'tmp') + sep)) await rm(profile, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 }).catch(() => {});
}
