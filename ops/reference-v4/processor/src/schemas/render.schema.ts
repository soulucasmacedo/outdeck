import { z } from 'zod';
import { SafeJobIdSchema } from '../utils/safe-job-id';

const HexColorSchema = z
  .string()
  .regex(/^#?[0-9A-Fa-f]{6}$/, { message: 'Invalid 6-digit hex color format (e.g. 0F172A or #0F172A)' });

const PexelsPageUrlSchema = z.string().url().refine((value) => {
  try { return new URL(value).origin === 'https://www.pexels.com'; } catch { return false; }
});

export const ThemeConfigSchema = z.object({
  primary_color: HexColorSchema.optional(),
  secondary_color: HexColorSchema.optional(),
  accent_color: HexColorSchema.optional(),
  background_color: HexColorSchema.optional(),
  font_display: z.string().default('Anton'),
  font_header: z.string().default('Manrope'),
  font_body: z.string().default('Manrope'),
  aspect_ratio: z.enum(['16:9', '4:3']).default('16:9'),
  visual_style: z.enum(['editorial_minimal', 'executive_dark', 'bold_future']).default('editorial_minimal'),
});

export type ThemeConfig = z.infer<typeof ThemeConfigSchema>;

export const AssetMappingSchema = z.object({
  placeholder_id: z.string().min(1),
  storage_key: z
    .string()
    .min(1)
    .refine((val) => !val.startsWith('/') && !val.includes('..') && !val.includes('\\'), {
      message: 'storage_key must be a relative path and cannot contain directory traversal (..) or leading slashes',
    }),
});

export type AssetMapping = z.infer<typeof AssetMappingSchema>;

export const SlideLayoutTypeSchema = z.enum(
  ['title_slide', 'bullet_points', 'two_columns', 'stat_highlight', 'quote', 'table_grid', 'closing_slide', 'freeform'],
  {
    errorMap: () => ({
      message: "Unsupported layout_type. Use 'freeform' with elements or a legacy layout: title_slide, bullet_points, two_columns, stat_highlight, quote, table_grid, closing_slide.",
    }),
  }
);

export type SlideLayoutType = z.infer<typeof SlideLayoutTypeSchema>;

const FrameSchema = z.object({
  x: z.number().finite().min(0).max(1),
  y: z.number().finite().min(0).max(1),
  width: z.number().finite().gt(0).max(1),
  height: z.number().finite().gt(0).max(1),
}).superRefine((frame, ctx) => {
  if (frame.x + frame.width > 1.001) ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Element extends beyond the right edge of the slide.' });
  if (frame.y + frame.height > 1.001) ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Element extends beyond the bottom edge of the slide.' });
});

const ElementStyleSchema = z.object({
  z_index: z.number().int().min(-1000).max(1000).default(0),
  rotation: z.number().finite().min(-360).max(360).default(0),
  opacity: z.number().min(0).max(1).default(1),
  shadow: z.object({
    color: HexColorSchema.default('000000'),
    blur: z.number().min(0).max(40).default(8),
    offset: z.number().min(0).max(40).default(3),
    angle: z.number().min(0).max(359).default(45),
    opacity: z.number().min(0).max(1).default(0.2),
  }).optional(),
});

const TextElementSchema = z.object({
  id: z.string().min(1).max(80),
  type: z.literal('text'),
  frame: FrameSchema,
  style: ElementStyleSchema.default({}),
  text: z.string().max(5000),
  font_role: z.enum(['display', 'heading', 'body', 'caption']).optional(),
  font_face: z.string().min(1).max(80).optional(),
  font_size: z.number().min(6).max(96).default(18),
  color: HexColorSchema.default('382824'),
  bold: z.boolean().default(false),
  italic: z.boolean().default(false),
  align: z.enum(['left', 'center', 'right', 'justify']).default('left'),
  valign: z.enum(['top', 'middle', 'bottom']).default('middle'),
  margin: z.number().min(0).max(32).default(0),
  fill_color: HexColorSchema.optional(),
  fill_transparency: z.number().min(0).max(100).default(0),
  corner_radius: z.number().min(0).max(1).default(0),
  border_color: HexColorSchema.optional(),
  border_width: z.number().min(0).max(8).default(0),
});

const ShapeElementSchema = z.object({
  id: z.string().min(1).max(80),
  type: z.literal('shape'),
  frame: FrameSchema,
  style: ElementStyleSchema.default({}),
  shape: z.enum(['rect', 'round_rect', 'ellipse', 'line', 'cut_rect']),
  fill_color: HexColorSchema.default('C49A78'),
  fill_transparency: z.number().min(0).max(100).default(0),
  stroke_color: HexColorSchema.optional(),
  stroke_width: z.number().min(0).max(8).default(0),
  corner_radius: z.number().min(0).max(1).default(0.15),
});

const SvgAssetElementSchema = z.object({
  id: z.string().min(1).max(80),
  type: z.literal('svg_asset'),
  frame: FrameSchema,
  style: ElementStyleSchema.default({}),
  asset_id: z.string().regex(/^(?:phosphor|flowbite):[a-z0-9]+(?:-[a-z0-9]+)*$/),
  variant: z.enum(['thin', 'light', 'regular', 'bold', 'fill', 'duotone', 'dark']).default('duotone'),
  color: HexColorSchema.optional(),
  secondary_color: HexColorSchema.optional(),
  alt_text: z.string().max(500).optional().default(''),
  flip_horizontal: z.boolean().default(false),
}).superRefine((element, ctx) => {
  if (element.asset_id.startsWith('phosphor:') && element.variant === 'dark') {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['variant'], message: 'The dark variant is only available for Flowbite illustrations.' });
  }
  if (element.asset_id.startsWith('flowbite:') && !['light', 'dark', 'duotone'].includes(element.variant)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['variant'], message: 'Flowbite illustrations support the light or dark variant.' });
  }
});

const ImageElementSchema = z.object({
  id: z.string().min(1).max(80),
  type: z.literal('image'),
  frame: FrameSchema,
  style: ElementStyleSchema.default({}),
  storage_key: z.string().regex(/^assets\/[0-9a-f-]{36}\.(png|jpe?g|webp)$/i),
  fit: z.enum(['cover', 'contain']).default('cover'),
  treatment: z.enum(['original','grayscale']).default('original'),
  corner_radius: z.number().min(0).max(0.25).default(0.05),
  alt_text: z.string().max(500).default(''),
  asset_source: z.enum(['upload', 'pexels', 'cloudinary']).optional(),
  photographer: z.string().max(200).optional(),
  photographer_url: PexelsPageUrlSchema.optional(),
  source_url: PexelsPageUrlSchema.optional(),
}).superRefine((image, ctx) => {
  if (image.asset_source === 'pexels') {
    if (!image.photographer) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['photographer'], message: 'Pexels images require photographer credit.' });
    if (!image.photographer_url) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['photographer_url'], message: 'Pexels images require photographer profile attribution.' });
    if (!image.source_url) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['source_url'], message: 'Pexels images require photo page attribution.' });
  }
});

const TextureElementSchema = z.object({
  id: z.string().min(1).max(80),
  type: z.literal('texture'),
  frame: FrameSchema,
  style: ElementStyleSchema.extend({ opacity: z.number().min(0.08).max(0.3).default(0.2) }).default({ opacity: 0.2 }),
  storage_key: z.string().regex(/^assets\/[0-9a-f-]{36}\.(png|jpe?g|webp)$/i),
  fit: z.enum(['tile', 'cover', 'contain']).default('tile'),
  tile_width_in: z.number().min(0.1).max(4).default(0.65),
  alt_text: z.string().max(500).default('Textura visual'),
});

const ChartElementSchema = z.object({
  id: z.string().min(1).max(80),
  type: z.literal('chart'),
  frame: FrameSchema,
  style: ElementStyleSchema.default({}),
  chart_type: z.enum(['bar', 'line', 'doughnut']),
  title: z.string().max(200).default(''),
  categories: z.array(z.string().min(1).max(80)).min(2).max(16),
  series: z.array(z.object({
    name: z.string().min(1).max(80),
    values: z.array(z.number().finite().min(-1_000_000_000_000).max(1_000_000_000_000)).min(2).max(16),
  })).min(1).max(4),
  colors: z.array(HexColorSchema).max(6).default([]),
  show_legend: z.boolean().default(false),
  show_values: z.boolean().default(false),
  hole_size: z.number().int().min(25).max(80).default(58),
}).superRefine((chart, ctx) => {
  chart.series.forEach((series, index) => {
    if (series.values.length !== chart.categories.length) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['series', index, 'values'], message: 'Chart series values must match the category count.' });
    }
    if (chart.chart_type === 'doughnut' && series.values.some((value) => value < 0)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['series', index, 'values'], message: 'Doughnut chart values cannot be negative.' });
    }
  });
  if (chart.chart_type === 'doughnut' && chart.series.length !== 1) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['series'], message: 'A doughnut chart must contain exactly one series.' });
  }
});

const D3NodeSchema = z.object({
  id: z.string().min(1).max(64),
  label: z.string().max(80).default(''),
  visual_weight: z.enum(['focal', 'secondary', 'supporting']).default('secondary'),
});

const D3LinkSchema = z.object({
  source: z.string().min(1).max(64),
  target: z.string().min(1).max(64),
  visual_weight: z.enum(['subtle', 'regular', 'strong']).default('regular'),
});

const D3SeriesSchema = z.object({
  name: z.string().min(1).max(80),
  values: z.array(z.number().finite().min(-1_000_000_000_000).max(1_000_000_000_000)).min(2).max(24),
});

const D3VisualElementSchema = z.object({
  id: z.string().min(1).max(80),
  type: z.literal('d3_visual'),
  frame: FrameSchema,
  style: ElementStyleSchema.default({}),
  visual_type: z.enum(['network', 'flow', 'radial', 'area']),
  title: z.string().max(200).default(''),
  alt_text: z.string().max(500).default(''),
  nodes: z.array(D3NodeSchema).max(24).optional(),
  links: z.array(D3LinkSchema).max(36).optional(),
  categories: z.array(z.string().min(1).max(80)).min(2).max(24).optional(),
  series: z.array(D3SeriesSchema).min(1).max(4).optional(),
  colors: z.array(HexColorSchema).max(6).default([]),
}).superRefine((visual, ctx) => {
  if (visual.visual_type === 'area') {
    if (!visual.categories?.length || !visual.series?.length) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['series'], message: 'D3 area visuals require categories and data series.' });
      return;
    }
    visual.series.forEach((series, index) => {
      if (series.values.length !== visual.categories?.length) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['series', index, 'values'], message: 'D3 area series values must match the category count.' });
      }
    });
    return;
  }

  if (!visual.nodes || visual.nodes.length < 2) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['nodes'], message: 'D3 relationship visuals require at least two nodes.' });
  }
  if (visual.visual_type === 'network' && (!visual.links || visual.links.length < 1)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['links'], message: 'D3 network visuals require at least one relationship.' });
  }
  const nodeIds = new Set((visual.nodes ?? []).map((node) => node.id));
  (visual.links ?? []).forEach((link, index) => {
    if (!nodeIds.has(link.source) || !nodeIds.has(link.target)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['links', index], message: 'D3 links must reference existing node IDs.' });
    }
  });
});

const ThreeSceneElementSchema = z.object({
  id: z.string().min(1).max(80),
  type: z.literal('three_scene'),
  frame: FrameSchema,
  style: ElementStyleSchema.default({}),
  scene_type: z.enum(['orbital_system', 'layered_process']),
  title: z.string().max(200).default(''),
  alt_text: z.string().max(500).default(''),
  nodes: z.array(D3NodeSchema).min(2).max(8),
  colors: z.array(HexColorSchema).max(6).default([]),
});

export const DesignElementSchema = z.union([
  TextElementSchema,
  ShapeElementSchema,
  SvgAssetElementSchema,
  ImageElementSchema,
  TextureElementSchema,
  ChartElementSchema,
  D3VisualElementSchema,
  ThreeSceneElementSchema,
]);
export type DesignElement = z.infer<typeof DesignElementSchema>;

const DesignElementsSchema = z.array(DesignElementSchema).max(120);

export const SlideSpecSchema = z.object({
  slide_index: z.number().int().min(0),
  layout_type: SlideLayoutTypeSchema.default('freeform'),
  title: z.string().max(500).default(''),
  subtitle: z.string().optional().default(''),
  background_color: HexColorSchema.optional(),
  elements: DesignElementsSchema.optional(),
  structured_content: z.record(z.any()).default({}),
  speaker_notes: z.string().optional().default(''),
  asset_mappings: z.array(AssetMappingSchema).optional().default([]),
}).superRefine((slide, ctx) => {
  if (slide.layout_type === 'freeform' && (!slide.elements || slide.elements.length === 0)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['elements'], message: 'A freeform slide needs at least one design element.' });
  }
  if (slide.layout_type !== 'freeform' && !slide.title.trim() && !slide.elements?.length) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['title'], message: 'Legacy layout slides need a title.' });
  }
});

export type SlideSpec = z.infer<typeof SlideSpecSchema>;

export const RenderRequestSchema = z.object({
  job_id: SafeJobIdSchema,
  presentation_title: z.string().min(1).max(255),
  theme_config: ThemeConfigSchema.default({}),
  slides: z.array(SlideSpecSchema).min(1, 'At least 1 slide is required'),
});

export type RenderRequest = z.infer<typeof RenderRequestSchema>;

export interface ArtifactMeta {
  storage_key: string;
  size_bytes: number;
  sha256: string;
}

export interface ThumbnailArtifactMeta extends ArtifactMeta {
  slide_index: number;
}

export interface RenderResultResponse {
  job_id: string;
  status: 'completed' | 'failed';
  artifacts: {
    pptx: ArtifactMeta;
    pdf?: ArtifactMeta;
    thumbnails: ThumbnailArtifactMeta[];
  };
  validation: {
    pptx_non_empty: boolean;
    pptx_zip_valid: boolean;
    pdf_generated: boolean;
    thumbnails_generated: boolean;
    warnings: string[];
  };
}
