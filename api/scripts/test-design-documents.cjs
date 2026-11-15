// Integration tests require an isolated database and the real Rust core. No AI/network provider calls.
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { test, after } = require('node:test');
const db = require('../dist/db/index.js');
const { createDesign, mutateDesign, readDesign } = require('../dist/services/design-documents.js');
const configured = Boolean(process.env.DATABASE_URL);
if (configured) assert.match(new URL(process.env.DATABASE_URL).pathname.slice(1), /^outdeck_(design|reliability)_test_[a-z0-9_]+$/, 'Refusing to test design mutations on a non-test database');
after(() => db.closePool());

test('native tools derive layout and component updates inside a single persisted undo and idempotent receipt', {skip:!configured},async t=>{
 const owner={kind:'user',id:randomUUID(),email:`tools-${randomUUID()}@test.invalid`,name:'Native tools QA',role:'member'};
 await db.query("INSERT INTO users(id,email,password_hash,name,role) VALUES($1,$2,'offline-test',$3,$4)",[owner.id,owner.email,owner.name,owner.role]);
 t.after(async()=>{await db.query('DELETE FROM design_documents WHERE owner_id=$1',[owner.id]);await db.query('DELETE FROM users WHERE id=$1',[owner.id]);});
 let state=await createDesign(owner,'Native tools transaction');
 const change=async operations=>state=await mutateDesign(state.document.id,owner,{operation_id:randomUUID(),base_version:state.document.version,operations});
 await change([{op:'artboard.add',artboard:{id:'a',name:'A',frame:{x:0,y:0,w:800,h:600}}},{op:'node.add',node:{id:'g',kind:'group',artboard_id:'a',frame:{x:20,y:20,w:400,h:200},metadata:{'outdeck.layout':{version:1,direction:'horizontal',gap:20,padding:[10,10,10,10],sizing:'hug'}}}},{op:'node.add',node:{id:'b',kind:'rect',artboard_id:'a',parent_id:'g',frame:{x:0,y:0,w:100,h:80}}},{op:'node.add',node:{id:'c',kind:'rect',artboard_id:'a',parent_id:'g',frame:{x:0,y:0,w:80,h:80}}}]);
 const before=structuredClone(state.document.nodes),version=state.document.version,request={operation_id:randomUUID(),base_version:version,operations:[{op:'node.update',id:'b',patch:{frame:{w:150}}}]};
 state=await mutateDesign(state.document.id,owner,request);assert.equal(state.document.version,version+1);assert.equal(state.document.nodes.c.frame.x,180);assert.equal(state.document.nodes.g.frame.w,270);
 const replay=await mutateDesign(state.document.id,owner,request);assert.equal(replay.replayed,true);assert.deepEqual(replay.document,state.document);
 state=await mutateDesign(state.document.id,owner,{operation_id:randomUUID(),base_version:state.document.version,history:'undo'});assert.deepEqual(state.document.nodes,before);
 const {planNativeDesignTool}=require('../dist/services/design-native-tools.js');
 await change((await planNativeDesignTool(state.document,{name:'make_component',node_id:'g',label:'Card'})).operations);
 await change((await planNativeDesignTool(state.document,{name:'place_component',source_id:'g',artboard_id:'a',x:400,y:50})).operations);
 const instance=Object.values(state.document.nodes).find(node=>node.metadata?.component_master_id==='g'),copy=Object.values(state.document.nodes).find(node=>node.metadata?.component_source?.instance===instance.id&&node.metadata.component_source.node==='b');
 const baseline=structuredClone(state.document.nodes),base=state.document.version;await change([{op:'node.update',id:'b',patch:{style:{fills:[{type:'solid',color:[1,0,0,1]}]}}}]);
 assert.equal(state.document.version,base+1);assert.deepEqual(state.document.nodes[copy.id].style.fills,[{type:'solid',color:[1,0,0,1]}]);
 state=await mutateDesign(state.document.id,owner,{operation_id:randomUUID(),base_version:state.document.version,history:'undo'});assert.deepEqual(state.document.nodes,baseline);
});
test('native design persistence, authorization, history and optimistic concurrency', { skip: configured ? false : 'Set DATABASE_URL to an isolated outdeck_design_test_* database' }, async (t) => {
  const owner = { kind: 'user', id: randomUUID(), email: `owner-${randomUUID()}@test.invalid`, name: 'Design owner', role: 'member' };
  const stranger = { ...owner, id: randomUUID(), email: `other-${randomUUID()}@test.invalid` };
  const admin = { ...owner, id: randomUUID(), email: `admin-${randomUUID()}@test.invalid`, role: 'admin' };
  const userIds = [owner.id, stranger.id, admin.id];
  const designs = [];
  let projectId, state;
  t.after(async () => {
    await db.query('DELETE FROM design_documents WHERE owner_id=ANY($1::uuid[])', [userIds]);
    if (projectId) await db.query('DELETE FROM projects WHERE id=$1', [projectId]);
    await db.query('DELETE FROM users WHERE id=ANY($1::uuid[])', [userIds]);
  });
  for (const principal of [owner, stranger, admin]) await db.query("INSERT INTO users(id,email,password_hash,name,role) VALUES($1,$2,'offline-test',$3,$4)", [principal.id, principal.email, principal.name, principal.role]);
  projectId = (await db.query("INSERT INTO projects(user_id,name) VALUES($1,'Native design test') RETURNING id", [owner.id])).rows[0].id;
  await t.test('only project owner/admin can create; shared read preserves internal workspace behavior', async () => {
    await assert.rejects(createDesign(stranger, 'Forbidden', projectId), (error) => error.code === 'DESIGN_FORBIDDEN');
    await assert.rejects(createDesign({ ...owner, role: 'viewer' }, 'Forbidden'), (error) => error.code === 'DESIGN_FORBIDDEN');
    state = await createDesign(owner, 'Native source', projectId); designs.push(state.document.id);
    assert.equal(state.document.schema, 'outdeck.design/1'); assert.equal(state.document.version, 0);
    assert.equal(state.canUndo, false);
    assert.equal((await readDesign(state.document.id)).document.title, 'Native source');
  });
  await t.test('validated native batches persist a receipt and can be undone to the initial empty document', async () => {
    const input = { operation_id: randomUUID(), base_version: 0, summary: 'Create artboard and card', operations: [
      { op: 'artboard.add', artboard: { id: 'board:test', name: 'Square', frame: { x: 0, y: 0, w: 1080, h: 1080 } } },
      { op: 'node.add', node: { id: 'node:card', artboard_id: 'board:test', kind: 'rect', frame: { x: 20, y: 20, w: 300, h: 200 }, style: { fills: [{ type: 'solid', color: [0.2, 0.6, 0.4, 1] }], corner_radii: { tl: 24, tr: 24, br: 24, bl: 24 } } } },
    ] };
    state = await mutateDesign(state.document.id, owner, input);
    assert.equal(state.document.version, 1); assert.equal(state.receipt.changed, true); assert.equal(state.canUndo, true);
    assert.equal(state.document.nodes['node:card'].user_edited, true);
    const replay = await mutateDesign(state.document.id, owner, input);
    assert.equal(replay.replayed, true); assert.equal(replay.document.version, 1);
    await assert.rejects(mutateDesign(state.document.id, owner, { ...input, operations: [{ op: 'document.title', title: 'Different operation' }] }), (error) => error.code === 'DESIGN_OPERATION_CONFLICT');
    state = await mutateDesign(state.document.id, owner, { operation_id: randomUUID(), base_version: 1, history: 'undo' });
    assert.equal(state.document.artboards.length, 0); assert.equal(Object.keys(state.document.nodes).length, 0); assert.equal(state.canRedo, true);
    state = await mutateDesign(state.document.id, owner, { operation_id: randomUUID(), base_version: state.document.version, history: 'redo' });
    assert.equal(state.document.nodes['node:card'].user_edited, true); assert.equal(state.document.nodes['node:card'].frame.w, 300); assert.equal(state.canRedo, false);
  });
  await t.test('no-op receipts do not invent versions/history; invalid batches roll back every operation', async () => {
    const version = state.document.version;
    const history = await db.query('SELECT count(*)::int AS count FROM design_history WHERE design_id=$1', [state.document.id]);
    state = await mutateDesign(state.document.id, owner, { operation_id: randomUUID(), base_version: version, operations: [{ op: 'document.title', title: state.document.title }] });
    assert.equal(state.receipt.changed, false); assert.equal(state.document.version, version);
    assert.equal((await db.query('SELECT count(*)::int AS count FROM design_history WHERE design_id=$1', [state.document.id])).rows[0].count, history.rows[0].count);
    await assert.rejects(mutateDesign(state.document.id, owner, { operation_id: randomUUID(), base_version: version, operations: [
      { op: 'document.title', title: 'Must roll back' }, { op: 'node.update', id: 'node:card', patch: { frame: { w: -100 } } },
    ] }), (error) => error.status === 422);
    const stored = await readDesign(state.document.id);
    assert.equal(stored.document.title, state.document.title); assert.equal(stored.document.version, version);
  });
  await t.test('two writers at one base version produce exactly one commit; stale writes cannot overwrite', async () => {
    const version = state.document.version;
    const writes = await Promise.allSettled(['A', 'B'].map((title) => mutateDesign(state.document.id, owner, { operation_id: randomUUID(), base_version: version, operations: [{ op: 'document.title', title }] })));
    assert.equal(writes.filter((result) => result.status === 'fulfilled').length, 1);
    const failure = writes.find((result) => result.status === 'rejected'); assert.equal(failure.reason.code, 'DESIGN_VERSION_CONFLICT');
    state = await readDesign(state.document.id); assert.equal(state.document.version, version + 1);
  });
  await t.test('owner, viewer, project-transfer and admin policies are enforced inside the transaction', async () => {
    const input = () => ({ operation_id: randomUUID(), base_version: state.document.version, operations: [{ op: 'document.title', title: 'Authorized' }] });
    await assert.rejects(mutateDesign(state.document.id, stranger, input()), (error) => error.code === 'DESIGN_FORBIDDEN');
    await assert.rejects(mutateDesign(state.document.id, { ...owner, role: 'viewer' }, input()), (error) => error.code === 'DESIGN_FORBIDDEN');
    state = await mutateDesign(state.document.id, admin, input());
    await db.query('UPDATE projects SET user_id=$2 WHERE id=$1', [projectId, stranger.id]);
    await assert.rejects(mutateDesign(state.document.id, owner, input()), (error) => error.code === 'DESIGN_FORBIDDEN');
    state = await mutateDesign(state.document.id, stranger, { ...input(), operations: [{ op: 'document.title', title: 'Transferred owner' }] });
    await db.query('UPDATE projects SET user_id=$2 WHERE id=$1', [projectId, owner.id]);
  });
  await t.test('cancelled saves preserve committed state; branching after undo discards redo', async () => {
    const controller = new AbortController(); controller.abort();
    await assert.rejects(mutateDesign(state.document.id, owner, { operation_id: randomUUID(), base_version: state.document.version, operations: [{ op: 'document.title', title: 'Cancelled' }] }, controller.signal), (error) => error.code === 'DESIGN_CANCELLED');
    assert.equal((await readDesign(state.document.id)).document.title, 'Transferred owner');
    state = await mutateDesign(state.document.id, owner, { operation_id: randomUUID(), base_version: state.document.version, history: 'undo' });
    assert.equal(state.canRedo, true);
    state = await mutateDesign(state.document.id, owner, { operation_id: randomUUID(), base_version: state.document.version, operations: [{ op: 'document.title', title: 'New branch' }] });
    assert.equal(state.canRedo, false);
    await assert.rejects(mutateDesign(state.document.id, owner, { operation_id: randomUUID(), base_version: state.document.version, history: 'redo' }), (error) => error.code === 'DESIGN_HISTORY_EMPTY');
  });
});
