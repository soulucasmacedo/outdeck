// Run ONLY against an isolated schema clone. No real provider requests are made.
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { test, after } = require('node:test');
const db = require('../dist/db/index.js');
const { applyToDocument, loadDocument, undoDocument, redoDocument, startExport } = require('../dist/services/documents.js');
const { runAgentTurn, describeElement,checkRestyleContent } = require('../dist/services/agent.js');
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
});
