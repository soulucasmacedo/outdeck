"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.consoleRoutes = void 0;
const index_js_1 = require("../db/index.js");
const { expireStaleJobs, PRESENTATION_SELECT, presentationDto } = require('../services/studio.js');
const { stageJobDirectories, rollbackDirectories, purgeDirectories } = require('../services/job-storage.js');

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ACTIVE_STATUSES = ['QUEUED', 'DISPATCHED', 'GENERATING_OUTLINE', 'EXPANDING_SLIDES', 'WAITING_FOR_ASSETS', 'RENDERING_PPTX', 'GENERATING_PREVIEWS', 'PERSISTING_RESULTS', 'RETRYING'];

function validUuid(value) {
    return typeof value === 'string' && UUID.test(value);
}

function jobDto(row) {
    return {
        id: row.id,
        presentationId: row.presentation_id,
        presentationTitle: row.presentation_title,
        projectId: row.project_id,
        projectName: row.project_name,
        jobType: row.job_type,
        status: row.status,
        priority: row.priority,
        progressPercentage: row.progress_percentage,
        currentStep: row.current_step,
        errorMessage: row.error_message,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
        completedAt: row.completed_at,
    };
}

async function withClient(handler) {
    const client = await (0, index_js_1.getClient)();
    try {
        return await handler(client);
    }
    finally {
        client.release();
    }
}

const consoleRoutes = async (fastify) => {
    fastify.get('/overview', async (_request, reply) => withClient(async (client) => {
        try {
            await expireStaleJobs();
            const [projects, presentations, statusCounts, recentJobs] = await Promise.all([
                client.query('SELECT COUNT(*)::int AS count FROM projects'),
                client.query('SELECT COUNT(*)::int AS count FROM presentations'),
                client.query('SELECT status, COUNT(*)::int AS count FROM jobs GROUP BY status'),
                client.query(`SELECT j.id, j.presentation_id, j.job_type, j.status, j.priority,
                    j.progress_percentage, j.current_step, j.error_message, j.created_at,
                    j.updated_at, j.completed_at, p.title AS presentation_title, p.project_id,
                    pr.name AS project_name
                  FROM jobs j JOIN presentations p ON p.id = j.presentation_id
                  JOIN projects pr ON pr.id = p.project_id
                  ORDER BY j.created_at DESC LIMIT 8`),
            ]);
            const counts = Object.fromEntries(statusCounts.rows.map((row) => [row.status, row.count]));
            const storage = await client.query('SELECT COALESCE(SUM(file_size_bytes),0) AS bytes FROM generated_files');
            const activeJobs = ACTIVE_STATUSES.reduce((sum, status) => sum + (counts[status] || 0), 0);
            return reply.send({
                totals: {
                    projects: projects.rows[0].count,
                    presentations: presentations.rows[0].count,
                    activeJobs,
                    completedJobs: counts.COMPLETED || 0,
                    failedJobs: (counts.FAILED || 0) + (counts.TIMED_OUT || 0),
                    storageBytes: Number(storage.rows[0].bytes),
                },
                statusCounts: counts,
                recentJobs: recentJobs.rows.map(jobDto),
            });
        }
        catch (err) {
            fastify.log.error({ err }, 'Could not load OutDeck overview');
            return reply.code(500).send({ error: 'Internal Server Error', message: 'Could not load the OutDeck overview.' });
        }
    }));

    fastify.get('/projects', async (request, reply) => withClient(async (client) => {
        try {
            const query = request.query || {};
            const limit = Math.max(1, Math.min(Number(query.limit) || 50, 100));
            const search = typeof query.search === 'string' ? `%${query.search.trim()}%` : null;
            const offset = Math.max(0, Math.floor(Number(query.offset) || 0));
            const result = await client.query(`SELECT pr.id, pr.name, pr.description, pr.settings,
                    pr.created_at, pr.updated_at, COUNT(DISTINCT p.id)::int AS presentation_count,
                    MAX(p.updated_at) AS latest_presentation_at
                FROM projects pr LEFT JOIN presentations p ON p.project_id = pr.id
                WHERE ($1::text IS NULL OR pr.name ILIKE $1 OR COALESCE(pr.description, '') ILIKE $1)
                GROUP BY pr.id ORDER BY pr.updated_at DESC LIMIT $2 OFFSET $3`, [search, limit, offset]);
            const total = await client.query("SELECT COUNT(*)::int AS count FROM projects WHERE ($1::text IS NULL OR name ILIKE $1 OR COALESCE(description, '') ILIKE $1)", [search]);
            return reply.send({ items: result.rows.map((row) => ({
                id: row.id, name: row.name, description: row.description || '', settings: row.settings,
                presentationCount: row.presentation_count, latestPresentationAt: row.latest_presentation_at,
                createdAt: row.created_at, updatedAt: row.updated_at,
            })), meta: { limit, offset, total: total.rows[0].count, returned: result.rowCount } });
        }
        catch (err) {
            fastify.log.error({ err }, 'Could not list projects');
            return reply.code(500).send({ error: 'Internal Server Error', message: 'Could not list projects.' });
        }
    }));

    fastify.post('/projects', async (request, reply) => withClient(async (client) => {
        const body = request.body || {};
        const name = typeof body.name === 'string' ? body.name.trim() : '';
        const description = typeof body.description === 'string' ? body.description.trim() : '';
        const settings = body.settings && typeof body.settings === 'object' && !Array.isArray(body.settings) ? body.settings : {};
        if (!name || name.length > 200 || description.length > 2000) {
            return reply.code(400).send({ error: 'Invalid Request', message: 'Provide a project name (1–200 characters) and a description up to 2,000 characters.' });
        }
        if (Buffer.byteLength(JSON.stringify(settings), 'utf8') > 16000) {
            return reply.code(400).send({ error: 'Invalid Request', message: 'Project settings are too large.' });
        }
        try {
            const owner = request.principal?.kind === 'user'
                ? { rowCount: 1, rows: [{ id: request.principal.id }] }
                : await client.query('SELECT id FROM users ORDER BY created_at ASC LIMIT 1');
            if (!owner.rowCount) {
                return reply.code(409).send({ error: 'USER_REQUIRED', message: 'Create an OutDeck user before creating a project.' });
            }
            const result = await client.query(`INSERT INTO projects (user_id, name, description, settings)
                VALUES ($1, $2, $3, $4::jsonb) RETURNING id, name, description, settings, created_at, updated_at`, [owner.rows[0].id, name, description || null, JSON.stringify(settings)]);
            const row = result.rows[0];
            return reply.code(201).send({ id: row.id, name: row.name, description: row.description || '', settings: row.settings, presentationCount: 0, createdAt: row.created_at, updatedAt: row.updated_at });
        }
        catch (err) {
            fastify.log.error({ err }, 'Could not create project');
            return reply.code(500).send({ error: 'Internal Server Error', message: 'Could not create project.' });
        }
    }));

    fastify.get('/projects/:projectId/presentations', async (request, reply) => withClient(async (client) => {
        const { projectId } = request.params;
        if (!validUuid(projectId)) return reply.code(400).send({ error: 'Invalid Request', message: 'Project ID must be a UUID.' });
        try {
            await expireStaleJobs();
            const project = await client.query('SELECT id FROM projects WHERE id=$1',[projectId]);
            if (!project.rowCount) return reply.code(404).send({message:'Projeto não encontrado.'});
            const result = await client.query(PRESENTATION_SELECT + ' WHERE p.project_id=$1 ORDER BY p.updated_at DESC',[projectId]);
            return reply.send(result.rows.map(presentationDto));
        }
        catch (err) {
            fastify.log.error({ err, projectId }, 'Could not list project presentations');
            return reply.code(500).send({ error: 'Internal Server Error', message: 'Could not list presentations.' });
        }
    }));

    fastify.post('/projects/:projectId/presentations', async (request, reply) => withClient(async (client) => {
        const { projectId } = request.params;
        const body = request.body || {};
        const title = typeof body.title === 'string' ? body.title.trim() : '';
        if (!validUuid(projectId)) return reply.code(400).send({ error: 'Invalid Request', message: 'Project ID must be a UUID.' });
        if (!title || title.length > 255) return reply.code(400).send({ error: 'Invalid Request', message: 'Provide a presentation title (1–255 characters).' });
        const theme = body.themeConfig || body.theme_config || {};
        if (!theme || typeof theme !== 'object' || Array.isArray(theme)) return reply.code(400).send({ error: 'Invalid Request', message: 'Theme configuration must be an object.' });
        try {
            const project = await client.query('SELECT id FROM projects WHERE id = $1', [projectId]);
            if (!project.rowCount) return reply.code(404).send({ error: 'Not Found', message: 'Project not found.' });
            const result = await client.query(`INSERT INTO presentations (project_id, title, theme_config)
                VALUES ($1, $2, $3) RETURNING id, project_id, title, theme_config, status, created_at, updated_at`, [projectId, title, JSON.stringify(theme)]);
            const row = result.rows[0];
            return reply.code(201).send({ id: row.id, projectId: row.project_id, title: row.title, themeConfig: row.theme_config, status: row.status, slideCount: 0, createdAt: row.created_at, updatedAt: row.updated_at });
        }
        catch (err) {
            fastify.log.error({ err, projectId }, 'Could not create presentation');
            return reply.code(500).send({ error: 'Internal Server Error', message: 'Could not create presentation.' });
        }
    }));

    fastify.get('/jobs', async (request, reply) => withClient(async (client) => {
        await expireStaleJobs();
        const query = request.query || {};
        const limit = Math.max(1, Math.min(Number(query.limit) || 50, 100));
        const offset = Math.max(0, Math.floor(Number(query.offset) || 0));
        const search = typeof query.search === 'string' ? `%${query.search.trim().slice(0,200)}%` : null;
        const status = typeof query.status === 'string' ? query.status : null;
        if (status && !['QUEUED','DISPATCHED','GENERATING_OUTLINE','EXPANDING_SLIDES','WAITING_FOR_ASSETS','RENDERING_PPTX','GENERATING_PREVIEWS','PERSISTING_RESULTS','COMPLETED','RETRYING','FAILED','CANCELLED','TIMED_OUT'].includes(status)) {
            return reply.code(400).send({ error: 'Invalid Request', message: 'Unknown job status filter.' });
        }
        try {
            const result = await client.query(`SELECT j.id, j.presentation_id, j.job_type, j.status, j.priority,
                    j.progress_percentage, j.current_step, j.error_message, j.created_at, j.updated_at, j.completed_at,
                    p.title AS presentation_title, p.project_id, pr.name AS project_name
                FROM jobs j JOIN presentations p ON p.id = j.presentation_id
                JOIN projects pr ON pr.id = p.project_id
                WHERE ($1::job_status_enum IS NULL OR j.status = $1::job_status_enum)
                AND ($4::text IS NULL OR p.title ILIKE $4 OR pr.name ILIKE $4)
                ORDER BY j.created_at DESC LIMIT $2 OFFSET $3`, [status, limit, offset, search]);
            const total = await client.query('SELECT COUNT(*)::int AS count FROM jobs j JOIN presentations p ON p.id=j.presentation_id JOIN projects pr ON pr.id=p.project_id WHERE ($1::job_status_enum IS NULL OR j.status=$1::job_status_enum) AND ($2::text IS NULL OR p.title ILIKE $2 OR pr.name ILIKE $2)', [status,search]);
            return reply.send({ items: result.rows.map(jobDto), meta: { limit, offset, total: total.rows[0].count } });
        }
        catch (err) {
            fastify.log.error({ err }, 'Could not list jobs');
            return reply.code(500).send({ error: 'Internal Server Error', message: 'Could not list generation jobs.' });
        }
    }));

    fastify.delete('/jobs/:jobId', async (request, reply) => withClient(async (client) => {
        const { jobId } = request.params;
        if (!validUuid(jobId)) return reply.code(400).send({ error: 'Invalid Request', message: 'Job ID must be a UUID.' });
        let staged = [];
        let committed = false;
        await expireStaleJobs();
        try {
            await client.query('BEGIN');
            const lookup = await client.query('SELECT presentation_id FROM jobs WHERE id=$1',[jobId]);
            if (!lookup.rowCount) { await client.query('ROLLBACK'); return reply.code(404).send({message:'Geração não encontrada.'}); }
            await client.query('SELECT id FROM presentations WHERE id=$1 FOR UPDATE',[lookup.rows[0].presentation_id]);
            const job = await client.query('SELECT id, presentation_id, revision_id, status FROM jobs WHERE id = $1 FOR UPDATE', [jobId]);
            if (!job.rowCount) {
                await client.query('ROLLBACK');
                return reply.code(404).send({ error: 'Not Found', message: 'Generation not found.' });
            }
            if (ACTIVE_STATUSES.includes(job.rows[0].status)) {
                await client.query('ROLLBACK');
                return reply.code(409).send({ error: 'JOB_ACTIVE', message: 'A geração precisa terminar antes de ser excluída.' });
            }

            const presentation = await client.query('SELECT id, current_revision_id, active_job_id, status FROM presentations WHERE id = $1 FOR UPDATE', [job.rows[0].presentation_id]);
            if (!presentation.rowCount) {
                await client.query('ROLLBACK');
                return reply.code(404).send({ error: 'Not Found', message: 'Presentation not found.' });
            }
            const row = presentation.rows[0];
            const removesCurrentRevision = Boolean(job.rows[0].revision_id && row.current_revision_id === job.rows[0].revision_id);
            const clearsFailedPresentation = ['FAILED', 'CANCELLED', 'TIMED_OUT'].includes(job.rows[0].status) && row.status === 'failed' && !row.active_job_id;
            if (removesCurrentRevision || row.active_job_id === jobId || clearsFailedPresentation) {
                let nextRevisionId = row.current_revision_id;
                if (removesCurrentRevision) {
                    const fallback = await client.query(`SELECT j.revision_id
                        FROM jobs j
                        WHERE j.presentation_id = $1 AND j.id <> $2 AND j.status = 'COMPLETED'
                          AND j.revision_id IS NOT NULL
                          AND EXISTS (SELECT 1 FROM generated_files gf WHERE gf.job_id = j.id AND gf.file_type IN ('pptx', 'pdf'))
                        ORDER BY j.completed_at DESC NULLS LAST, j.created_at DESC LIMIT 1`, [job.rows[0].presentation_id, jobId]);
                    nextRevisionId = fallback.rows[0]?.revision_id || null;
                }
                await client.query(`UPDATE presentations
                    SET current_revision_id = $1,
                        active_job_id = CASE WHEN active_job_id = $2 THEN NULL ELSE active_job_id END,
                        status = CASE
                          WHEN active_job_id IS NOT NULL AND active_job_id <> $2 THEN 'generating'
                          WHEN $1::uuid IS NOT NULL THEN 'ready'
                          ELSE 'draft'
                        END::presentation_status,
                        updated_at = NOW()
                    WHERE id = $3`, [nextRevisionId, jobId, job.rows[0].presentation_id]);
            }

            const files = await client.query('SELECT file_size_bytes FROM generated_files WHERE job_id = $1', [jobId]);
            const deletedBytes = files.rows.reduce((total, file) => total + Number(file.file_size_bytes || 0), 0);
            staged = await stageJobDirectories([jobId]);
            const deletedDirectory = staged.length > 0;
            await client.query('DELETE FROM jobs WHERE id = $1', [jobId]);
            if (job.rows[0].revision_id) await client.query(`DELETE FROM revisions r WHERE r.id=$1
                AND NOT EXISTS(SELECT 1 FROM jobs WHERE revision_id=r.id)
                AND NOT EXISTS(SELECT 1 FROM generated_files WHERE revision_id=r.id)
                AND NOT EXISTS(SELECT 1 FROM presentations WHERE current_revision_id=r.id)`,[job.rows[0].revision_id]);
            await client.query('COMMIT'); committed = true;
            const cleanupPending = !(await purgeDirectories(staged));
            return reply.send({
                jobId,
                deleted: true,
                deletedFiles: files.rowCount,
                deletedBytes,
                deletedDirectory,
                cleanupPending,
            });
        }
        catch (err) {
            if (!committed) { try { await client.query('ROLLBACK'); await rollbackDirectories(staged); } catch (restoreError) { fastify.log.error({err:restoreError},'Could not restore quarantined files'); } }
            fastify.log.error({ err, jobId }, 'Could not delete generation and its files');
            return reply.code(500).send({ error: 'Internal Server Error', message: 'Não foi possível excluir a geração e seus arquivos.' });
        }
    }));

    fastify.get('/jobs/:jobId/events/stream', async (request, reply) => {
        const { jobId } = request.params;
        if (!validUuid(jobId)) return reply.code(400).send({ error: 'Invalid Request', message: 'Job ID must be a UUID.' });
        const client = await (0, index_js_1.getClient)();
        try {
            const exists = await client.query('SELECT id FROM jobs WHERE id = $1', [jobId]);
            if (!exists.rowCount) return reply.code(404).send({ error: 'Not Found', message: 'Job not found.' });
        }
        finally {
            client.release();
        }
        reply.hijack();
        const raw = reply.raw;
        raw.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
        raw.write(': OutDeck job stream connected\n\n');
        let closed = false;
        let cursor = null;
        request.raw.on('close', () => { closed = true; });
        while (!closed) {
            let client;
            try {
                client = await (0, index_js_1.getClient)();
                const jobResult = await client.query(`SELECT j.id, j.presentation_id, j.status, j.progress_percentage, j.current_step,
                    j.error_message, j.updated_at, j.completed_at, p.title AS presentation_title
                    FROM jobs j JOIN presentations p ON p.id = j.presentation_id WHERE j.id = $1`, [jobId]);
                if (!jobResult.rowCount) break;
                const job = jobResult.rows[0];
                const events = await client.query(`SELECT id, event_type, status, step_name, message, payload, created_at
                    FROM job_events WHERE job_id = $1 AND ($2::timestamptz IS NULL OR created_at > $2)
                    ORDER BY created_at ASC`, [jobId, cursor]);
                if (events.rowCount) cursor = events.rows[events.rowCount - 1].created_at;
                raw.write(`event: snapshot\ndata: ${JSON.stringify({ job: { id: job.id, presentationId: job.presentation_id, presentationTitle: job.presentation_title, status: job.status, progressPercentage: job.progress_percentage, currentStep: job.current_step, errorMessage: job.error_message, updatedAt: job.updated_at, completedAt: job.completed_at }, events: events.rows })}\n\n`);
                if (['COMPLETED', 'FAILED', 'CANCELLED', 'TIMED_OUT'].includes(job.status)) break;
            }
            catch (err) {
                fastify.log.error({ err, jobId }, 'Job event stream polling failed');
                raw.write(`event: error\ndata: {"message":"Unable to refresh job status"}\n\n`);
                break;
            }
            finally {
                if (client) client.release();
            }
            await new Promise((resolve) => setTimeout(resolve, 1500));
        }
        raw.end();
    });
};
exports.consoleRoutes = consoleRoutes;
