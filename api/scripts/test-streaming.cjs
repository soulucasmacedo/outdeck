// Provider transport is mocked: these tests never read credentials or call Workers AI.
const assert = require('node:assert/strict');
const { test, after } = require('node:test');
const { completeChat, decodeJsonObject } = require('../dist/services/llm.js');
const { createReplyDecoder } = require('../dist/services/agent-stream.js');

const originalFetch = global.fetch;
const envKeys = ['WORKERS_AI_ACCOUNT_ID', 'WORKERS_AI_API_TOKEN', 'TOKEN_WORKERAI', 'WORKERS_AI_MODEL', 'WORKERS_AI_API_STYLE', 'WORKERS_AI_REASONING_EFFORT'];
const originalEnv = Object.fromEntries(envKeys.map((key) => [key, process.env[key]]));
process.env.WORKERS_AI_ACCOUNT_ID = 'test-account';
process.env.WORKERS_AI_API_TOKEN = 'test-token';
process.env.TOKEN_WORKERAI = 'test-token';
process.env.WORKERS_AI_MODEL = '@cf/openai/gpt-oss-120b';
process.env.WORKERS_AI_API_STYLE = 'openai';
process.env.WORKERS_AI_REASONING_EFFORT = 'medium';
after(() => {
  global.fetch = originalFetch;
  for (const key of envKeys) {
    if (originalEnv[key] === undefined) delete process.env[key];
    else process.env[key] = originalEnv[key];
  }
});

const messages = [{ role: 'user', content: 'Explique a direção visual, sem editar.' }];
const encoder = new TextEncoder();
const frame = (value) => `data: ${typeof value === 'string' ? value : JSON.stringify(value)}\r\n\r\n`;
function eventStream(values, { splitBytes = 7, terminal = true } = {}) {
  const bytes = encoder.encode(': heartbeat\r\n\r\n' + values.map(frame).join('') + (terminal ? frame('[DONE]') : ''));
  return new Response(new ReadableStream({
    start(controller) {
      // Split arbitrarily, including between CR/LF, JSON escapes and UTF-8 bytes.
      for (let offset = 0; offset < bytes.length; offset += splitBytes) controller.enqueue(bytes.slice(offset, offset + splitBytes));
      controller.close();
    },
  }), { headers: { 'content-type': 'text/event-stream; charset=utf-8' } });
}

test('streaming provider transport and public reply boundary', async (t) => {
  await t.test('OpenAI content streams before completion and excludes provider reasoning', async () => {
    const deltas = [];
    let calls = 0;
    global.fetch = async (url, options) => {
      calls += 1;
      assert.match(String(url), /\/ai\/v1\/chat\/completions$/);
      const input = JSON.parse(options.body);
      assert.equal(input.stream, true);
      assert.equal(input.reasoning_effort, 'medium');
      assert.deepEqual(input.response_format, { type: 'json_object' });
      return eventStream([
        { choices: [{ delta: { role: 'assistant', content: null } }] },
        { choices: [{ delta: { reasoning_content: 'PRIVATE_REASONING_NOT_FOR_UI' } }] },
        { choices: [{ delta: { content: '{"reply":"Olá, ' } }] },
        { choices: [{ delta: { content: 'direção visual 🎨!","commands":[]}' } }] },
        { choices: [], usage: { prompt_tokens: 20, completion_tokens: 10 } },
        { choices: [{ delta: {}, finish_reason: 'stop' }] },
      ], { splitBytes: 1, terminal: false });
    };
    const result = await completeChat(messages, { json: true, onDelta: (delta) => deltas.push(delta) });
    assert.equal(calls, 1);
    assert.ok(deltas.length >= 2, 'Expected genuine content deltas rather than a single final reply');
    assert.equal(deltas.join(''), result);
    assert.deepEqual(decodeJsonObject(result), { reply: 'Olá, direção visual 🎨!', commands: [] });
    assert.doesNotMatch(result, /PRIVATE_REASONING/);
  });

  await t.test('native Workers AI response chunks accept DONE and survive UTF-8 boundaries', async () => {
    const deltas = [];
    process.env.WORKERS_AI_API_STYLE = 'native';
    try {
      global.fetch = async (url, options) => {
        assert.match(String(url), /\/ai\/run\/@cf\/openai\/gpt-oss-120b$/);
        assert.equal(JSON.parse(options.body).model, undefined);
        return eventStream([
          { response: '{"reply":"A apresentação ' },
          { response: 'terá espaço e hierarquia.","commands":[]}' },
          { response: '', usage: { total_tokens: 30 } },
        ], { splitBytes: 2 });
      };
      const result = await completeChat(messages, { json: true, onDelta: (delta) => deltas.push(delta) });
      assert.equal(deltas.join(''), result);
      assert.equal(decodeJsonObject(result).reply, 'A apresentação terá espaço e hierarquia.');
    } finally { process.env.WORKERS_AI_API_STYLE = 'openai'; }
  });

  await t.test('split think tags are removed from streamed and final content', async () => {
    const deltas = [];
    global.fetch = async () => eventStream([
      { choices: [{ delta: { content: '<thi' } }] },
      { choices: [{ delta: { content: 'nk>PRIVATE_' } }] },
      { choices: [{ delta: { content: 'REASONING</th' } }] },
      { choices: [{ delta: { content: 'ink>{"reply":"Vamos conversar.","commands":[]}' } }] },
      { choices: [{ delta: {}, finish_reason: 'stop' }] },
    ]);
    const result = await completeChat(messages, { json: true, onDelta: (delta) => deltas.push(delta) });
    assert.equal(result, '{"reply":"Vamos conversar.","commands":[]}');
    assert.equal(deltas.join(''), result);
    assert.doesNotMatch(deltas.join(''), /PRIVATE|think/);
  });

  await t.test('unclosed thinking never becomes a public answer', async () => {
    const deltas = [];
    global.fetch = async () => eventStream([{ response: '<think>PRIVATE_REASONING_WITHOUT_END' }]);
    await assert.rejects(() => completeChat(messages, { onDelta: (delta) => deltas.push(delta) }), (err) => err.code === 'AI_EMPTY');
    assert.equal(deltas.join(''), '');
  });

  await t.test('reasoning-only response is empty rather than exposed', async () => {
    const deltas = [];
    global.fetch = async () => eventStream([
      { choices: [{ delta: { reasoning_content: 'PRIVATE_REASONING' } }] },
      { reasoning: 'PRIVATE_NATIVE_REASONING' },
      { choices: [{ delta: {}, finish_reason: 'stop' }] },
    ]);
    await assert.rejects(() => completeChat(messages, { onDelta: (delta) => deltas.push(delta) }), (err) => err.code === 'AI_EMPTY');
    assert.deepEqual(deltas, []);
  });

  await t.test('normal JSON response remains compatible with the streaming client', async () => {
    const deltas = [];
    global.fetch = async () => new Response(JSON.stringify({ result: { choices: [{ message: { content: '<think>PRIVATE_TAGGED_REASONING</think>{"reply":"Uma pergunta primeiro.","commands":[]}', reasoning_content: 'PRIVATE' }, finish_reason: 'stop' }] } }), { headers: { 'content-type': 'application/json' } });
    const result = await completeChat(messages, { json: true, onDelta: (delta) => deltas.push(delta) });
    assert.equal(deltas.join(''), result);
    assert.equal(decodeJsonObject(result).reply, 'Uma pergunta primeiro.');
    assert.doesNotMatch(result, /PRIVATE/);
  });

  await t.test('daily quota fails once instead of restarting the stream', async () => {
    let calls = 0;
    global.fetch = async () => {
      calls += 1;
      return new Response(JSON.stringify({ errors: [{ code: 3036, message: 'daily free allocation of 10,000 neurons exhausted' }] }), { status: 429, headers: { 'content-type': 'application/json' } });
    };
    await assert.rejects(() => completeChat(messages, { onDelta() {} }), (err) => err.code === 'AI_QUOTA');
    assert.equal(calls, 1);
  });

  await t.test('EOF without a completion marker rejects even syntactically valid JSON', async () => {
    let calls = 0;
    global.fetch = async () => { calls += 1; return eventStream([{ response: '{"reply":"Ainda não confirmado.","commands":[]}' }], { terminal: false }); };
    await assert.rejects(() => completeChat(messages, { json: true, onDelta() {} }), (err) => err.code === 'AI_STREAM_INTERRUPTED');
    assert.equal(calls, 1, 'A partial answer must not be replayed automatically');
  });

  await t.test('finish_reason length rejects a truncated proposal', async () => {
    global.fetch = async () => eventStream([
      { choices: [{ delta: { content: '{"reply":"Parcial' } }] },
      { choices: [{ delta: {}, finish_reason: 'length' }] },
    ]);
    await assert.rejects(() => completeChat(messages, { json: true, onDelta() {} }), (err) => err.code === 'AI_LENGTH');
  });

  await t.test('broken body after a visible delta is not retried', async () => {
    let calls = 0;
    const deltas = [];
    global.fetch = async () => {
      calls += 1;
      let first = true;
      return new Response(new ReadableStream({
        pull(controller) {
          if (first) { first = false; controller.enqueue(encoder.encode(frame({ response: '{"reply":"Comecei' }))); }
          else controller.error(new Error('Simulated connection lost'));
        },
      }), { headers: { 'content-type': 'text/event-stream' } });
    };
    await assert.rejects(() => completeChat(messages, { onDelta: (delta) => deltas.push(delta) }));
    assert.equal(calls, 1);
    assert.equal(deltas.join(''), '{"reply":"Comecei');
  });

  await t.test('already cancelled request makes no provider call', async () => {
    const controller = new AbortController();
    controller.abort();
    let calls = 0;
    global.fetch = async () => { calls += 1; throw new Error('Must not fetch'); };
    await assert.rejects(() => completeChat(messages, { signal: controller.signal, onDelta() {} }), (err) => err.code === 'AI_CANCELLED');
    assert.equal(calls, 0);
  });

  await t.test('stop aborts a live stream after the first public content chunk', async () => {
    const controller = new AbortController();
    let calls = 0;
    let cancellationObserved = false;
    global.fetch = async (_url, options) => {
      calls += 1;
      return new Response(new ReadableStream({
        start(stream) {
          options.signal.addEventListener('abort', () => { cancellationObserved = true; stream.error(options.signal.reason); }, { once: true });
          stream.enqueue(encoder.encode(frame({ response: '{"reply":"Iniciando' })));
        },
      }), { headers: { 'content-type': 'text/event-stream' } });
    };
    await assert.rejects(() => completeChat(messages, { signal: controller.signal, onDelta: () => controller.abort() }), (err) => err.code === 'AI_CANCELLED');
    assert.equal(calls, 1);
    assert.equal(cancellationObserved, true);
  });

  await t.test('reply decoder exposes only the top-level reply and decodes split escapes', () => {
    const deltas = [];
    const decoder = createReplyDecoder((delta) => deltas.push(delta));
    const reply = 'Uma direção clara.\n\n**Título** com "aspas", barra \\ e foguete 🚀.';
    const json = JSON.stringify({ commands: [{ args: { reply: 'NESTED_PRIVATE', text: 'COMMAND_PRIVATE' } }], metadata: { reply: 'ALSO_PRIVATE' }, reply })
      .replace('🚀', '\\uD83D\\uDE80');
    for (const char of '```json\n' + json + '\n```') decoder.push(char);
    assert.equal(decoder.content, reply);
    assert.equal(deltas.join(''), reply);
    assert.doesNotMatch(deltas.join(''), /PRIVATE|commands|metadata/);
  });

  await t.test('reply decoder streams a partial reply without leaking later commands', () => {
    const deltas = [];
    const decoder = createReplyDecoder((delta) => deltas.push(delta));
    decoder.push('{"reply":"Podemos ');
    assert.equal(deltas.join(''), 'Podemos ');
    decoder.push('usar mais espaço.","commands":[{"args":{"text":"HIDDEN"}}]}');
    assert.equal(decoder.content, 'Podemos usar mais espaço.');
    assert.doesNotMatch(deltas.join(''), /HIDDEN/);
    decoder.reset();
    assert.equal(decoder.content, '');
    deltas.length = 0;
    decoder.push('{"reply":"Proposta revisada.","commands":[]}');
    assert.equal(deltas.join(''), 'Proposta revisada.');
  });
});
