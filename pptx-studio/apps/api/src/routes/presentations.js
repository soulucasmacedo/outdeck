"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.presentationRoutes = void 0;
const index_js_1 = require("../db/index.js");
const job_js_1 = require("../schemas/job.js");
const presentationRoutes = async (fastify) => {
    fastify.post('/presentations/:id/generate', async (request, reply) => {
        // 1. Validate presentation UUID
        const paramsParsed = job_js_1.GeneratePresentationParamsSchema.safeParse(request.params);
        if (!paramsParsed.success) {
            return reply.status(400).send({
                error: 'Invalid Request',
                message: paramsParsed.error.issues[0]?.message || 'Invalid presentation ID format.',
            });
        }
        const presentationId = paramsParsed.data.id;
        // 2. Validate body payload
        const bodyParsed = job_js_1.GeneratePresentationBodySchema.safeParse(request.body || {});
        if (!bodyParsed.success) {
            return reply.status(400).send({
                error: 'Invalid Request',
                message: 'The generation brief contains unsupported or invalid fields.',
                issues: bodyParsed.error.issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message })),
            });
        }
        const body = bodyParsed.data;
        const prompt = body.briefing || body.prompt || body.objective;
        if (!prompt) {
            return reply.status(400).send({
                error: 'Invalid Request',
                message: 'A briefing or prompt is required to generate a presentation.',
            });
        }
        const inputPayload = {
            ...body,
            prompt,
            briefing: body.briefing || body.prompt || prompt,
            slideCount: body.slideCountTarget || body.slideCount || 10,
            themeConfig: body.themeConfig || body.theme_config || {},
        };
        // 3. Acquire DB Client for transactional enqueueing
        const client = await (0, index_js_1.getClient)();
        let jobId;
        try {
            await client.query('BEGIN');
            // Check if presentation exists and lock record
            const presResult = await client.query('SELECT id, title, project_id, status FROM presentations WHERE id = $1 FOR UPDATE', [presentationId]);
            if (presResult.rowCount === 0) {
                await client.query('ROLLBACK');
                return reply.status(404).send({
                    error: 'Not Found',
                    message: `Presentation ${presentationId} not found.`,
                });
            }
            const presentation = presResult.rows[0];
            // Insert new Job in QUEUED status
            const jobInsertResult = await client.query(`INSERT INTO jobs (
          presentation_id,
          job_type,
          status,
          priority,
          progress_percentage,
          current_step,
          input_payload
        ) VALUES ($1, $2, $3, $4, $5, $6, $7)
        RETURNING id`, [
                presentationId,
                'generate_full_deck',
                'QUEUED',
                10,
                0,
                'Job enfileirado',
                JSON.stringify(inputPayload),
            ]);
            jobId = jobInsertResult.rows[0].id;
            // Update presentation state
            await client.query(`UPDATE presentations
         SET status = 'generating',
             active_job_id = $1,
             updated_at = NOW()
         WHERE id = $2`, [jobId, presentationId]);
            // Insert initial audit event
            await client.query(`INSERT INTO job_events (
          job_id,
          event_type,
          status,
          step_name,
          message,
          payload
        ) VALUES ($1, $2, $3, $4, $5, $6)`, [
                jobId,
                'JOB_CREATED',
                'QUEUED',
                'ENQUEUE',
                'Job de geração enfileirado com sucesso',
                JSON.stringify({ presentationId, title: presentation.title, inputPayload }),
            ]);
            await client.query('COMMIT');
        }
        catch (err) {
            await client.query('ROLLBACK');
            request.log.error({ err, presentationId }, 'Failed to enqueue presentation generation job');
            return reply.status(500).send({
                error: 'Internal Server Error',
                message: 'Could not enqueue generation job.',
                details: err.message,
            });
        }
        finally {
            client.release();
        }
        // 4. Dispatch webhook to n8n asynchronously (non-blocking)
        const n8nWebhookUrl = process.env.N8N_WEBHOOK_URL;
        if (n8nWebhookUrl) {
            fetch(n8nWebhookUrl, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'X-Source': 'outdeck-api',
                },
                body: JSON.stringify({
                    jobId,
                    presentationId,
                    payload: inputPayload,
                }),
            })
                .then(async (res) => {
                if (!res.ok) {
                    request.log.warn({ jobId, status: res.status, statusText: res.statusText }, 'n8n webhook call responded with non-2xx');
                }
                else {
                    request.log.info({ jobId }, 'n8n webhook triggered successfully');
                }
            })
                .catch((dispatchError) => {
                request.log.error({ jobId, err: dispatchError.message }, 'Failed to dispatch webhook to n8n');
            });
        }
        else {
            request.log.warn('N8N_WEBHOOK_URL is not set. Job queued without triggering external webhook.');
        }
        // 5. Respond 202 Accepted
        return reply.status(202).send({
            jobId,
            status: 'QUEUED',
            presentationId,
            message: 'Presentation generation job successfully queued.',
        });
    });
};
exports.presentationRoutes = presentationRoutes;
//# sourceMappingURL=presentations.js.map
