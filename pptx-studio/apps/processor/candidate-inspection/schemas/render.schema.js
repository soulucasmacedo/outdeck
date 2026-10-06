"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.RenderRequestSchema = exports.SlideSpecSchema = exports.SlideLayoutTypeSchema = exports.AssetMappingSchema = exports.ThemeConfigSchema = void 0;
const zod_1 = require("zod");
const safe_job_id_1 = require("../utils/safe-job-id");
const HexColorSchema = zod_1.z
    .string()
    .regex(/^#?[0-9A-Fa-f]{6}$/, { message: 'Invalid 6-digit hex color format (e.g. 0F172A or #0F172A)' });
exports.ThemeConfigSchema = zod_1.z.object({
    primary_color: HexColorSchema.optional(),
    secondary_color: HexColorSchema.optional(),
    accent_color: HexColorSchema.optional(),
    background_color: HexColorSchema.optional(),
    font_header: zod_1.z.string().default('Arial'),
    font_body: zod_1.z.string().default('Arial'),
    aspect_ratio: zod_1.z.enum(['16:9', '4:3']).default('16:9'),
    visual_style: zod_1.z.enum(['editorial_minimal', 'executive_dark', 'bold_future']).default('editorial_minimal'),
});
exports.AssetMappingSchema = zod_1.z.object({
    placeholder_id: zod_1.z.string().min(1),
    storage_key: zod_1.z
        .string()
        .min(1)
        .refine((val) => !val.startsWith('/') && !val.includes('..') && !val.includes('\\'), {
        message: 'storage_key must be a relative path and cannot contain directory traversal (..) or leading slashes',
    }),
});
exports.SlideLayoutTypeSchema = zod_1.z.enum(['title_slide', 'bullet_points', 'two_columns', 'stat_highlight', 'quote', 'table_grid', 'closing_slide'], {
    errorMap: () => ({
        message: "Unsupported layout_type. Use one of: 'title_slide', 'bullet_points', 'two_columns', 'stat_highlight', 'quote', 'table_grid', 'closing_slide'",
    }),
});
exports.SlideSpecSchema = zod_1.z.object({
    slide_index: zod_1.z.number().int().min(0),
    layout_type: exports.SlideLayoutTypeSchema,
    title: zod_1.z.string().min(1),
    subtitle: zod_1.z.string().optional().default(''),
    structured_content: zod_1.z.record(zod_1.z.any()).default({}),
    speaker_notes: zod_1.z.string().optional().default(''),
    asset_mappings: zod_1.z.array(exports.AssetMappingSchema).optional().default([]),
});
exports.RenderRequestSchema = zod_1.z.object({
    job_id: safe_job_id_1.SafeJobIdSchema,
    presentation_title: zod_1.z.string().min(1).max(255),
    theme_config: exports.ThemeConfigSchema.default({}),
    slides: zod_1.z.array(exports.SlideSpecSchema).min(1, 'At least 1 slide is required'),
});
