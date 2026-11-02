// HTTP and resource boundaries are local. Real format/pixel coverage lives in design-export/tests.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { createHash } = require('node:crypto');
const Fastify = require('fastify');
const { createDesignExportRoutes } = require('../dist/routes/design-exports.js');
const { loadDesignResources } = require('../dist/services/design-resources.js');

const id = '80d5ae9a-dad3-4d5a-8281-8dde278465e8';
const imageId = '33895fae-bd9d-45d4-a793-4b3ca12869b3';
const principal = { id, kind: 'user', role: 'member', email: 'offline@test.invalid', name: 'Offline' };
const document = { schema: 'outdeck.design/1', id, title: 'Offline', version: 4, artboards: [{ id: 'board:1', name: 'Post', frame: { x: 0, y: 0, w: 1080, h: 1080 } }], nodes: {}, assets: {}, fonts: {}, datasets: {} };
const body = { format: 'png', source_version: 4, artboard_ids: ['board:1'] };

async function fixture(t, options = {}) {
  process.env.DESIGN_STUDIO_ENABLED = '1';
  const app = Fastify();
  const outputPaths = [];
  const data = Buffer.from('offline native output');
  app.addHook('preHandler', async (request) => { if (options.principal !== false) request.principal = principal; });
  await app.register(createDesignExportRoutes({
    read: async () => ({ document, canUndo: false, canRedo: false }), resources: async () => ({}), binary: () => 'mock-native',
    run: async (_binary, input, args) => {
      assert.equal(input.document.id, id);
      const output = args[1]; outputPaths.push(output);
      await fs.writeFile(output, data, { flag: 'wx' });
      return { ok: true, path: output, receipt: { source_document_id: id, source_version: 4, content_type: 'image/png', extension: 'png', bytes: data.length, sha256: createHash('sha256').update(data).digest('hex'), fidelity: 'raster', warnings: [], ...options.receipt } };
    },
    ...options.dependencies,
  }), { prefix: '/api/v1' });
  t.after(() => app.close());
  return { app, data, outputPaths };
}
test('export response is tied to saved version, integrity checked, and temporary files removed', async (t) => {
  const { app, data, outputPaths } = await fixture(t);
  const response = await app.inject({ method: 'POST', url: `/api/v1/designs/${id}/export`, payload: body });
  assert.equal(response.statusCode, 200, response.body);
  assert.deepEqual(response.rawPayload, data);
  const receipt = JSON.parse(Buffer.from(response.headers['x-outdeck-export-receipt'], 'base64url'));
  assert.equal(receipt.source_version, 4);
  assert.match(response.headers['content-disposition'], /v4\.png/);
  assert.equal(response.headers['cache-control'], 'private, no-store');
  for (const file of outputPaths) await assert.rejects(fs.stat(file), { code: 'ENOENT' });
});
test('a changed source version, arbitrary payloads, missing authentication, and mismatched receipt do not download', async (t) => {
  const { app } = await fixture(t);
  assert.equal((await app.inject({ method: 'POST', url: `/api/v1/designs/${id}/export`, payload: { ...body, source_version: 3 } })).statusCode, 409);
  assert.equal((await app.inject({ method: 'POST', url: `/api/v1/designs/${id}/export`, payload: { ...body, output: 'C:/arbitrary.png' } })).statusCode, 400);
  assert.equal((await app.inject({ method: 'POST', url: `/api/v1/designs/${id}/export`, payload: { ...body, assets: { photo: 'user supplied bytes' } } })).statusCode, 400);
  const unauthorized = await fixture(t, { principal: false });
  assert.equal((await unauthorized.app.inject({ method: 'POST', url: `/api/v1/designs/${id}/export`, payload: body })).statusCode, 401);
  const mismatch = await fixture(t, { receipt: { sha256: 'wrong' } });
  assert.equal((await mismatch.app.inject({ method: 'POST', url: `/api/v1/designs/${id}/export`, payload: body })).statusCode, 502);
  for (const file of mismatch.outputPaths) await assert.rejects(fs.stat(file), { code: 'ENOENT' });
});
test('one user cannot run overlapping native exports', async (t) => {
  let release, started;
  const entered = new Promise((resolve) => { started = resolve; });
  const wait = new Promise((resolve) => { release = resolve; });
  const { app } = await fixture(t, { dependencies: { resources: async () => { started(); await wait; return {}; } } });
  const first = app.inject({ method: 'POST', url: `/api/v1/designs/${id}/export`, payload: body });
  await entered;
  const second = await app.inject({ method: 'POST', url: `/api/v1/designs/${id}/export`, payload: body });
  assert.equal(second.statusCode, 429);
  release();
  assert.equal((await first).statusCode, 200);
});
test('large fidelity reports have a bounded attachment header with explicit truncation', async (t) => {
  const { app } = await fixture(t, { receipt: { artboard_ids: Array.from({ length: 200 }, (_, i) => `board:${i}`), warnings: Array.from({ length: 200 }, () => ({ code: 'RASTERIZED', artboard_id: 'board:1', message: 'Very long warning '.repeat(100) })) } });
  const response = await app.inject({ method: 'POST', url: `/api/v1/designs/${id}/export`, payload: body });
  assert.equal(response.statusCode, 200);
  assert.ok(response.headers['x-outdeck-export-receipt'].length < 6000);
  const receipt = JSON.parse(Buffer.from(response.headers['x-outdeck-export-receipt'], 'base64url'));
  assert.equal(receipt.warning_count, 200); assert.equal(receipt.artboard_count, 200); assert.equal(receipt.report_truncated, true);
});
test('resource resolver reads only managed images and explicit catalog fonts', async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'outdeck-resource-test-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const storage = path.join(root, 'storage'), fonts = path.join(root, 'fonts');
  await fs.mkdir(path.join(storage, 'assets'), { recursive: true }); await fs.mkdir(fonts);
  await fs.writeFile(path.join(storage, 'assets', `${imageId}.png`), 'managed-image');
  await fs.writeFile(path.join(fonts, 'Manrope-Regular.ttf'), 'managed-font');
  const doc = structuredClone(document);
  doc.nodes.photo = { id: 'photo', kind: 'image', artboard_id: 'board:1', frame: { x: 0, y: 0, w: 50, h: 50 }, image: { asset_id: 'asset:photo' } };
  doc.nodes.text = { id: 'text', kind: 'text', artboard_id: 'board:1', frame: { x: 0, y: 0, w: 50, h: 50 }, text: { runs: [{ text: 'Hello', font_id: 'font:manrope', font_size: 20 }] } };
  doc.assets['asset:photo'] = { id: 'asset:photo', kind: 'image', uri: `/api/v1/media/assets/${imageId}`, media_type: 'image/png' };
  doc.assets['asset:font'] = { id: 'asset:font', kind: 'font', uri: 'catalog/Manrope-Regular.ttf', media_type: 'font/ttf' };
  doc.fonts['font:manrope'] = { id: 'font:manrope', family: 'Manrope', asset_id: 'asset:font' };
  let resources = await loadDesignResources(doc, { storage, fonts });
  assert.equal(Buffer.from(resources['asset:photo'], 'base64').toString(), 'managed-image');
  assert.equal(Buffer.from(resources['asset:font'], 'base64').toString(), 'managed-font');
  doc.assets['asset:photo'].uri = `assets/${imageId}.png`;
  resources = await loadDesignResources(doc, { storage, fonts });
  assert.ok(resources['asset:photo']);
  for (const uri of ['https://evil.invalid/photo', '/etc/passwd', 'assets/../../secret.png', `/api/v1/media/assets/${imageId}?path=secret`]) {
    doc.assets['asset:photo'].uri = uri;
    await assert.rejects(loadDesignResources(doc, { storage, fonts }), (error) => error.code === 'DESIGN_ASSET_UNRESOLVED');
  }
  doc.nodes.hidden = { id:'hidden',kind:'group',artboard_id:'board:1',visible:false,frame:{x:0,y:0,w:100,h:100} };
  doc.nodes.photo.parent_id='hidden';
  resources=await loadDesignResources(doc,{storage,fonts});
  assert.equal(resources['asset:photo'],undefined,'Invisible ancestors do not force unavailable image resources');
  delete doc.nodes.photo.parent_id;
  doc.assets['asset:photo'].uri = `/api/v1/media/assets/${imageId}`;
  doc.assets['asset:font'].uri = 'catalog/../../secret.ttf';
  await assert.rejects(loadDesignResources(doc, { storage, fonts }), (error) => error.code === 'DESIGN_FONT_UNRESOLVED');
});
