// One deliberate retry of a named failed job; no chat inference or bulk replay.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const crypto = require('node:crypto');
const { Pool } = require('/app/api/node_modules/pg');
const [originalJobId, flag] = process.argv.slice(2);
assert.match(originalJobId || '', /^[a-f0-9-]{36}$/i);
const stateFile = '/tmp/generation-account-retry-' + originalJobId + '.json';
const base = 'http://127.0.0.1:8084/api/v1';
async function call(route, method = 'GET', body) {
  const response = await fetch(base + route, { method,
    headers: { Authorization: 'Bearer ' + process.env.OUTDECK_API_TOKEN, 'Content-Type': 'application/json' },
    ...(body ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(30_000),
  });
  assert.equal(response.ok, true, 'OutDeck request failed with HTTP ' + response.status);
  return response.json();
}
(async () => {
  let state = fs.existsSync(stateFile) ? JSON.parse(fs.readFileSync(stateFile, 'utf8')) : null;
  if (flag === '--start') {
    assert.equal(state, null, 'This failed job was already retried; inspect the existing state instead');
    const pool = new Pool({ connectionString: process.env.DATABASE_URL });
    let original;
    try {
      original = (await pool.query('SELECT presentation_id,status,input_payload FROM jobs WHERE id=$1', [originalJobId])).rows[0];
      assert.equal(original?.status, 'FAILED');
      const files = await pool.query('SELECT id FROM generated_files WHERE presentation_id=$1 LIMIT 1', [original.presentation_id]);
      assert.equal(files.rowCount, 0, 'Do not replace an existing generated deck');
      const document = (await pool.query('SELECT version,doc FROM documents WHERE presentation_id=$1', [original.presentation_id])).rows[0];
      assert.ok(!document || document.doc?.slides?.length === 0, 'Do not regenerate a populated editable document');
      const active = await pool.query("SELECT id FROM jobs WHERE presentation_id=$1 AND status NOT IN ('COMPLETED','FAILED','CANCELLED','TIMED_OUT')", [original.presentation_id]);
      assert.equal(active.rowCount, 0);
    } finally { await pool.end(); }
    // Persist the intention before dispatch so a disconnected shell cannot double-submit.
    state = { originalJobId, presentationId: original.presentation_id, startedAt: new Date().toISOString() };
    fs.writeFileSync(stateFile, JSON.stringify(state), { mode: 0o600, flag: 'wx' });
    const result = await call('/presentations/' + original.presentation_id + '/generate', 'POST', original.input_payload);
    state.jobId = result.jobId;
    fs.writeFileSync(stateFile, JSON.stringify(state), { mode: 0o600 });
  }
  assert.ok(state?.jobId, 'No confirmed retry; inspect the saved dispatch state and job list');
  const result = await call('/jobs/' + state.jobId);
  const report = { originalJobId, jobId: state.jobId, presentationId: state.presentationId, status: result.job.status,
    progress: result.job.progressPercentage, step: result.job.currentStep, error: result.job.errorMessage };
  if (result.job.status === 'COMPLETED') {
    assert.ok(result.files.some((file) => file.fileType === 'pptx'));
    assert.ok(result.files.some((file) => file.fileType === 'pdf'));
    let verified = 0;
    for (const file of result.files) {
      const response = await fetch('http://127.0.0.1:8084' + file.downloadUrl, { headers: { Authorization: 'Bearer ' + process.env.OUTDECK_API_TOKEN }, signal: AbortSignal.timeout(30_000) });
      assert.equal(response.status, 200);
      const bytes = Buffer.from(await response.arrayBuffer());
      assert.equal(crypto.createHash('sha256').update(bytes).digest('hex'), file.sha256);
      verified++;
    }
    report.filesVerified = verified;
    report.downloads = 'PPTX, PDF e prévias verificados por SHA-256';
    fs.writeFileSync('/tmp/generation-account-validation.json', JSON.stringify(report, null, 2), { mode: 0o600 });
  }
  console.log(JSON.stringify(report));
})().catch((error) => { console.error(error.message); process.exitCode = 1; });
