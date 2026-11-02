import type { FastifyPluginAsync } from 'fastify';
import { getClient, query } from '../db/index.js';
import { DEFAULT_FAMILY, DEFAULT_PALETTE, referencePipelineVersion, PRESENTATION_SELECT, briefDto, expireStaleJobs, fileDto, isReferencePipeline, jobDto, presentationDto, referenceFamilies } from '../services/studio.js';
import { stageJobDirectories, rollbackDirectories, purgeDirectories } from '../services/job-storage.js';
import { z } from 'zod/v3';

const Id = z.string().uuid();
const LibraryQuery = z.object({ limit: z.coerce.number().int().min(1).max(100).default(24), offset: z.coerce.number().int().min(0).default(0), search: z.string().max(200).default(''), projectId: Id.optional(), status: z.enum(['draft','generating','ready','failed']).optional() });
const descriptions: Record<string,string> = {
  brand_mono:'Hierarquia de marca, fotografia monocromática e alternância de contraste.',
  portfolio_coral:'Composição assimétrica e fotografia com cantos suaves.',
  power_lime:'Títulos condensados, acentos fortes e fotografia de alto contraste.',
  resume_olive:'Grandes títulos e colunas editoriais.',
  fashion_grid:'Grades com divisores e detalhes serifados.',
  campaign_cream:'Fotografia ampla e ritmo editorial de campanha.',
  pitch_orange:'Fotografia arquitetônica e cantos cortados.',
  brutal_editorial:'Títulos condensados enormes, painéis retos e fotografia assimétrica.',
  creator_portfolio:'Portfólio fotográfico, fundos alternados e etapas em cápsulas.',
  rounded_brand:'Base escura, grandes cartões arredondados e fotografia com respiro.',
};

export const studioRoutes: FastifyPluginAsync = async fastify => {
  fastify.get<{Params:{projectId:string}}>('/projects/:projectId',async(request,reply)=>{
    if(!Id.safeParse(request.params.projectId).success)return reply.code(400).send({message:'ID de projeto inválido.'});
    const result=await query('SELECT pr.*, (SELECT COUNT(*)::int FROM presentations WHERE project_id=pr.id) AS presentation_count FROM projects pr WHERE pr.id=$1',[request.params.projectId]);
    if(!result.rowCount)return reply.code(404).send({message:'Projeto não encontrado.'});
    const row=result.rows[0];return {id:row.id,name:row.name,description:row.description||'',settings:row.settings,presentationCount:row.presentation_count,updatedAt:row.updated_at};
  });
  fastify.get('/studio/config', async () => ({
    designStudioEnabled: process.env.DESIGN_STUDIO_ENABLED === '1',
    designReferencesEnabled: process.env.DESIGN_REFERENCES_ENABLED === '1',
    pipeline: isReferencePipeline() ? referencePipelineVersion() : 'legacy', defaultFamily: DEFAULT_FAMILY, selectionMode:'agent', defaultPalette:DEFAULT_PALETTE,
    limits: { minSlides: 3, maxSlides: 20, maxAssets: 8, maxUploadBytes: 12*1024*1024 },
    media: { pexels: Boolean(process.env.PEXELS_API_KEY), textures: Boolean(process.env.CLOUDINARY_TEXTURE_FOLDER) },
    families: Object.entries(referenceFamilies).map(([id, family]) => ({ id, name: family.name.replace(/^\d+\s*·\s*/,''), description: descriptions[id], colors: [family.paper,family.ink,family.accent], fonts: [...new Set([family.display,family.body,family.accentFont])], condensed: family.condensed, grid: family.grid })),
  }));

  fastify.get('/presentations', async (request, reply) => {
    const parsed = LibraryQuery.safeParse(request.query);
    if (!parsed.success) return reply.code(400).send({ message:'Filtros inválidos para apresentações.' });
    await expireStaleJobs();
    const {limit,offset,search,projectId,status} = parsed.data;
    const params = [search ? `%${search}%` : null,projectId || null,status || null];
    const where = `WHERE ($1::text IS NULL OR p.title ILIKE $1 OR pr.name ILIKE $1)
      AND ($2::uuid IS NULL OR p.project_id = $2) AND ($3::presentation_status IS NULL OR p.status = $3)`;
    const [rows,total] = await Promise.all([
      query(`${PRESENTATION_SELECT} ${where} ORDER BY p.updated_at DESC, p.id LIMIT $4 OFFSET $5`, [...params,limit,offset]),
      query(`SELECT COUNT(*)::int AS total FROM presentations p JOIN projects pr ON pr.id=p.project_id ${where}`,params),
    ]);
    return { items:rows.rows.map(presentationDto), meta:{limit,offset,total:total.rows[0].total} };
  });

  fastify.get<{Params:{presentationId:string}}>('/presentations/:presentationId', async (request,reply) => {
    const {presentationId} = request.params;
    if (!Id.safeParse(presentationId).success) return reply.code(400).send({message:'ID de apresentação inválido.'});
    await expireStaleJobs();
    const result = await query(`${PRESENTATION_SELECT} WHERE p.id=$1`,[presentationId]);
    if (!result.rowCount) return reply.code(404).send({message:'Apresentação não encontrada.'});
    const row = result.rows[0];
    const [files,jobs] = await Promise.all([
      query('SELECT * FROM generated_files WHERE presentation_id=$1 AND revision_id=$2 ORDER BY file_type, slide_index',[presentationId,row.current_revision_id]),
      query(`SELECT j.*, p.title AS presentation_title, p.project_id, pr.name AS project_name, r.revision_number,
        j.input_payload->'themeConfig'->>'design_family' AS design_family FROM jobs j
        JOIN presentations p ON p.id=j.presentation_id JOIN projects pr ON pr.id=p.project_id
        LEFT JOIN revisions r ON r.id=j.revision_id WHERE j.presentation_id=$1 ORDER BY j.created_at DESC`,[presentationId]),
    ]);
    return {presentation:presentationDto(row),files:files.rows.map(fileDto),jobs:jobs.rows.map(jobDto),brief:briefDto(row.input_payload || {})};
  });

  fastify.delete<{Params:{presentationId:string}}>('/presentations/:presentationId', async(request,reply) => {
    const {presentationId} = request.params;
    if (!Id.safeParse(presentationId).success) return reply.code(400).send({message:'ID de apresentação inválido.'});
    await expireStaleJobs();
    const client = await getClient();
    let staged: Awaited<ReturnType<typeof stageJobDirectories>> = [];
    let committed = false;
    try {
      await client.query('BEGIN');
      const p = await client.query('SELECT id, project_id FROM presentations WHERE id=$1 FOR UPDATE',[presentationId]);
      if (!p.rowCount) { await client.query('ROLLBACK'); return reply.code(404).send({message:'Apresentação não encontrada.'}); }
      const jobs = await client.query('SELECT id,status FROM jobs WHERE presentation_id=$1 ORDER BY id FOR UPDATE',[presentationId]);
      if(jobs.rows.some(row => !['COMPLETED','FAILED','CANCELLED','TIMED_OUT'].includes(row.status))) {
        await client.query('ROLLBACK'); return reply.code(409).send({message:'Aguarde a geração terminar antes de excluir esta apresentação.'});
      }
      const files = await client.query('SELECT COALESCE(SUM(file_size_bytes),0) AS bytes,COUNT(*)::int AS count FROM generated_files WHERE presentation_id=$1',[presentationId]);
      staged = await stageJobDirectories(jobs.rows.map(row=>row.id));
      await client.query('DELETE FROM presentations WHERE id=$1',[presentationId]);
      await client.query('UPDATE projects SET updated_at=NOW() WHERE id=$1',[p.rows[0].project_id]);
      await client.query('COMMIT'); committed = true;
      const cleanupPending = !(await purgeDirectories(staged));
      return {deleted:true,presentationId,deletedFiles:files.rows[0].count,deletedBytes:Number(files.rows[0].bytes),cleanupPending};
    } catch(err) {
      if(!committed) { await client.query('ROLLBACK'); await rollbackDirectories(staged); }
      request.log.error({err,presentationId},'Could not remove presentation');
      return reply.code(500).send({message:'Não foi possível excluir a apresentação.'});
    } finally { client.release(); }
  });
};
