import { z } from 'zod/v3';
import { AssetReferenceSchema } from './media.js';

export const JobStatusEnum = z.enum([
  'QUEUED',
  'DISPATCHED',
  'GENERATING_OUTLINE',
  'EXPANDING_SLIDES',
  'WAITING_FOR_ASSETS',
  'RENDERING_PPTX',
  'GENERATING_PREVIEWS',
  'PERSISTING_RESULTS',
  'COMPLETED',
  'RETRYING',
  'FAILED',
  'CANCELLED',
  'TIMED_OUT',
]);

export type JobStatus = z.infer<typeof JobStatusEnum>;

// Route params schema for /presentations/:id/generate
export const GeneratePresentationParamsSchema = z.object({
  id: z.string().uuid({ message: 'Presentation ID must be a valid UUID' }),
});

export type GeneratePresentationParams = z.infer<typeof GeneratePresentationParamsSchema>;

// Optional body payload when initiating generation
export const GeneratePresentationBodySchema = z
  .object({
    prompt: z.string().max(32000).optional(),
    title: z.string().max(255).optional(),
    objective: z.string().max(2000).optional(),
    audience: z.string().max(500).optional(),
    keyMessage: z.string().max(2000).optional(),
    sourceMaterial: z.string().max(20000).optional(),
    callToAction: z.string().max(1000).optional(),
    tone: z.string().max(200).optional(),
    visualDirection: z.string().max(2000).optional(),
    questionnaire: z.object({
      presentationType: z.enum(['proposal','pitch','training','report','portfolio','other']),
      audienceKnowledge: z.enum(['beginner','mixed','experienced']),
      deliveryContext: z.enum(['live','self_read','hybrid']),
      contentStatus: z.enum(['proposal','factual','mixed']),
      duration: z.string().max(100).default(''),
      audienceQuestions: z.string().max(1500).default(''),
      mustInclude: z.string().max(3000).default(''),
      avoid: z.string().max(1500).default(''),
      successCriteria: z.string().max(1500).default(''),
      brandName: z.string().max(200).default(''),
      imageDirection: z.string().max(1500).default(''),
    }).optional(),
    assets: z.array(AssetReferenceSchema).max(8).optional(),
    slideCount: z.number().int().min(3).max(20).optional(),
    themeConfig: z.record(z.any()).optional(),
  })
  .optional()
  .default({});

export type GeneratePresentationBody = z.infer<typeof GeneratePresentationBodySchema>;

// Callback payload from n8n orchestrator
export const N8nCallbackSchema = z.object({
  jobId: z.string().uuid({ message: 'jobId must be a valid UUID' }),
  status: JobStatusEnum,
  progress: z.number().min(0).max(100).optional(),
  stepName: z.string().optional(),
  message: z.string().optional(),
  slideSpecs: z.array(z.record(z.any())).optional(),
  error: z.union([z.string(), z.record(z.any())]).optional(),
  payload: z.record(z.any()).optional(),
});

export type N8nCallback = z.infer<typeof N8nCallbackSchema>;

// Artifact metadata item produced by processor
export const ProcessorArtifactMetaSchema = z.object({
  storage_key: z.string().min(1),
  size_bytes: z.number().int().positive(),
  sha256: z.string().length(64),
});

export const ProcessorThumbnailMetaSchema = ProcessorArtifactMetaSchema.extend({
  slide_index: z.number().int().min(0),
});

export const GeneratedFileItemSchema = z.object({
  file_type: z.enum(['pptx', 'pdf', 'slide_thumbnail', 'full_preview_zip']),
  slide_index: z.number().int().min(0).optional().nullable(),
  file_size_bytes: z.number().int().positive(),
  storage_path: z.string().min(1),
  checksum_sha256: z.string().length(64),
  download_url: z.string().min(1),
  expires_at: z.string().optional().nullable(),
});

export type GeneratedFileItem = z.infer<typeof GeneratedFileItemSchema>;

// Callback payload from processor microservice
export const ProcessorCallbackSchema = z.object({
  jobId: z.string().uuid({ message: 'jobId must be a valid UUID' }),
  status: z.enum(['COMPLETED', 'FAILED', 'completed', 'failed']).optional().default('COMPLETED'),
  manifest: z.record(z.any()).optional(),
  files: z.array(GeneratedFileItemSchema).optional(),
  artifacts: z
    .object({
      pptx: ProcessorArtifactMetaSchema.optional(),
      pdf: ProcessorArtifactMetaSchema.optional(),
      thumbnails: z.array(ProcessorThumbnailMetaSchema).optional(),
    })
    .optional(),
  validation: z
    .object({
      pptx_non_empty: z.boolean().optional(),
      pptx_zip_valid: z.boolean().optional(),
      pdf_generated: z.boolean().optional(),
      thumbnails_generated: z.boolean().optional(),
      warnings: z.array(z.string()).optional(),
    })
    .optional(),
  error: z.string().optional(),
});

export type ProcessorCallback = z.infer<typeof ProcessorCallbackSchema>;
