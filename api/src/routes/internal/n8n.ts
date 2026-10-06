import { FastifyInstance, FastifyPluginAsync } from 'fastify';
import { getClient } from '../../db/index.js';
import { N8nCallbackSchema } from '../../schemas/job.js';

export const n8nCallbackRoutes: FastifyPluginAsync = async (fastify: FastifyInstance) => {
  fastify.post('/internal/n8n/callbacks', async (request, reply) => {
    // 1. Validate incoming callback payload
    const parsed = N8nCallbackSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        ok: false,
        error: 'Invalid Callback Payload',
        issues: parsed.error.issues,
      });
    }

    const { jobId, status, progress, stepName, message, slideSpecs, error, payload } = parsed.data;

    const client = await getClient();

    try {
      await client.query('BEGIN');

      // Check if job exists
      const jobRes = await client.query(
        'SELECT id, presentation_id, status FROM jobs WHERE id = $1 FOR UPDATE',
        [jobId]
      );

      if (jobRes.rowCount === 0) {
        await client.query('ROLLBACK');
        return reply.status(404).send({
          ok: false,
          error: `Job ${jobId} not found`,
        });
      }

      const job = jobRes.rows[0];
      if (['COMPLETED','FAILED','CANCELLED','TIMED_OUT'].includes(job.status)) {
        await client.query('COMMIT');
        return reply.send({ok:true,jobId,status:job.status,ignored:true});
      }
      const presentationId = job.presentation_id;

      // Extract error string if present
      const errorMessage = error
        ? typeof error === 'string'
          ? error
          : JSON.stringify(error)
        : null;

      const currentStep = stepName || `Etapa: ${status}`;
      const progressValue = progress !== undefined ? Math.min(Math.max(progress, 0), 100) : undefined;

      // Update jobs table
      if (progressValue !== undefined) {
        await client.query(
          `UPDATE jobs
           SET status = $1::job_status_enum,
               progress_percentage = $2,
               current_step = $3,
               error_message = COALESCE($4, error_message),
               completed_at = CASE WHEN $1::job_status_enum IN ('FAILED','TIMED_OUT','CANCELLED') THEN NOW() ELSE completed_at END,
               updated_at = NOW()
           WHERE id = $5`,
          [status, progressValue, currentStep, errorMessage, jobId]
        );
      } else {
        await client.query(
          `UPDATE jobs
           SET status = $1::job_status_enum,
               current_step = $2,
               error_message = COALESCE($3, error_message),
               completed_at = CASE WHEN $1::job_status_enum IN ('FAILED','TIMED_OUT','CANCELLED') THEN NOW() ELSE completed_at END,
               updated_at = NOW()
           WHERE id = $4`,
          [status, currentStep, errorMessage, jobId]
        );
      }

      // If status indicates failure, update presentation status accordingly
      if (status === 'FAILED' || status === 'TIMED_OUT' || status === 'CANCELLED') {
        await client.query(
          `UPDATE presentations
           SET status = 'failed',
               active_job_id = NULL,
               updated_at = NOW()
           WHERE id = $1 AND active_job_id = $2`,
          [presentationId, jobId]
        );
      }

      // Insert audit event in job_events
      await client.query(
        `INSERT INTO job_events (
          job_id,
          event_type,
          status,
          step_name,
          message,
          payload
        ) VALUES ($1, $2, $3, $4, $5, $6)`,
        [
          jobId,
          `N8N_${status}`,
          status,
          currentStep,
          message || `n8n callback recebido com status ${status}`,
          JSON.stringify({
            progress: progressValue,
            slideSpecsCount: slideSpecs ? slideSpecs.length : undefined,
            error: errorMessage,
            rawPayload: payload || null,
          }),
        ]
      );

      await client.query('COMMIT');

      request.log.info({ jobId, status, progress: progressValue }, 'n8n callback processed');

      return reply.status(200).send({
        ok: true,
        jobId,
        status,
      });
    } catch (err: any) {
      await client.query('ROLLBACK');
      request.log.error({ err, jobId }, 'Failed to process n8n callback');
      return reply.status(500).send({
        ok: false,
        error: 'Failed to process callback',
        details: err.message,
      });
    } finally {
      client.release();
    }
  });
};
