import families from './reference-families.json';
import { query } from '../db/index.js';

export const ACTIVE_STATUSES = ['QUEUED', 'DISPATCHED', 'GENERATING_OUTLINE', 'EXPANDING_SLIDES', 'WAITING_FOR_ASSETS', 'RENDERING_PPTX', 'GENERATING_PREVIEWS', 'PERSISTING_RESULTS', 'RETRYING'];
export const TERMINAL_STATUSES = ['COMPLETED', 'FAILED', 'CANCELLED', 'TIMED_OUT'];
export const DEFAULT_FAMILY = 'auto';
export const DEFAULT_PALETTE = {background:'F4EDE2',ink:'382824',primary:'7A3444',secondary:'A96D58'};
export const referencePipelineVersion = () => /pptx-generate-reference-v5\/?$/.test(process.env.N8N_WEBHOOK_URL || '') ? 'reference-v5' : 'reference-v4';
export const referenceFamilies = families;
export const isReferencePipeline = () => /pptx-generate-reference-v[45]\/?$/.test(process.env.N8N_WEBHOOK_URL || '');

export function briefDto(payload: Record<string, any> = {}) {
  const keys = ['title', 'objective', 'audience', 'keyMessage', 'sourceMaterial', 'callToAction', 'tone', 'visualDirection', 'slideCount', 'assets', 'themeConfig', 'questionnaire'];
  const brief = Object.fromEntries(keys.filter(key => payload[key] !== undefined).map(key => [key, payload[key]]));
  // Legacy prompts included renderer instructions; only expose the user's initial text.
  brief.prompt = String(payload.prompt || '').split('Você atua como copywriter estratégico')[0].trim();
  return brief;
}

export function fileDto(row: Record<string, any>) {
  return { id: row.id, fileType: row.file_type, slideIndex: row.slide_index, sizeBytes: Number(row.file_size_bytes), downloadUrl: row.download_url, createdAt: row.created_at, revisionId: row.revision_id, jobId: row.job_id };
}

export function jobDto(row: Record<string, any>) {
  return { id: row.id, presentationId: row.presentation_id, presentationTitle: row.presentation_title, projectId: row.project_id, projectName: row.project_name, jobType: row.job_type, status: row.status, progressPercentage: row.progress_percentage, currentStep: row.current_step, errorMessage: row.error_message, createdAt: row.created_at, updatedAt: row.updated_at, completedAt: row.completed_at, revisionId: row.revision_id, revisionNumber: row.revision_number, designFamily: row.result_metadata?.manifest?.theme_config?.design_family || row.design_family };
}

export const PRESENTATION_SELECT = `SELECT p.*, pr.name AS project_name,
  lj.id AS latest_job_id, lj.status AS latest_job_status, lj.input_payload,
  r.revision_number,
  GREATEST((SELECT COUNT(*) FROM slide_specs WHERE revision_id = p.current_revision_id),
    (SELECT COUNT(*) FROM generated_files WHERE presentation_id = p.id AND revision_id = p.current_revision_id AND file_type = 'slide_thumbnail'))::int AS slide_count,
  (SELECT download_url FROM generated_files WHERE presentation_id = p.id AND revision_id = p.current_revision_id AND file_type = 'slide_thumbnail' ORDER BY slide_index LIMIT 1) AS thumbnail_url,
  (SELECT COALESCE(SUM(file_size_bytes),0) FROM generated_files WHERE presentation_id = p.id) AS storage_bytes,
  (SELECT COUNT(*)::int FROM jobs WHERE presentation_id = p.id) AS generation_count
  FROM presentations p JOIN projects pr ON pr.id = p.project_id
  LEFT JOIN revisions r ON r.id = p.current_revision_id
  LEFT JOIN LATERAL (SELECT id, status, input_payload FROM jobs WHERE presentation_id = p.id ORDER BY created_at DESC LIMIT 1) lj ON TRUE`;

export function presentationDto(row: Record<string, any>) {
  return { id: row.id, projectId: row.project_id, projectName: row.project_name, title: row.title, themeConfig: row.theme_config, status: row.status, currentRevisionId: row.current_revision_id, activeJobId: row.active_job_id, latestJobId: row.latest_job_id, latestJobStatus: row.latest_job_status, revisionNumber: row.revision_number, slideCount: row.slide_count || 0, thumbnailUrl: row.thumbnail_url, storageBytes: Number(row.storage_bytes || 0), generationCount: row.generation_count || 0, createdAt: row.created_at, updatedAt: row.updated_at };
}

let expiryInFlight: Promise<void> | undefined;
let lastExpiry = 0;
export async function expireStaleJobs() {
  if (expiryInFlight) return expiryInFlight;
  if (Date.now() - lastExpiry < 60000) return;
  expiryInFlight = query(`WITH expired AS (UPDATE jobs SET status = 'TIMED_OUT', completed_at = NOW(),
    current_step = 'Prazo de geração excedido', error_message = 'A geração ficou mais de duas horas sem atualização. Você pode tentar novamente.'
    WHERE status = ANY($1::job_status_enum[]) AND updated_at < NOW() - INTERVAL '2 hours' RETURNING id)
    INSERT INTO job_events(job_id,event_type,status,step_name,message)
    SELECT id,'STALE_TIMEOUT','TIMED_OUT','Prazo excedido','A geração ficou mais de duas horas sem atualização e foi encerrada.' FROM expired`, [ACTIVE_STATUSES]).then(() => { lastExpiry = Date.now(); });
  try { await expiryInFlight; } finally { expiryInFlight = undefined; }
}
