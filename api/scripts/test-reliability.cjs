// Run ONLY against an isolated schema clone. No real provider requests are made.
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { test, after } = require('node:test');
const db = require('../dist/db/index.js');
const { applyToDocument, loadDocument, undoDocument, redoDocument, startExport } = require('../dist/services/documents.js');
const { runAgentTurn, describeElement,checkRestyleContent,chatHistory } = require('../dist/services/agent.js');
const { processExportQueue } = require('../dist/services/export-queue.js');
const { authorizeMutation } = require('../dist/authorization.js');
const { buildServer } = require('../dist/server.js');

const database = new URL(process.env.DATABASE_URL).pathname.slice(1);
assert.match(database, /^outdeck_reliability_test_[a-z0-9_]+$/, 'Refusing to run against a non-test database');
process.env.EXPORT_WORKER_DISABLED = '1';
process.env.WORKERS_AI_ACCOUNT_ID = 'test';
process.env.WORKERS_AI_API_TOKEN = 'test';
process.env.INTERNAL_API_TOKEN = 'internal-test';
process.env.OUTDECK_API_TOKEN = 'service-test';
process.env.PROCESSOR_URL = 'https://processor.test';
process.env.PROCESSOR_TOKEN = 'test';
const originalFetch = global.fetch;
const silent = { warn() {}, error() {}, info() {} };
const principal = { kind: 'user', id: randomUUID(), email: 'owner@test.local', name: 'Test owner', role: 'member' };
let presentationId, projectId, sessionId, server;
after(async () => { global.fetch = originalFetch; if (server) await server.close(); await db.closePool(); });
const command = (slide, text) => ({ type: 'text.set', args: { slide_id: slide, element_id: `text-${slide}`, text } });
const response = (body, status=200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const sseBytes = (data) => new TextEncoder().encode(`data: ${typeof data === 'string' ? data : JSON.stringify(data)}\r\n\r\n`);
const streamHeaders = { 'content-type': 'text/event-stream; charset=utf-8' };
function fakeAI(outputs, onCall) {
  let calls = 0;
  global.fetch = async (url, options) => {
    assert.match(String(url), /api\.cloudflare\.com/);
    const input = JSON.parse(options.body);
    if (onCall) await onCall(input,calls);
    const next = outputs[calls++];
    assert.ok(next, 'Unexpected additional AI call');
    return next.quota ? response({ errors: [{ message: 'daily free allocation of 10,000 neurons exhausted' }] },429)
      : response({ result: { response: JSON.stringify(next) } });
  };
  return () => calls;
}

test('document, plan, authorization and durable export integration', async (t) => {
  await db.query('TRUNCATE TABLE users CASCADE');
  await db.query("INSERT INTO users(email,password_hash,name,role) VALUES ('admin@test.local','test','Test admin','admin')");
  await db.query("INSERT INTO users(id,email,password_hash,name,role) VALUES ($1,$2,'test','Test owner','member')", [principal.id,principal.email]);
  const project = await db.query("INSERT INTO projects(user_id,name) VALUES ($1,'Reliability isolated test') RETURNING id", [principal.id]);
  projectId = project.rows[0].id;
  const presentation = await db.query("INSERT INTO presentations(project_id,title) VALUES ($1,'Test deck') RETURNING id", [projectId]);
  presentationId = presentation.rows[0].id;
  const deck = { schema: 'outdeck.deck/2', title: 'Test deck', size: { w:12192000,h:6858000 },
    theme: { font_display:'Anton',font_header:'Poppins',font_body:'Manrope',design_family:'brand_mono',background_color:'FFFFFF' },
    slides: ['s1','s2','s3'].map((id,index) => ({ id,title:`Slide ${index+1}`,layout_type:'freeform',speaker_notes:'',elements:[
      { id:`text-${id}`,type:'text',text:`Original ${id}`,font_size:24,color:'000000',bold:false,italic:false,align:'left',valign:'top',margin:0,
        frame:{x:300000,y:300000,w:6000000,h:900000},style:{z_index:1,rotation:0,opacity:1} }
    ] })) };
  await db.query('INSERT INTO documents(presentation_id,doc) VALUES ($1,$2)', [presentationId,JSON.stringify(deck)]);
  server = buildServer();
  await server.ready();

  await t.test('chart context retains exact series, categories and options', () => {
    const chart = { ...deck.slides[0].elements[0],type:'chart',chart_type:'bar',categories:['Jan','Fev'],series:[{name:'Receita',values:[123.5,456]}],target_value:500 };
    const brief = describeElement(chart,false);
    assert.deepEqual(brief.series,chart.series);
    assert.deepEqual(brief.categories,chart.categories);
    assert.equal(brief.target_value,500);
    assert.throws(()=>checkRestyleContent(deck,[command('s1','Lost original content')],'s1'),err=>err.code==='CONTENT_CHANGED');
  });

  let planId;
  await t.test('quota stops the whole plan and preserves committed steps', async () => {
    const count = fakeAI([
      { reply:'Ajustando',summary:'Pedido teste',commands:[{type:'theme.update',args:{patch:{font_display:'Barlow Condensed'}}}],plan:['s1','s2','s3'].map(slide_id => ({slide_id,instruction:'Atualizar titulo'})) },
      { commands:[command('s1','Agente s1')] }, { quota:true },
    ]);
    const events=[];
    await runAgentTurn({ fastify:server,presentationId,principal,message:'Atualize os titulos',authorization:'Bearer service-test',emit:(event,data)=>events.push({event,data}) });
    assert.equal(count(),3);
    const plan = (await db.query('SELECT * FROM agent_plans WHERE presentation_id=$1',[presentationId])).rows[0];
    planId=plan.id; sessionId=plan.session_id;
    assert.equal(plan.status,'paused'); assert.equal(plan.error_code,'AI_QUOTA'); assert.equal(plan.next_step,2);
    assert.equal(events.at(-1).data.planId,planId);
    const state=await loadDocument(presentationId);
    assert.equal(state.version,2); assert.equal(state.deck.slides[0].elements[0].text,'Agente s1');
    assert.equal(state.deck.slides[1].elements[0].text,'Original s2');
  });

  await t.test('resume skips completed steps; grouped undo preserves interleaved user edit', async () => {
    await applyToDocument(presentationId,{commands:[command('s1','Manual s1')],actor:'user',actorId:principal.id,baseVersion:2});
    const count=fakeAI([{commands:[command('s2','Agente s2')]},{commands:[command('s3','Agente s3')]}]);
    await runAgentTurn({fastify:server,presentationId,principal,planId,message:'Retomar',authorization:'Bearer service-test',emit(){}});
    assert.equal(count(),2);
    assert.equal((await db.query('SELECT status FROM agent_plans WHERE id=$1',[planId])).rows[0].status,'completed');
    let state=await loadDocument(presentationId);
    assert.equal(state.deck.slides[0].elements[0].text,'Manual s1');
    state=await undoDocument(presentationId,principal.id);
    assert.equal(state.deck.slides[0].elements[0].text,'Manual s1');
    assert.equal(state.deck.slides[1].elements[0].text,'Original s2');
    assert.equal(state.deck.slides[2].elements[0].text,'Original s3');
    state=await redoDocument(presentationId,principal.id);
    assert.equal(state.deck.slides[1].elements[0].text,'Agente s2');
  });

  await t.test('agent response from a stale version does not overwrite user changes', async () => {
    const current=await loadDocument(presentationId);
    fakeAI([{reply:'Feito',commands:[command('s1','Stale agent')]}],async()=>{
      await applyToDocument(presentationId,{commands:[command('s1','Concurrent user')],actor:'user',baseVersion:current.version});
    });
    const events=[];
    await runAgentTurn({fastify:server,presentationId,principal,message:'Alterar titulo',authorization:'Bearer service-test',emit:(event,data)=>events.push({event,data})});
    assert.equal((await loadDocument(presentationId)).deck.slides[0].elements[0].text,'Concurrent user');
    assert.ok(events.some(e=>e.event==='error'));
  });

  await t.test('owner/admin mutation policy and public command boundary', async () => {
    const request={principal,method:'POST',routeOptions:{url:'/api/v1/presentations/:id/document/ops'},params:{id:presentationId}};
    assert.equal(await authorizeMutation(request),true);
    assert.equal(await authorizeMutation({...request,principal:{...principal,id:randomUUID()}}),false);
    assert.equal(await authorizeMutation({...request,principal:{...principal,id:randomUUID(),role:'admin'}}),true);
    assert.equal(await authorizeMutation({...request,principal:{...principal,role:'viewer'}}),false);
    assert.equal(await authorizeMutation({...request,method:'GET',principal:{...principal,id:randomUUID()}}),true);
    const current=await loadDocument(presentationId);
    const result=await server.inject({method:'POST',url:`/api/v1/presentations/${presentationId}/document/ops`,headers:{authorization:'Bearer service-test'},payload:{base_version:current.version,commands:[{type:'slide.restore_content',args:{slide_id:'s1',slide:deck.slides[0]}}]}});
    assert.equal(result.statusCode,422);
  });

  await t.test('repeating an uncertain save is idempotent, including stale version', async () => {
    const state=await loadDocument(presentationId),requestId=randomUUID();
    const input={commands:[command('s1','Concurrent user')],actor:'user',actorId:principal.id,baseVersion:state.version,requestId};
    const first=await applyToDocument(presentationId,input);
    const replay=await applyToDocument(presentationId,input);
    assert.equal(replay.version,first.version);
    await assert.rejects(()=>applyToDocument(presentationId,{...input,commands:[command('s1','Different')] }),err=>err.code==='OPERATION_CONFLICT');
  });

  await t.test('concurrent agent turns are rejected before another provider call', async () => {
    let entered,release;
    const started=new Promise(resolve=>{entered=resolve;});
    const gate=new Promise(resolve=>{release=resolve;});
    const count=fakeAI([{reply:'Nenhuma mudanca',commands:[]}],async()=>{entered();await gate;});
    const first=runAgentTurn({fastify:server,presentationId,principal,message:'Leia o deck',authorization:'Bearer service-test',emit(){}});
    await started;
    const events=[];
    await runAgentTurn({fastify:server,presentationId,principal,message:'Outro pedido',authorization:'Bearer service-test',emit:(event,data)=>events.push({event,data})});
    assert.ok(events.some(e=>e.event==='error'));
    release(); await first;
    assert.equal(count(),1);
  });

  await t.test('restyle uses current edited document and saves a checkpoint', async () => {
    const state=await loadDocument(presentationId);
    const count=fakeAI([{reply:'Novo estilo',restyle:{design_family:'rounded_brand'}},
      ...['s1','s2','s3'].map(slide=>({commands:[{type:'slide.update',args:{slide_id:slide,patch:{background_color:'F4EDE2'}}}]}))]);
    await runAgentTurn({fastify:server,presentationId,principal,message:'Troque o estilo',authorization:'Bearer service-test',emit(){}});
    assert.equal(count(),4);
    const next=await loadDocument(presentationId);
    assert.equal(next.deck.theme.design_family,'rounded_brand');
    assert.equal(next.deck.slides[0].elements[0].text,state.deck.slides[0].elements[0].text);
    assert.equal((await db.query("SELECT count(*)::int AS n FROM document_checkpoints WHERE presentation_id=$1 AND reason='before_restyle'",[presentationId])).rows[0].n,1);
  });

  await t.test('export persists the exact version, retries, and reuses a completed render', async () => {
    const state=await loadDocument(presentationId);
    await assert.rejects(()=>startExport(server,presentationId,principal.id,state.version-1),err=>err.code==='VERSION_CONFLICT');
    const {jobId}=await startExport(server,presentationId,principal.id,state.version);
    const saved=(await db.query('SELECT * FROM export_tasks WHERE job_id=$1',[jobId])).rows[0];
    assert.equal(saved.snapshot.deck.slides[0].elements[0].text,'Concurrent user');
    await applyToDocument(presentationId,{commands:[command('s1','Changed after export')],actor:'user',baseVersion:state.version});
    let fetches=0,callbacks=0;
    global.fetch=async (url,options)=>{
      assert.match(String(url),/processor\.test/);
      assert.deepEqual(JSON.parse(options.body),saved.render_request);
      return ++fetches===1 ? response({},503) : response({status:'completed',artifacts:[]});
    };
    const fakeServer={log:silent,inject:async({payload})=>{
      if (++callbacks===1) return {statusCode:503};
      const body=JSON.parse(payload);
      await db.query("UPDATE jobs SET status='COMPLETED' WHERE id=$1",[body.jobId]);
      return {statusCode:200};
    }};
    process.env.EXPORT_WORKER_DISABLED='0';
    await processExportQueue(fakeServer);
    assert.equal((await db.query('SELECT state FROM export_tasks WHERE job_id=$1',[jobId])).rows[0].state,'pending');
    await db.query("UPDATE export_tasks SET state='running',lease_until=NOW()-INTERVAL '1 minute' WHERE job_id=$1",[jobId]);
    await processExportQueue(fakeServer);
    assert.ok((await db.query('SELECT render_result FROM export_tasks WHERE job_id=$1',[jobId])).rows[0].render_result);
    await db.query('UPDATE export_tasks SET run_at=NOW() WHERE job_id=$1',[jobId]);
    await processExportQueue(fakeServer);
    assert.equal(fetches,2); assert.equal(callbacks,2);
    assert.equal((await db.query('SELECT state FROM export_tasks WHERE job_id=$1',[jobId])).rows[0].state,'completed');
    process.env.EXPORT_WORKER_DISABLED='1';
  });

  await t.test('failed notification remains recoverable without repeating a permanent render failure', async () => {
    const state=await loadDocument(presentationId);
    const {jobId}=await startExport(server,presentationId,principal.id,state.version);
    let fetches=0,callbacks=0;
    global.fetch=async()=>{fetches++;return response({},422);};
    const fakeServer={log:silent,inject:async({payload})=>{
      if(++callbacks===1) return {statusCode:503};
      await db.query("UPDATE jobs SET status='FAILED' WHERE id=$1",[JSON.parse(payload).jobId]);
      return {statusCode:200};
    }};
    process.env.EXPORT_WORKER_DISABLED='0';
    await processExportQueue(fakeServer);
    let task=(await db.query('SELECT * FROM export_tasks WHERE job_id=$1',[jobId])).rows[0];
    assert.equal(task.state,'pending');assert.ok(task.failure_message);
    await db.query('UPDATE export_tasks SET run_at=NOW() WHERE job_id=$1',[jobId]);
    await processExportQueue(fakeServer);
    task=(await db.query('SELECT * FROM export_tasks WHERE job_id=$1',[jobId])).rows[0];
    assert.equal(task.state,'failed');assert.equal(fetches,1);assert.equal(callbacks,2);
    process.env.EXPORT_WORKER_DISABLED='1';
  });

  await t.test('discuss mode ignores commands, restyle, plans and generation proposed by the model', async () => {
    const before = await loadDocument(presentationId);
    const beforeCounts = (await db.query(`SELECT
      (SELECT count(*) FROM document_ops WHERE presentation_id=$1) AS ops,
      (SELECT count(*) FROM agent_plans WHERE presentation_id=$1) AS plans,
      (SELECT count(*) FROM document_checkpoints WHERE presentation_id=$1) AS checkpoints,
      (SELECT count(*) FROM jobs WHERE presentation_id=$1) AS jobs`, [presentationId])).rows[0];
    const actions = [
      { commands: [command('s1', 'UNREQUESTED_EDIT')] },
      { restyle: { design_family: 'pitch_orange', reason: 'UNREQUESTED_STYLE' } },
      { plan: [{ slide_id: 's1', instruction: 'UNREQUESTED_PLAN' }] },
      { generate: { title: 'UNREQUESTED_DECK', design_family: 'brand_mono' } },
    ];
    for (const action of actions) {
      const events = [];
      const count = fakeAI([{ reply: 'Podemos discutir a hierarquia antes de alterar o deck.', ...action }]);
      await runAgentTurn({ fastify: server, presentationId, principal, mode: 'discuss',
        message: 'Quero conversar sobre a direção visual.', authorization: 'Bearer service-test', emit: (event, data) => events.push({ event, data }) });
      assert.equal(count(), 1);
      assert.equal(events.some(({ event }) => event === 'document' || event === 'job' || event === 'error'), false);
      assert.ok(events.some(({ event, data }) => event === 'message' && data.content.includes('discutir a hierarquia')));
      const after = await loadDocument(presentationId);
      assert.equal(after.version, before.version);
      assert.deepEqual(after.deck, before.deck);
    }
    const afterCounts = (await db.query(`SELECT
      (SELECT count(*) FROM document_ops WHERE presentation_id=$1) AS ops,
      (SELECT count(*) FROM agent_plans WHERE presentation_id=$1) AS plans,
      (SELECT count(*) FROM document_checkpoints WHERE presentation_id=$1) AS checkpoints,
      (SELECT count(*) FROM jobs WHERE presentation_id=$1) AS jobs`, [presentationId])).rows[0];
    assert.deepEqual(afterCounts, beforeCounts);
  });

  await t.test('discuss mode on an empty presentation cannot trigger generation', async () => {
    const emptyId = (await db.query("INSERT INTO presentations(project_id,title) VALUES ($1,'Empty conversation test') RETURNING id", [projectId])).rows[0].id;
    let generationCalls = 0;
    const noGenerationServer = { log: server.log, inject: async () => { generationCalls += 1; throw new Error('Discuss mode attempted to generate'); } };
    const count = fakeAI([{ reply: 'Vamos definir público e objetivo antes de criar.', generate: {
      title: 'Unexpected generation', objective: 'Test', audience: 'Test', keyMessage: 'Test', sourceMaterial: 'Synthetic test',
      design_family: 'brand_mono', design_reason: 'Test', slideCount: 3,
    } }]);
    const events = [];
    await runAgentTurn({ fastify: noGenerationServer, presentationId: emptyId, principal, mode: 'discuss',
      message: 'Vamos discutir uma ideia de apresentação.', authorization: 'Bearer service-test', emit: (event, data) => events.push({ event, data }) });
    assert.equal(count(), 1);
    assert.equal(generationCalls, 0);
    assert.equal((await db.query('SELECT count(*)::int AS n FROM documents WHERE presentation_id=$1', [emptyId])).rows[0].n, 0);
    assert.equal((await db.query('SELECT count(*)::int AS n FROM jobs WHERE presentation_id=$1', [emptyId])).rows[0].n, 0);
    assert.equal(events.some(({ event }) => event === 'job' || event === 'document' || event === 'error'), false);
    assert.ok(events.some(({ event, data }) => event === 'message' && data.content.includes('público e objetivo')));
  });

  await t.test('SSE emits public reply deltas before completion and finalizes the same message id', async () => {
    const before = await loadDocument(presentationId);
    const events = [];
    let release, observed;
    const gate = new Promise((resolve) => { release = resolve; });
    const firstDelta = new Promise((resolve) => { observed = resolve; });
    let providerFinished = false, sawEarlyDelta = false, calls = 0;
    const reply = 'Podemos reforçar a hierarquia.\n\n**Direção:** mais espaço e menos ruído.';
    const proposal = JSON.stringify({ reply, commands: [command('s1', 'PRIVATE_COMMAND_JSON')] });
    const split = proposal.indexOf('hierarquia') + 'hierarquia'.length;
    global.fetch = async (url) => {
      assert.match(String(url), /api\.cloudflare\.com/);
      calls += 1;
      let part = 0;
      return new Response(new ReadableStream({
        async pull(stream) {
          if (part++ === 0) {
            stream.enqueue(sseBytes({ choices: [{ delta: { reasoning_content: 'PRIVATE_MODEL_REASONING' } }] }));
            stream.enqueue(sseBytes({ choices: [{ delta: { content: proposal.slice(0, split) } }] }));
            return;
          }
          await gate;
          providerFinished = true;
          stream.enqueue(sseBytes({ choices: [{ delta: { content: proposal.slice(split) } }] }));
          stream.enqueue(sseBytes({ choices: [{ delta: {}, finish_reason: 'stop' }] }));
          stream.enqueue(sseBytes('[DONE]'));
          stream.close();
        },
      }), { headers: streamHeaders });
    };
    const turn = runAgentTurn({ fastify: server, presentationId, principal, mode: 'discuss',
      message: 'Como podemos melhorar a direção visual?', authorization: 'Bearer service-test', emit: (event, data) => {
        events.push({ event, data });
        if (event === 'assistant_delta') { sawEarlyDelta ||= !providerFinished; observed(); }
      } });
    let timeout;
    try {
      await Promise.race([firstDelta, new Promise((_, reject) => { timeout = setTimeout(() => reject(new Error('No public delta before provider completion')), 2000); })]);
      assert.equal(providerFinished, false);
    } finally {
      clearTimeout(timeout);
      release();
      await turn;
    }
    assert.equal(calls, 1);
    assert.equal(sawEarlyDelta, true);
    const deltas = events.filter(({ event }) => event === 'assistant_delta');
    const final = events.filter(({ event }) => event === 'message').at(-1)?.data;
    assert.ok(deltas.length > 0);
    const id = deltas[0].data.messageId;
    assert.ok(id);
    assert.ok(deltas.every(({ data }) => data.messageId === id));
    assert.equal(final.id ?? final.messageId, id);
    assert.equal(deltas.map(({ data }) => data.delta).join(''), reply);
    assert.equal(final.content, reply);
    assert.ok(events.findIndex(({ event }) => event === 'assistant_delta') < events.findIndex(({ event }) => event === 'message'));
    assert.doesNotMatch(JSON.stringify(events), /PRIVATE_COMMAND_JSON|PRIVATE_MODEL_REASONING/);
    const after = await loadDocument(presentationId);
    assert.equal(after.version, before.version);
    assert.deepEqual(after.deck, before.deck);
  });

  await t.test('cancelling an unfinished provider response records cancellation without document changes', async () => {
    const before = await loadDocument(presentationId);
    const abort = new AbortController();
    const events = [];
    let calls = 0;
    global.fetch = async (url, options) => {
      assert.match(String(url), /api\.cloudflare\.com/);
      calls += 1;
      return new Response(new ReadableStream({
        start(stream) {
          options.signal.addEventListener('abort', () => stream.error(options.signal.reason), { once: true });
          // The JSON itself is complete, but the provider never confirmed completion.
          stream.enqueue(sseBytes({ choices: [{ delta: { content: JSON.stringify({ reply: 'Vou ajustar o título.', commands: [command('s1', 'MUST_NOT_COMMIT')] }) } }] }));
        },
      }), { headers: streamHeaders });
    };
    await runAgentTurn({ fastify: server, presentationId, principal, mode: 'auto', signal: abort.signal,
      message: 'Ajuste o título do slide 1.', authorization: 'Bearer service-test', emit: (event, data) => {
        events.push({ event, data });
        if (event === 'assistant_delta') abort.abort();
      } });
    assert.equal(calls, 1);
    assert.equal(abort.signal.aborted, true);
    assert.ok(events.some(({ data }) => data.code === 'AI_CANCELLED' || data.errorCode === 'AI_CANCELLED'));
    assert.equal(events.some(({ event }) => event === 'document'), false);
    const after = await loadDocument(presentationId);
    assert.equal(after.version, before.version);
    assert.deepEqual(after.deck, before.deck);
  });

  await t.test('continuar nossa conversa without a pending plan stays conversational', async () => {
    assert.equal((await db.query("SELECT count(*)::int AS n FROM agent_plans WHERE presentation_id=$1 AND status IN ('paused','running')", [presentationId])).rows[0].n, 0);
    const before = await loadDocument(presentationId);
    const count = fakeAI([{ reply: 'Claro. Podemos aprofundar a hierarquia e o ritmo dos slides.', commands: [] }]);
    const events = [];
    await runAgentTurn({ fastify: server, presentationId, principal, mode: 'auto',
      message: 'continuar nossa conversa sobre a hierarquia', authorization: 'Bearer service-test', emit: (event, data) => events.push({ event, data }) });
    assert.equal(count(), 1);
    assert.equal(events.some(({ event }) => event === 'error'), false);
    assert.ok(events.some(({ event, data }) => event === 'message' && data.content.includes('aprofundar')));
    assert.doesNotMatch(JSON.stringify(events), /NO_PENDING_PLAN/);
    assert.equal((await loadDocument(presentationId)).version, before.version);
  });

  await t.test('cancelling between plan steps preserves the committed slide and pauses before another model call', async () => {
    const before = await loadDocument(presentationId);
    const abort = new AbortController();
    const count = fakeAI([
      { reply: 'Vou ajustar dois slides.', summary: 'Cancellation boundary test', commands: [], plan: [
        { slide_id: 's1', instruction: 'Atualizar o título do slide 1.' },
        { slide_id: 's2', instruction: 'Atualizar o título do slide 2.' },
      ] },
      { commands: [command('s1', 'Committed before cancellation')] },
    ]);
    const events = [];
    await runAgentTurn({ fastify: server, presentationId, principal, mode: 'auto', signal: abort.signal,
      message: 'Atualize os títulos dos slides 1 e 2.', authorization: 'Bearer service-test', emit: (event, data) => {
        events.push({ event, data });
        if (event === 'document') abort.abort();
      } });
    assert.equal(count(), 2, 'Cancellation must not request the next slide from the model');
    const after = await loadDocument(presentationId);
    assert.equal(after.version, before.version + 1);
    assert.equal(after.deck.slides[0].elements[0].text, 'Committed before cancellation');
    assert.deepEqual(after.deck.slides[1], before.deck.slides[1]);
    assert.deepEqual(after.deck.slides[2], before.deck.slides[2]);
    const plan = (await db.query('SELECT * FROM agent_plans WHERE presentation_id=$1 ORDER BY created_at DESC LIMIT 1', [presentationId])).rows[0];
    assert.equal(plan.status, 'paused');
    assert.equal(plan.error_code, 'AI_CANCELLED');
    assert.equal(plan.next_step, 2);
    assert.ok(events.some(({ event, data }) => event === 'message' && data.planId === plan.id));
  });

  await t.test('long conversation reload returns the latest 200 messages in stable chronological order', async () => {
    const historyId = (await db.query("INSERT INTO presentations(project_id,title) VALUES ($1,'Long synthetic conversation test') RETURNING id", [projectId])).rows[0].id;
    const historySessionId = (await db.query('INSERT INTO chat_sessions(presentation_id,user_id) VALUES ($1,$2) RETURNING id', [historyId, principal.id])).rows[0].id;
    const messages = Array.from({ length: 205 }, (_, index) => ({
      id: randomUUID(), role: 'assistant', content: `Synthetic message ${index}`, metadata: {},
      created_at: new Date(Date.UTC(2026, 0, 1) + index * 1000).toISOString(),
    }));
    const receipt = { messageId: messages[204].id, planId: randomUUID(), planStatus: 'paused', errorCode: 'AI_CANCELLED' };
    messages[204].metadata = receipt;
    await db.query(`INSERT INTO chat_messages(id,session_id,role,content,metadata,created_at)
      SELECT item.id,$2::uuid,item.role,item.content,item.metadata,item.created_at
      FROM jsonb_to_recordset($1::jsonb) AS item(id uuid,role text,content text,metadata jsonb,created_at timestamptz)`, [JSON.stringify(messages), historySessionId]);
    const history = await chatHistory(historyId);
    assert.equal(history.sessionId, historySessionId);
    assert.equal(history.messages.length, 200);
    assert.equal(history.messages[0].content, 'Synthetic message 5');
    assert.equal(history.messages.at(-1).content, 'Synthetic message 204');
    assert.deepEqual(history.messages.map(({ id }) => id), messages.slice(5).map(({ id }) => id));
    assert.deepEqual(history.messages.at(-1).metadata, receipt);
  });
});
