"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.jobsRoutes = void 0;
const index_js_1 = require("../db/index.js");
const jobsRoutes = async (fastify) => {
    fastify.get('/jobs/:jobId', async (request, reply) => {
        const { jobId } = request.params;
        const client = await (0, index_js_1.getClient)();
        try {
            // Buscar job com detalhes da apresentação
            const jobResult = await client.query(`SELECT j.id,
                j.presentation_id,
                j.job_type,
                j.status,
                j.priority,
                j.progress_percentage,
                j.current_step,
                j.error_message,
                j.created_at,
                j.updated_at,
                p.title as presentation_title,
                p.project_id
         FROM jobs j
         JOIN presentations p ON p.id = j.presentation_id
         WHERE j.id = $1`, [jobId]);
            if (jobResult.rowCount === 0) {
                return reply.status(404).send({
                    error: 'Not Found',
                    message: `Job ${jobId} not found.`,
                });
            }
            const job = jobResult.rows[0];
            // Buscar eventos do job
            const eventsResult = await client.query(`SELECT id,
                event_type,
                status,
                step_name,
                message,
                payload,
                created_at
         FROM job_events
         WHERE job_id = $1
         ORDER BY created_at ASC`, [jobId]);
            // Buscar arquivos gerados
            const filesResult = await client.query(`SELECT id,
          file_type,
          storage_path,     
          file_size_bytes,  
          checksum_sha256, 
          download_url,     
          expires_at,       
          created_at
   FROM generated_files
   WHERE job_id = $1
   ORDER BY file_type, created_at`, [jobId]);
            reply.send({
                job: {
                    id: job.id,
                    presentationId: job.presentation_id,
                    presentationTitle: job.presentation_title,
                    projectId: job.project_id,
                    jobType: job.job_type,
                    status: job.status,
                    priority: job.priority,
                    progressPercentage: job.progress_percentage,
                    currentStep: job.current_step,
                    errorMessage: job.error_message,
                    createdAt: job.created_at,
                    updatedAt: job.updated_at,
                },
                events: eventsResult.rows.map((row) => ({
                    id: row.id,
                    eventType: row.event_type,
                    status: row.status,
                    stepName: row.step_name,
                    message: row.message,
                    payload: row.payload,
                    createdAt: row.created_at,
                })),
                files: filesResult.rows.map((row) => ({
                    id: row.id,
                    fileType: row.file_type,
                    storagePath: row.storage_path,
                    sizeBytes: row.file_size_bytes,
                    sha256: row.checksum_sha256,
                    downloadUrl: row.download_url,
                    expiresAt: row.expires_at,
                    createdAt: row.created_at,
                })),
            });
        }
        catch (err) {
            request.log.error({ err, jobId }, 'Failed to fetch job details');
            return reply.status(500).send({
                error: 'Internal Server Error',
                message: 'Could not fetch job details.',
                details: err.message,
            });
        }
        finally {
            client.release();
        }
    });
};
exports.jobsRoutes = jobsRoutes;
//# sourceMappingURL=jobs.js.map