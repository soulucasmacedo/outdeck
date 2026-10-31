import { FastifyInstance, FastifyPluginAsync } from 'fastify';
import { getClient, query } from '../db/index.js';
import {
  GeneratePresentationBodySchema,
  GeneratePresentationParamsSchema,
} from '../schemas/job.js';
import { DESIGN_CONTRACT, DESIGN_CONTRACT_PROMPT } from '../services/design-contract.js';
import { DEFAULT_FAMILY, DEFAULT_PALETTE, referencePipelineVersion, expireStaleJobs, isReferencePipeline, referenceFamilies } from '../services/studio.js';

export const presentationRoutes: FastifyPluginAsync = async (fastify: FastifyInstance) => {
  fastify.post<{
    Params: { id: string };
    Body: Record<string, any>;
  }>('/presentations/:id/generate', async (request, reply) => {
    // 1. Validate presentation UUID
    const paramsParsed = GeneratePresentationParamsSchema.safeParse(request.params);
    if (!paramsParsed.success) {
      return reply.status(400).send({
        error: 'Invalid Request',
        message: paramsParsed.error.issues[0]?.message || 'Invalid presentation ID format.',
      });
    }
    const presentationId = paramsParsed.data.id;

    // 2. Validate body payload
    const bodyParsed = GeneratePresentationBodySchema.safeParse(request.body || {});
    if (!bodyParsed.success) {
      return reply.status(400).send({ error: 'Invalid Request', message: bodyParsed.error.issues[0]?.message || 'Invalid generation request.' });
    }
    const webhookUrl = process.env.N8N_WEBHOOK_URL;
    if (!webhookUrl) return reply.code(503).send({message:'O serviço de geração ainda não está conectado.'});
    if (!bodyParsed.data.prompt?.trim() && !bodyParsed.data.objective?.trim() && !bodyParsed.data.sourceMaterial?.trim()) {
      return reply.code(400).send({message:'Informe o objetivo ou o briefing da apresentação.'});
    }
    const reference = isReferencePipeline();
    const inputPayload: Record<string, any> = {
      ...bodyParsed.data,
      ...(reference ? {pipeline:referencePipelineVersion()} : {designContract:DESIGN_CONTRACT}),
      prompt: reference ? (bodyParsed.data.prompt?.trim() || [
        `Título: ${bodyParsed.data.title || ''}`, `Objetivo: ${bodyParsed.data.objective || ''}`,
        `Público: ${bodyParsed.data.audience || ''}`, `Mensagem central: ${bodyParsed.data.keyMessage || ''}`,
        `Material de referência:\n${bodyParsed.data.sourceMaterial || ''}`,
        `Ação final: ${bodyParsed.data.callToAction || ''}`, `Tom: ${bodyParsed.data.tone || ''}`,
      ].join('\n\n')) : [bodyParsed.data.prompt?.trim(), DESIGN_CONTRACT_PROMPT].filter(Boolean).join('\n\n'),
    };
    await expireStaleJobs();

    // 3. Acquire DB Client for transactional enqueueing
    const client = await getClient();
    let jobId: string;

    try {
      await client.query('BEGIN');

      // Check if presentation exists and lock record
      const presResult = await client.query(
        'SELECT id, title, project_id, status, theme_config FROM presentations WHERE id = $1 FOR UPDATE',
        [presentationId]
      );

      if (presResult.rowCount === 0) {
        await client.query('ROLLBACK');
        return reply.status(404).send({
          error: 'Not Found',
          message: `Presentation ${presentationId} not found.`,
        });
      }

      const presentation = presResult.rows[0];
      inputPayload.title = bodyParsed.data.title?.trim() || presentation.title;
      inputPayload.themeConfig = {...(presentation.theme_config || {}),...(bodyParsed.data.themeConfig || {})};
      if (Buffer.byteLength(JSON.stringify(inputPayload.themeConfig),'utf8')>16000) {
        await client.query('ROLLBACK');return reply.code(400).send({message:'A configuração visual excede o tamanho permitido.'});
      }
      if (reference) {
        const theme=inputPayload.themeConfig;
        const family = theme.style_selection==='agent' ? 'auto' : theme.design_family || DEFAULT_FAMILY;
        if (family!=='auto' && !Object.hasOwn(referenceFamilies,family)) {
          await client.query('ROLLBACK'); return reply.code(400).send({message:'Família de composição desconhecida.'});
        }
        if(referencePipelineVersion()==='reference-v4' && family==='auto') {
          await client.query('ROLLBACK'); return reply.code(503).send({message:'A seleção automática aguarda a ativação do novo fluxo.'});
        }
        const supplied=theme.brand_palette || {};
        const palette={background:supplied.background ?? theme.background_color ?? DEFAULT_PALETTE.background,
          ink:supplied.ink ?? theme.brand_ink_color ?? DEFAULT_PALETTE.ink,
          primary:supplied.primary ?? theme.accent_color ?? theme.primary_color ?? DEFAULT_PALETTE.primary,
          secondary:supplied.secondary ?? theme.secondary_color ?? DEFAULT_PALETTE.secondary};
        if(Object.values(palette).some(value=>typeof value!=='string'||!/^#?[0-9a-f]{6}$/i.test(value))) {
          await client.query('ROLLBACK'); return reply.code(400).send({message:'Informe quatro cores válidas em hexadecimal com seis dígitos.'});
        }
        for(const key of Object.keys(palette) as (keyof typeof palette)[]) palette[key]=palette[key].replace(/^#/,'').toUpperCase();
        inputPayload.themeConfig={...theme,design_family:family,style_selection:family==='auto'?'agent':'explicit',preserve_brand_palette:true,
          brand_palette:palette,background_color:palette.background,brand_ink_color:palette.ink,primary_color:palette.primary,accent_color:palette.primary,secondary_color:palette.secondary};
        delete inputPayload.themeConfig.resolved_design_family;
        delete inputPayload.themeConfig.design_direction;
      }

      const activeResult = await client.query(
        `SELECT id FROM jobs WHERE presentation_id = $1 AND status IN
          ('QUEUED','DISPATCHED','GENERATING_OUTLINE','EXPANDING_SLIDES','WAITING_FOR_ASSETS',
           'RENDERING_PPTX','GENERATING_PREVIEWS','PERSISTING_RESULTS','RETRYING')
         ORDER BY created_at DESC LIMIT 1`,
        [presentationId]
      );
      if (activeResult.rowCount) {
        await client.query('ROLLBACK');
        return reply.status(409).send({ error: 'Generation In Progress', message: 'A generation job is already active.', jobId: activeResult.rows[0].id });
      }

      // Insert new Job in QUEUED status
      const jobInsertResult = await client.query(
        `INSERT INTO jobs (
          presentation_id,
          job_type,
          status,
          priority,
          progress_percentage,
          current_step,
          input_payload
        ) VALUES ($1, $2, $3, $4, $5, $6, $7)
        RETURNING id`,
        [
          presentationId,
          'generate_full_deck',
          'QUEUED',
          10,
          0,
          'Job enfileirado',
          JSON.stringify(inputPayload),
        ]
      );

      jobId = jobInsertResult.rows[0].id;

      // Update presentation state
      await client.query(
        `UPDATE presentations
         SET status = 'generating',
             active_job_id = $1,
             title = $3,
             theme_config = $4::jsonb,
             updated_at = NOW()
         WHERE id = $2`,
        [jobId, presentationId, inputPayload.title, JSON.stringify(inputPayload.themeConfig)]
      );
      await client.query('UPDATE projects SET updated_at=NOW() WHERE id=$1',[presentation.project_id]);

      // Insert initial audit event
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
          'JOB_CREATED',
          'QUEUED',
          'ENQUEUE',
          'Job de geração enfileirado com sucesso',
          JSON.stringify({ presentationId, title: presentation.title, inputPayload, requestedBy: request.principal?.id || null }),
        ]
      );

      await client.query('COMMIT');
    } catch (err: any) {
      await client.query('ROLLBACK');
      request.log.error({ err, presentationId }, 'Failed to enqueue presentation generation job');
      return reply.status(500).send({
        error: 'Internal Server Error',
        message: 'Could not enqueue generation job.',
      });
    } finally {
      client.release();
    }

    // 4. Dispatch webhook to n8n asynchronously (non-blocking)
    const n8nWebhookUrl = webhookUrl;
    if (n8nWebhookUrl) {
      fetch(n8nWebhookUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Source': 'pptx-api',
          'X-OutDeck-Webhook-Secret': process.env.N8N_WEBHOOK_SECRET || '',
        },
        body: JSON.stringify({
          jobId,
          presentationId,
          payload: inputPayload,
        }),
        signal: AbortSignal.timeout(20000),
      })
        .then(async (res) => {
          if (!res.ok) {
            throw new Error(`O webhook de geração respondeu HTTP ${res.status}.`);
          } else {
            request.log.info({ jobId }, 'n8n webhook triggered successfully');
          }
        })
        .catch(async (dispatchError: any) => {
          request.log.error(
            { jobId, err: dispatchError.message },
            'Failed to dispatch webhook to n8n'
          );
          try {
            const failed = await query(`UPDATE jobs SET status='FAILED',error_message=$2,current_step='Falha ao iniciar geração',completed_at=NOW()
              WHERE id=$1 AND status='QUEUED' RETURNING id`,[jobId,'Não foi possível iniciar a geração. Tente novamente.']);
            if(failed.rowCount) await query(`INSERT INTO job_events(job_id,event_type,status,step_name,message) VALUES($1,'DISPATCH_FAILED','FAILED','DISPATCH',$2)`,[jobId,'Não foi possível conectar ao serviço de geração.']);
          } catch(err) { request.log.error({err,jobId},'Could not persist dispatch failure'); }
        });
    } else {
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
