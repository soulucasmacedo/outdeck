import { referenceFamilies } from '../../services/studio.js';
import { FastifyInstance, FastifyPluginAsync } from 'fastify';
import { getClient } from '../../db/index.js';
import { GeneratedFileItem, ProcessorCallbackSchema } from '../../schemas/job.js';

export const processorCallbackRoutes: FastifyPluginAsync = async (fastify: FastifyInstance) => {
  fastify.post('/internal/processor/callbacks', async (request, reply) => {
    // 1. Validate incoming processor callback payload
    const parsed = ProcessorCallbackSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        ok: false,
        error: 'Invalid Processor Callback Payload',
        issues: parsed.error.issues,
      });
    }

    const { jobId, status: rawStatus, manifest, files: inputFiles, artifacts, validation, error } =
      parsed.data;
    const isSuccess = rawStatus?.toUpperCase() === 'COMPLETED' && !error;

    const client = await getClient();

    try {
      await client.query('BEGIN');

      // Check if job exists
      const jobRes = await client.query(
        'SELECT id, presentation_id, revision_id, status FROM jobs WHERE id = $1 FOR UPDATE',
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
      const revisionId = job.revision_id;

      if (!isSuccess) {
        // Handle failure in processor
        const errorMsg = error || 'Processor reported failure';
        await client.query(
          `UPDATE jobs
           SET status = 'FAILED',
               error_message = $1,
               current_step = 'Falha na renderizacao',
               updated_at = NOW()
           WHERE id = $2`,
          [errorMsg, jobId]
        );

        await client.query(
          `UPDATE presentations
           SET status = 'failed',
               active_job_id = NULL,
               updated_at = NOW()
           WHERE id = $1 AND active_job_id = $2`,
          [presentationId, jobId]
        );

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
            'PROCESSOR_FAILED',
            'FAILED',
            'RENDER',
            `Falha no processador: ${errorMsg}`,
            JSON.stringify({ error: errorMsg, validation: validation || null }),
          ]
        );

        await client.query('COMMIT');
        return reply.status(200).send({ ok: true, status: 'FAILED' });
      }

      // Ensure revision exists for this job
      let effectiveRevisionId = revisionId;

      if (!effectiveRevisionId) {
        // 1. Attribute the revision to whoever requested the generation, falling back to the system user
        const userRes = await client.query(
          `SELECT u.id FROM job_events e JOIN users u ON u.id = (e.payload->>'requestedBy')::uuid
           WHERE e.job_id = $1 AND e.event_type = 'JOB_CREATED' AND e.payload->>'requestedBy' ~ '^[0-9a-f-]{36}$'
           UNION ALL
           SELECT id FROM users WHERE email = 'system@pptxstudio.local'
           LIMIT 1`,
          [jobId]
        );

        let createdById: string;

        if (userRes.rowCount === 0) {
          // Fallback to first user if system user doesn't exist
          const fallbackUserRes = await client.query(
            `SELECT id FROM users ORDER BY created_at LIMIT 1`
          );
          if (fallbackUserRes.rowCount === 0) {
            await client.query('ROLLBACK');
            return reply.status(500).send({
              ok: false,
              error: 'No users found in database to associate revision',
            });
          }
          createdById = fallbackUserRes.rows[0].id;
        } else {
          createdById = userRes.rows[0].id;
        }

        // 2. Compute next revision_number for this presentation
        const revNumRes = await client.query(
          `SELECT COALESCE(MAX(revision_number), 0) + 1 AS next_revision_number
           FROM revisions
           WHERE presentation_id = $1`,
          [presentationId]
        );
        const nextRevisionNumber = parseInt(revNumRes.rows[0].next_revision_number, 10);

        // 3. Build snapshot_spec from manifest or job input_payload
        let snapshotSpec = manifest || {};
        if (!snapshotSpec || Object.keys(snapshotSpec).length === 0) {
          const jobPayloadRes = await client.query(
            `SELECT input_payload FROM jobs WHERE id = $1`,
            [jobId]
          );
          snapshotSpec = jobPayloadRes.rows[0]?.input_payload || {};
        }

        // 4. Create the revision
        const createRevRes = await client.query(
          `INSERT INTO revisions (
             presentation_id,
             revision_number,
             change_summary,
             created_by,
             snapshot_spec
           ) VALUES ($1, $2, $3, $4, $5)
           RETURNING id`,
          [
            presentationId,
            nextRevisionNumber,
            'Auto-generated from processor completion',
            createdById,
            JSON.stringify(snapshotSpec),
          ]
        );

        effectiveRevisionId = createRevRes.rows[0].id;

        // 5. Update job with the new revision_id
        await client.query(
          `UPDATE jobs SET revision_id = $1 WHERE id = $2`,
          [effectiveRevisionId, jobId]
        );

	        // 6. Make the generated revision the presentation's active revision
        await client.query(
          `UPDATE presentations
           SET current_revision_id = $1,
               updated_at = NOW()
           WHERE id = $2`,
          [effectiveRevisionId, presentationId]
        );
      }

      // Consolidate generated files list        

      const filesToInsert: GeneratedFileItem[] = [];

      if (inputFiles && inputFiles.length > 0) {
        filesToInsert.push(...inputFiles);
      }

      // Convert artifacts format to generated_files format if files not provided
      if (artifacts) {
        if (artifacts.pptx) {
          filesToInsert.push({
            file_type: 'pptx',
            slide_index: null,
            file_size_bytes: artifacts.pptx.size_bytes,
            storage_path: artifacts.pptx.storage_key,
            checksum_sha256: artifacts.pptx.sha256,
            download_url: `/api/v1/download/${jobId}/deck.pptx`,
          });
        }
        if (artifacts.pdf) {
          filesToInsert.push({
            file_type: 'pdf',
            slide_index: null,
            file_size_bytes: artifacts.pdf.size_bytes,
            storage_path: artifacts.pdf.storage_key,
            checksum_sha256: artifacts.pdf.sha256,
            download_url: `/api/v1/download/${jobId}/deck.pdf`,
          });
        }
        if (artifacts.thumbnails && artifacts.thumbnails.length > 0) {
          for (const thumb of artifacts.thumbnails) {
            filesToInsert.push({
              file_type: 'slide_thumbnail',
              slide_index: thumb.slide_index,
              file_size_bytes: thumb.size_bytes,
              storage_path: thumb.storage_key,
              checksum_sha256: thumb.sha256,
              download_url: `/api/v1/download/${jobId}/thumbnails/slide_${thumb.slide_index}.png`,
            });
          }
        }
      }

      // Insert files into generated_files table
      for (const file of filesToInsert) {
        await client.query(
          `INSERT INTO generated_files (
            presentation_id,
            revision_id,
            job_id,
            file_type,
            slide_index,
            file_size_bytes,
            storage_path,
            checksum_sha256,
            download_url,
            expires_at
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
          ON CONFLICT (storage_path) DO UPDATE
          SET file_size_bytes = EXCLUDED.file_size_bytes,
              checksum_sha256 = EXCLUDED.checksum_sha256,
              download_url = EXCLUDED.download_url`,
          [
            presentationId,
            effectiveRevisionId,
            jobId,
            file.file_type,
            file.slide_index ?? null,
            file.file_size_bytes,
            file.storage_path,
            file.checksum_sha256,
            file.download_url,
            file.expires_at || null,
          ]
        );
      }

      // Update job state to COMPLETED
      await client.query(
        `UPDATE jobs
         SET status = 'COMPLETED',
             progress_percentage = 100,
             current_step = 'Geracao e renderizacao concluidas',
             result_metadata = $1,
             completed_at = NOW(),
             updated_at = NOW()
         WHERE id = $2`,
        [JSON.stringify({ manifest: manifest || null, validation: validation || null }), jobId]
      );

      const resolvedFamily=manifest?.theme_config?.design_family;
      const themeMetadata=typeof resolvedFamily==='string' && Object.hasOwn(referenceFamilies,resolvedFamily)
        ? {resolved_design_family:resolvedFamily,design_direction:{family:resolvedFamily,reason:String(manifest?.design_direction?.reason || '').slice(0,600),selected_by:manifest?.design_direction?.selected_by==='agent'?'agent':'api'}} : {};
      // Preserve the user's requested palette and automatic selection for the next version.
      // Update presentation state to ready
      await client.query(
        `UPDATE presentations
         SET status = 'ready',
             active_job_id = NULL,
             theme_config = COALESCE(theme_config,'{}'::jsonb) || $2::jsonb,
             updated_at = NOW()
         WHERE id = $1`,
        [presentationId,JSON.stringify(themeMetadata)]
      );

      // Insert completion event in job_events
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
          'PROCESSOR_COMPLETED',
          'COMPLETED',
          'RENDER_COMPLETE',
          'Arquivos e previews gerados com sucesso pelo processador',
          JSON.stringify({
            filesCount: filesToInsert.length,
            validation: validation || null,
          }),
        ]
      );

      await client.query('COMMIT');

      request.log.info({ jobId, filesCount: filesToInsert.length }, 'processor callback processed');

      return reply.status(200).send({
        ok: true,
        jobId,
        status: 'COMPLETED',
        filesPersisted: filesToInsert.length,
      });
    } catch (err: any) {
      await client.query('ROLLBACK');
      request.log.error({ err, jobId }, 'Failed to process processor callback');
      return reply.status(500).send({
        ok: false,
        error: 'Failed to persist processor results',
        details: err.message,
      });
    } finally {
      client.release();
    }
  });
};
