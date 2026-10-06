"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ProcessorCallbackSchema = exports.GeneratedFileItemSchema = exports.ProcessorThumbnailMetaSchema = exports.ProcessorArtifactMetaSchema = exports.N8nCallbackSchema = exports.GeneratePresentationBodySchema = exports.GeneratePresentationParamsSchema = exports.JobStatusEnum = void 0;
const zod_1 = require("zod");
exports.JobStatusEnum = zod_1.z.enum([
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
// Route params schema for /presentations/:id/generate
exports.GeneratePresentationParamsSchema = zod_1.z.object({
    id: zod_1.z.string().uuid({ message: 'Presentation ID must be a valid UUID' }),
});
// Optional body payload when initiating generation
exports.GeneratePresentationBodySchema = zod_1.z
    .object({
    prompt: zod_1.z.string().trim().min(1).max(8000).optional(),
    briefing: zod_1.z.string().trim().min(1).max(8000).optional(),
    objective: zod_1.z.string().trim().max(1200).optional(),
    language: zod_1.z.string().trim().max(80).optional(),
    tone: zod_1.z.string().trim().max(120).optional(),
    audience: zod_1.z.string().trim().max(500).optional(),
    slideCount: zod_1.z.number().int().min(1).max(50).optional(),
    slideCountTarget: zod_1.z.number().int().min(1).max(50).optional(),
    themeConfig: zod_1.z.record(zod_1.z.any()).optional(),
    theme_config: zod_1.z.record(zod_1.z.any()).optional(),
})
    .optional()
    .default({});
// Callback payload from n8n orchestrator
exports.N8nCallbackSchema = zod_1.z.object({
    jobId: zod_1.z.string().uuid({ message: 'jobId must be a valid UUID' }),
    status: exports.JobStatusEnum,
    progress: zod_1.z.number().min(0).max(100).optional(),
    stepName: zod_1.z.string().optional(),
    message: zod_1.z.string().optional(),
    slideSpecs: zod_1.z.array(zod_1.z.record(zod_1.z.any())).optional(),
    error: zod_1.z.union([zod_1.z.string(), zod_1.z.record(zod_1.z.any())]).optional(),
    payload: zod_1.z.record(zod_1.z.any()).optional(),
});
// Artifact metadata item produced by processor
exports.ProcessorArtifactMetaSchema = zod_1.z.object({
    storage_key: zod_1.z.string().min(1),
    size_bytes: zod_1.z.number().int().positive(),
    sha256: zod_1.z.string().length(64),
});
exports.ProcessorThumbnailMetaSchema = exports.ProcessorArtifactMetaSchema.extend({
    slide_index: zod_1.z.number().int().min(0),
});
exports.GeneratedFileItemSchema = zod_1.z.object({
    file_type: zod_1.z.enum(['pptx', 'pdf', 'slide_thumbnail', 'full_preview_zip']),
    slide_index: zod_1.z.number().int().min(0).optional().nullable(),
    file_size_bytes: zod_1.z.number().int().positive(),
    storage_path: zod_1.z.string().min(1),
    checksum_sha256: zod_1.z.string().length(64),
    download_url: zod_1.z.string().min(1),
    expires_at: zod_1.z.string().optional().nullable(),
});
// Callback payload from processor microservice
exports.ProcessorCallbackSchema = zod_1.z.object({
    jobId: zod_1.z.string().uuid({ message: 'jobId must be a valid UUID' }),
    status: zod_1.z.enum(['COMPLETED', 'FAILED', 'completed', 'failed']).optional().default('COMPLETED'),
    manifest: zod_1.z.record(zod_1.z.any()).optional(),
    files: zod_1.z.array(exports.GeneratedFileItemSchema).optional(),
    artifacts: zod_1.z
        .object({
        pptx: exports.ProcessorArtifactMetaSchema.optional(),
        pdf: exports.ProcessorArtifactMetaSchema.optional(),
        thumbnails: zod_1.z.array(exports.ProcessorThumbnailMetaSchema).optional(),
    })
        .optional(),
    validation: zod_1.z
        .object({
        pptx_non_empty: zod_1.z.boolean().optional(),
        pptx_zip_valid: zod_1.z.boolean().optional(),
        pdf_generated: zod_1.z.boolean().optional(),
        thumbnails_generated: zod_1.z.boolean().optional(),
        warnings: zod_1.z.array(zod_1.z.string()).optional(),
    })
        .optional(),
    error: zod_1.z.string().optional(),
});
//# sourceMappingURL=job.js.map
