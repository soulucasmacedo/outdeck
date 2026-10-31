// Synthetic acceptance against the real isolated stage and Workers AI.
// Only PocketBase OAuth is mocked. Service credentials stay in this process.
// Run from the repo root with the current frontend dist already built.
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { readFile, writeFile, mkdir, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { resolve, join, sep, extname } from 'node:path';
import { createHash } from 'node:crypto';
import { once } from 'node:events';

const repo = process.cwd(), web = resolve(repo, 'pptx-studio/apps/web/dist');
const out = resolve(repo, 'tmp/browser-conversation-live');
const presentationId = '23f36361-60a6-4f61-a255-be8a5415c3f2';
const remote = '/root/outdeck-release-20261031/reliability-20261031';
const ssh = 'C:/Windows/System32/OpenSSH/ssh.exe';
const config = execFileSync(ssh, ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=10', 'vps', `cat ${remote}/stage-api.env`], { encoding: 'utf8', windowsHide: true });
const token = /^OUTDECK_API_TOKEN=(.+)$/m.exec(config)?.[1].trim();
assert.ok(token, 'Isolated stage service configuration missing');
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const fingerprint = (deck) => createHash('sha256').update(JSON.stringify(deck)).digest('hex');
const tunnel = spawn(ssh, ['-N', '-L', '127.0.0.1:18095:127.0.0.1:8094', '-o', 'ExitOnForwardFailure=yes', '-o', 'BatchMode=yes', 'vps'], { windowsHide: true, stdio: 'ignore' });
const errors = [];
let chatStarted = 0, firstDelta = 0, chatChunks = 0, deltaEvents = 0, finalEvents = 0, requestedMode;
async function backend(path) {
  const response = await fetch(`http://127.0.0.1:18095/api/v1${path}`, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(15000) });
  assert.ok(response.ok, `Isolated stage HTTP ${response.status}`); return response.json();
}
const server = createServer(async (req, res) => {
  const abort = new AbortController();
  res.once('close', () => abort.abort());
  try {
    const pathname = new URL(req.url, 'http://localhost').pathname;
    if (pathname === '/favicon.ico') { res.writeHead(204); res.end(); return; }
    if (pathname.startsWith('/api/') || pathname === '/health') {
      const parts = []; for await (const part of req) parts.push(part);
      const body = parts.length ? Buffer.concat(parts) : undefined;
      const isChat = pathname.endsWith('/chat') && req.method === 'POST';
      if (isChat) { requestedMode = JSON.parse(body.toString()).mode; chatStarted = Date.now(); }
      const upstream = await fetch(`http://127.0.0.1:18095${req.url}`, {
        method: req.method, signal: abort.signal,
        headers: { authorization: `Bearer ${token}`, accept: isChat ? 'text/event-stream' : 'application/json', ...(body ? { 'content-type': 'application/json' } : {}) },
        ...(body ? { body } : {}),
      });
      res.writeHead(upstream.status, { 'content-type': upstream.headers.get('content-type') || 'application/json', 'cache-control': 'no-store, no-transform' });
      // Relay bytes as they arrive. Buffering arrayBuffer() here would hide streaming.
      let observed = ''; const decoder = new TextDecoder();
      for await (const chunk of upstream.body) {
        if (isChat) {
          chatChunks += 1; observed += decoder.decode(chunk, { stream: true });
          let boundary;
          while ((boundary = observed.indexOf('\n\n')) >= 0) {
            const frame = observed.slice(0, boundary); observed = observed.slice(boundary + 2);
            const event = /^event: (.+)$/m.exec(frame)?.[1];
            if (event === 'assistant_delta') { deltaEvents += 1; if (!firstDelta) firstDelta = Date.now(); }
            if (event === 'message') finalEvents += 1;
          }
        }
        if (!res.write(chunk)) await once(res, 'drain', { signal: abort.signal });
      }
      res.end(); return;
    }
    const file = resolve(web, `.${decodeURIComponent(pathname === '/' ? '/index.html' : pathname)}`);
    assert.ok(file.startsWith(web + sep), 'Invalid static path');
    const types = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.wasm': 'application/wasm', '.ttf': 'font/ttf' };
    const data = await readFile(file);
    res.writeHead(200, { 'content-type': types[extname(file)] || 'application/octet-stream' }); res.end(data);
  } catch (error) {
    if (abort.signal.aborted) return;
    if (res.headersSent) res.destroy(); else { res.writeHead(error.code === 'ENOENT' ? 404 : 502); res.end('Isolated QA proxy unavailable'); }
    errors.push(error.name || 'ProxyError');
  }
});

let browser, ws, captureFailure;
const profile = join(out, `profile-${Date.now()}`);
try {
  await mkdir(profile, { recursive: true });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  for (let attempt = 0; ; attempt += 1) { try { await backend('/me'); break; } catch (error) { if (attempt >= 30 || tunnel.exitCode !== null) throw error; await sleep(200); } }
  const before = await backend(`/presentations/${presentationId}/document`);
  const chartSlide = before.deck.slides.findIndex((slide) => slide.elements.some((element) => element.type === 'chart'));
  assert.ok(chartSlide >= 0, 'Synthetic stage deck has no chart');
  const executable = [process.env.OUTDECK_BROWSER, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].filter(Boolean).find(existsSync);
  assert.ok(executable, 'No Chromium browser installed');
  browser = spawn(executable, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', 'about:blank'], { windowsHide: true, stdio: 'ignore' });
  let targets;
  for (let attempt = 0; attempt < 100; attempt += 1) {
    try { const debugPort = Number((await readFile(join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0]); targets = await (await fetch(`http://127.0.0.1:${debugPort}/json/list`)).json(); if (targets.some((target) => target.type === 'page')) break; } catch { /* browser startup */ }
    await sleep(100);
  }
  assert.ok(targets?.some((target) => target.type === 'page'), 'Browser did not start');
  ws = new WebSocket(targets.find((target) => target.type === 'page').webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  let sequence = 0; const pending = new Map();
  ws.onmessage = (event) => { const message = JSON.parse(event.data); if (message.id) { const request = pending.get(message.id); if (request) { pending.delete(message.id); message.error ? request.reject(new Error(message.error.message)) : request.resolve(message.result); } } else if (message.method === 'Runtime.exceptionThrown') errors.push(message.params.exceptionDetails.text); };
  const cdp = (method, params = {}) => new Promise((resolve, reject) => { const id = ++sequence; pending.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params })); });
  const evaluate = async (expression) => { const result = await cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }); if (result.exceptionDetails) throw new Error(result.exceptionDetails.text); return result.result?.value; };
  const wait = async (expression, timeout = 30000) => { const started = Date.now(); while (Date.now() - started < timeout) { if (await evaluate(`Boolean(${expression})`)) return; await sleep(60); } throw new Error('UI acceptance condition timed out'); };
  captureFailure = async () => writeFile(join(out, 'failure.png'), Buffer.from((await cdp('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
  await cdp('Runtime.enable'); await cdp('Page.enable');
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1600, height: 1000, deviceScaleFactor: 1, mobile: false });
  const record = { id: 'synthetic-stage-ui', email: 'stage@local.test', nome: 'Validação isolada', verified: true, status: 'ativo', collectionName: 'users_copylot' };
  const fakeToken = `e30.${Buffer.from(JSON.stringify({ id: record.id, type: 'auth', exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64url')}.synthetic`;
  await cdp('Page.addScriptToEvaluateOnNewDocument', { source: `localStorage.setItem('pocketbase_auth',JSON.stringify({token:${JSON.stringify(fakeToken)},record:${JSON.stringify(record)}}));const original=window.fetch;window.fetch=(url,init)=>String(url).includes('pocketbase.figueira.cloud')?Promise.resolve(new Response(JSON.stringify({token:${JSON.stringify(fakeToken)},record:${JSON.stringify(record)}}),{headers:{'content-type':'application/json'}})):original(url,init);` });
  await cdp('Page.navigate', { url: `http://127.0.0.1:${port}/#/studio/${presentationId}` });
  await wait(`document.querySelectorAll('.studio-strip-card').length===${before.deck.slides.length} && document.querySelector('canvas')`);
  await evaluate(`document.querySelectorAll('.studio-strip-card')[${chartSlide}].click()`);
  await wait("Number(document.querySelector('canvas')?.dataset.loadedTextures)>0", 90000);
  const baseline = await evaluate("document.querySelectorAll('.studio-msg.assistant').length");
  await evaluate(`window.__liveChat={updates:[],last:'',partialBeforeComplete:false};new MutationObserver(()=>{const row=document.querySelector('.studio-msg.streaming');const content=row?.querySelector('.studio-chat-content')?.textContent||'';if(content&&document.querySelector('[aria-label="Interromper resposta"]')){window.__liveChat.partialBeforeComplete=true;if(content!==window.__liveChat.last){window.__liveChat.updates.push({ms:performance.now(),chars:content.length});window.__liveChat.last=content;}}}).observe(document.querySelector('.studio-chat-list'),{subtree:true,childList:true,characterData:true});`);
  await evaluate("[...document.querySelectorAll('.studio-chat-mode button')].find(b=>b.textContent.includes('Conversar')).click()");
  await evaluate("document.querySelector('.studio-chat-input textarea').focus()");
  await cdp('Input.insertText', { text: 'Qual é o objetivo deste deck e qual o próximo passo? Responda em duas frases.' });
  await evaluate("document.querySelector('.studio-chat-input').requestSubmit()");
  console.log(JSON.stringify({ status: 'running', chartTextureLoaded: true }));
  await wait(`document.querySelectorAll('.studio-msg.assistant').length>${baseline} && !document.querySelector('[aria-label="Interromper resposta"]')`, 240000);
  const completedAt = Date.now();
  const observed = await evaluate('({partial:window.__liveChat.partialBeforeComplete,updates:window.__liveChat.updates.length})');
  const finalCount = await evaluate("document.querySelectorAll('.studio-msg.assistant').length");
  const finalError = await evaluate("document.querySelector('.studio-msg.assistant:last-of-type')?.classList.contains('error')");
  const after = await backend(`/presentations/${presentationId}/document`);
  await sleep(250);
  await writeFile(join(out, 'conversation.png'), Buffer.from((await cdp('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
  assert.equal(requestedMode, 'discuss');
  assert.ok(observed.partial, 'No text was visible before the final receipt');
  assert.ok(observed.updates > 1, 'Streaming produced fewer than two visible DOM updates');
  assert.equal(finalCount, baseline + 1, 'Final receipt duplicated the assistant message');
  assert.equal(finalError, false, 'Real agent returned an error');
  assert.equal(after.version, before.version, 'Discuss mode changed the deck version');
  assert.equal(fingerprint(after.deck), fingerprint(before.deck), 'Discuss mode changed the document');
  assert.ok(deltaEvents > 1 && finalEvents === 1, 'Proxy did not observe incremental deltas followed by one receipt');
  assert.deepEqual(errors, []);
  const result = { status: 'passed', chartTextureLoaded: true, discussMode: true, partialBeforeFinal: true, visibleUpdates: observed.updates, deltaEvents, chatChunks, finalMessages: finalEvents, deckUnchanged: true, firstDeltaMs: firstDelta - chatStarted, totalMs: completedAt - chatStarted };
  await writeFile(join(out, 'result.json'), JSON.stringify(result, null, 2) + '\n');
  console.log(JSON.stringify(result));
} catch (error) {
  await captureFailure?.().catch(() => {});
  throw error;
} finally {
  ws?.close(); browser?.kill(); tunnel.kill();
  server.closeAllConnections(); await new Promise((resolve) => server.close(resolve));
  await sleep(500);
  if (profile.startsWith(out + sep) && out.startsWith(join(repo, 'tmp') + sep)) await rm(profile, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 }).catch(() => {});
}
