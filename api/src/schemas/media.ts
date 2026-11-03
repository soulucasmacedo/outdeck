import { z } from 'zod/v3';

const PexelsPageUrlSchema = z.string().url().refine((value) => {
  try { return new URL(value).origin === 'https://www.pexels.com'; } catch { return false; }
}, 'URL deve apontar para pexels.com');

export const AssetReferenceSchema = z.object({
  asset_id: z.string().uuid(),
  storage_key: z.string().regex(/^assets\/[0-9a-f-]{36}\.(png|jpe?g|webp)$/i),
  source: z.enum(['upload', 'pexels', 'cloudinary']),
  label: z.string().max(200).optional(),
  alt_text: z.string().max(500).default(''),
  photographer: z.string().max(200).optional(),
  photographer_url: PexelsPageUrlSchema.optional(),
  source_url: PexelsPageUrlSchema.optional(),
  cloudinary_asset_id: z.string().min(16).max(80).optional(),
  cloudinary_public_id: z.string().min(1).max(255).optional(),
}).superRefine((asset, ctx) => {
  if (asset.source === 'pexels') {
    if (!asset.photographer) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['photographer'], message: 'Pexels assets require photographer credit.' });
    if (!asset.photographer_url) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['photographer_url'], message: 'Pexels assets require the photographer profile link.' });
    if (!asset.source_url) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['source_url'], message: 'Pexels assets require the photo page link.' });
  }
  if (asset.source === 'cloudinary') {
    if (!asset.cloudinary_asset_id) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['cloudinary_asset_id'], message: 'Cloudinary assets require their immutable asset ID.' });
    if (!asset.cloudinary_public_id) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['cloudinary_public_id'], message: 'Cloudinary assets require their public ID.' });
  }
});

export const PexelsSearchQuerySchema = z.object({
  q: z.string().trim().min(2).max(120),
  orientation: z.enum(['landscape', 'portrait', 'square']).default('landscape'),
  color: z.enum(['red', 'orange', 'yellow', 'green', 'turquoise', 'blue', 'violet', 'pink', 'brown', 'black', 'white', 'gray']).optional(),
  per_page: z.coerce.number().int().min(1).max(24).default(12),
});

export const PexelsImportBodySchema = z.object({
  photoId: z.number().int().positive(),
});

export const CloudinaryTextureImportBodySchema = z.object({
  assetIds: z.array(z.string().min(16).max(80).regex(/^[a-zA-Z0-9_-]+$/)).max(8).default([]),
});
