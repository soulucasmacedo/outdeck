const assert = require('node:assert/strict');
const { test, after } = require('node:test');
const Fastify = require('fastify');
const { designRoutes } = require('../dist/routes/designs.js');
const { designAgentRoutes } = require('../dist/routes/design-agent.js');
const { closePool } = require('../dist/db/index.js');
after(closePool);

test('native routes require an authenticated principal before accessing documents or tasks', async (t) => {
  const previous = process.env.DESIGN_STUDIO_ENABLED;
  process.env.DESIGN_STUDIO_ENABLED = '1';
  const app = Fastify();
  t.after(async () => { await app.close(); if (previous === undefined) delete process.env.DESIGN_STUDIO_ENABLED; else process.env.DESIGN_STUDIO_ENABLED = previous; });
  await app.register(designRoutes, { prefix: '/api/v1' });
  await app.register(designAgentRoutes, { prefix: '/api/v1' });
  const id = '29bb96bc-bcf1-4a69-949b-d8a3fe41c072';
  for (const [method, url] of [['GET', '/designs'], ['GET', `/designs/${id}`], ['POST', '/designs'], ['GET', `/designs/${id}/agent/tasks`], ['POST', `/designs/${id}/agent/messages`]]) {
    await t.test(`${method} ${url}`, async () => {
      const response = await app.inject({ method, url: `/api/v1${url}` });
      assert.equal(response.statusCode, 401); assert.equal(response.json().error, 'Unauthorized');
    });
  }
});
