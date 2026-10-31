import type { FastifyInstance } from 'fastify';
import { query } from '../db/index.js';

const active = new WeakSet<FastifyInstance>();
class PermanentExportError extends Error {}

/** Database-backed, single-conversion worker; requests and completed renders survive API restarts. */
export async function processExportQueue(server: FastifyInstance): Promise<void> {
  if (process.env.EXPORT_WORKER_DISABLED === '1' || active.has(server) || !process.env.PROCESSOR_URL || !process.env.PROCESSOR_TOKEN) return;
  active.add(server);
  let task: Record<string, any> | undefined;
  const callback = async (payload: Record<string, unknown>) => {
    const response = await server.inject({ method: 'POST', url: '/internal/processor/callbacks',
      headers: { 'x-internal-token': process.env.INTERNAL_API_TOKEN ?? '', 'content-type': 'application/json' },
      payload: JSON.stringify({ jobId: task!.job_id, ...payload }) });
    if (response.statusCode >= 500) throw new Error(`Export callback HTTP ${response.statusCode}`);
    if (response.statusCode >= 300) throw new PermanentExportError(`Export callback HTTP ${response.statusCode}`);
  };
  try {
    await query(`UPDATE export_tasks t SET state=CASE WHEN j.status='COMPLETED' THEN 'completed' ELSE 'failed' END,updated_at=NOW()
      FROM jobs j WHERE j.id=t.job_id AND j.status IN ('COMPLETED','FAILED','CANCELLED','TIMED_OUT') AND t.state IN ('pending','running')`);
    const claimed = await query(`UPDATE export_tasks t SET state='running',attempts=attempts+1,lease_until=NOW()+INTERVAL '10 minutes',updated_at=NOW()
      WHERE job_id=(SELECT job_id FROM export_tasks WHERE (state='pending' AND run_at<=NOW()) OR (state='running' AND lease_until<NOW())
      ORDER BY run_at FOR UPDATE SKIP LOCKED LIMIT 1) RETURNING *`);
    task = claimed.rows[0];
    if (!task) return;
    if (task.failure_message || task.attempts > 3) throw new PermanentExportError(task.failure_message ?? 'Export retry limit reached');
    await query('UPDATE jobs SET updated_at=NOW(),current_step=$2 WHERE id=$1', [task.job_id,'Exportando a versão salva']);
    let body = task.render_result;
    if (!body) {
      const response = await fetch(`${process.env.PROCESSOR_URL.replace(/\/$/,'')}/api/v1/render`, {
        method: 'POST', headers: { Authorization: `Bearer ${process.env.PROCESSOR_TOKEN}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(task.render_request), signal: AbortSignal.timeout(300_000),
      });
      body = await response.json().catch(() => ({}));
      if (!response.ok || body.status !== 'completed') {
        if (response.status >= 400 && response.status < 500 && response.status !== 429) throw new PermanentExportError(`Processor HTTP ${response.status}`);
        throw new Error(`Processor unavailable (HTTP ${response.status})`);
      }
      await query('UPDATE export_tasks SET render_result=$2,updated_at=NOW() WHERE job_id=$1', [task.job_id,JSON.stringify(body)]);
    }
    await query("UPDATE jobs SET status='GENERATING_PREVIEWS',progress_percentage=80,updated_at=NOW() WHERE id=$1 AND status='RENDERING_PPTX'", [task.job_id]);
    await query("UPDATE jobs SET status='PERSISTING_RESULTS',progress_percentage=90,updated_at=NOW() WHERE id=$1 AND status='GENERATING_PREVIEWS'", [task.job_id]);
    await callback({ status: 'COMPLETED', manifest: task.snapshot, artifacts: body.artifacts, validation: body.validation });
    await query("UPDATE export_tasks SET state='completed',lease_until=NULL,updated_at=NOW() WHERE job_id=$1", [task.job_id]);
  } catch (err) {
    server.log.error({ err, jobId: task?.job_id }, 'Export queue step failed');
    if (task) {
      if (err instanceof PermanentExportError || task.attempts >= 3) {
        const failure = 'Não foi possível exportar a apresentação. Sua versão salva foi preservada.';
        await query('UPDATE export_tasks SET failure_message=$2 WHERE job_id=$1', [task.job_id,failure]);
        let notified = false;
        try { await callback({ status: 'FAILED', error: failure }); notified = true; }
        catch (error) { server.log.error({ error }, 'Export failure callback will be retried'); }
        await query("UPDATE export_tasks SET state=$2,last_error=$3,lease_until=NULL,run_at=NOW()+INTERVAL '30 seconds',updated_at=NOW() WHERE job_id=$1", [task.job_id,notified ? 'failed' : 'pending',String(err).slice(0,500)]);
      } else {
        await query("UPDATE export_tasks SET state='pending',run_at=NOW()+($2*INTERVAL '30 seconds'),last_error=$3,lease_until=NULL,updated_at=NOW() WHERE job_id=$1", [task.job_id,task.attempts,String(err).slice(0,500)]);
        await query('UPDATE jobs SET updated_at=NOW(),current_step=$2 WHERE id=$1', [task.job_id,'Aguardando nova tentativa de exportação']);
      }
    }
  } finally { active.delete(server); }
}

export function registerExportWorker(server: FastifyInstance): void {
  let timer: ReturnType<typeof setInterval> | undefined;
  server.addHook('onReady', async () => {
    if (process.env.EXPORT_WORKER_DISABLED === '1') return;
    timer = setInterval(() => { void processExportQueue(server); }, 5000);
    timer.unref();
    void processExportQueue(server);
  });
  server.addHook('onClose', async () => { if (timer) clearInterval(timer); });
}
