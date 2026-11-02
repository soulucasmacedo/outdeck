import { randomUUID } from 'node:crypto';
import * as fsSync from 'node:fs';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { FastifyInstance, FastifyPluginAsync, FastifyRequest } from 'fastify';
import { AssetReferenceSchema, CloudinaryTextureImportBodySchema, PexelsImportBodySchema, PexelsSearchQuerySchema } from '../schemas/media.js';

const MAX_IMAGE_BYTES = 12 * 1024 * 1024;
const SEARCH_CACHE_MS = 5 * 60 * 1000;
const SEARCH_LIMIT = 50;
const SEARCH_WINDOW_MS = 60 * 60 * 1000;
const MAX_TEXTURE_RESULTS = 80;
const searchCache = new Map<string, { expiresAt: number; value: unknown }>();
const searchWindows = new Map<string, { startedAt: number; count: number }>();

type PexelsPhoto = {
  id: number;
  width: number;
  height: number;
  alt?: string;
  photographer: string;
  photographer_url: string;
  url: string;
  src: Record<string, string>;
};

type CloudinaryResource = {
  asset_id?: string;
  asset_folder?: string;
  public_id?: string;
  display_name?: string;
  resource_type?: string;
  format?: string;
  width?: number;
  height?: number;
  bytes?: number;
  secure_url?: string;
  tags?: string[];
  context?: { custom?: Record<string, unknown>; [key: string]: unknown };
};

function cloudinaryConfig() {
  return {
    cloudName: process.env.CLOUDINARY_CLOUD_NAME?.trim(),
    apiKey: process.env.CLOUDINARY_API_KEY?.trim(),
    apiSecret: process.env.CLOUDINARY_API_SECRET?.trim(),
    textureFolder: process.env.CLOUDINARY_TEXTURE_FOLDER?.trim(),
  };
}

function cloudinaryConfigured(config = cloudinaryConfig()): boolean {
  return Boolean(config.cloudName && config.apiKey && config.apiSecret && config.textureFolder);
}

async function cloudinaryAdminRequest(url: URL, apiKey: string, apiSecret: string, init?: RequestInit) {
  const authorization = Buffer.from(`${apiKey}:${apiSecret}`).toString('base64');
  return fetch(url, {
    ...init,
    headers: {
      Authorization: `Basic ${authorization}`,
      Accept: 'application/json',
      ...(init?.headers || {}),
    },
    signal: AbortSignal.timeout(10000),
  });
}

function cloudinaryDescription(resource: CloudinaryResource): string {
  const custom = resource.context?.custom || {};
  const description = custom.outdeck_description ?? custom.description ?? custom.alt ?? resource.context?.alt ?? resource.context?.caption;
  return typeof description === 'string' ? description.slice(0, 500) : '';
}

function isCloudinaryDeliveryUrl(value: unknown, cloudName: string): value is string {
  try {
    const url = new URL(String(value || ''));
    return url.protocol === 'https:' && url.hostname === 'res.cloudinary.com'
      && url.pathname.startsWith(`/${cloudName}/image/upload/`);
  } catch {
    return false;
  }
}

async function fetchCloudinaryImage(url: URL): Promise<Buffer | null> {
  const response = await fetch(url, {
    headers: { Accept: 'image/jpeg,image/png,image/webp' },
    signal: AbortSignal.timeout(12000),
    redirect: 'manual',
  });
  if (!response.ok) return null;
  const contentType = (response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(contentType)) return null;
  const contentLength = Number(response.headers.get('content-length') || 0);
  if (contentLength > MAX_IMAGE_BYTES) throw new Error('Cloudinary texture exceeds size limit.');
  const reader = response.body?.getReader();
  if (!reader) return null;
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    totalBytes += value.byteLength;
    if (totalBytes > MAX_IMAGE_BYTES) {
      await reader.cancel();
      throw new Error('Cloudinary texture exceeds size limit.');
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks.map((chunk) => Buffer.from(chunk)), totalBytes);
}

function storageRoot() {
  return path.resolve(process.env.OUTDECK_STORAGE_ROOT || '/app/storage');
}

function identifyImage(data: Buffer): { extension: string; mime: string } | null {
  if (data.length >= 8 && data.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) {
    return { extension: 'png', mime: 'image/png' };
  }
  if (data.length >= 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) {
    return { extension: 'jpg', mime: 'image/jpeg' };
  }
  if (data.length >= 12 && data.toString('ascii', 0, 4) === 'RIFF' && data.toString('ascii', 8, 12) === 'WEBP') {
    return { extension: 'webp', mime: 'image/webp' };
  }
  return null;
}

async function storeAsset(data: Buffer, assetId: string) {
  if (data.length === 0 || data.length > MAX_IMAGE_BYTES) throw new Error('A imagem deve ter até 12 MB.');
  const format = identifyImage(data);
  if (!format) throw new Error('Envie uma imagem PNG, JPG ou WebP válida.');
  const key = `assets/${assetId}.${format.extension}`;
  const absolutePath = path.join(storageRoot(), key);
  await fs.mkdir(path.dirname(absolutePath), { recursive: true });
  await fs.writeFile(absolutePath, data, { flag: 'wx' });
  return { storage_key: key, mime_type: format.mime };
}

function pexelsApiKey() {
  return process.env.PEXELS_API_KEY?.trim();
}

function pexelsPageUrl(value: string, expectedPrefix?: string): string | undefined {
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.hostname !== 'www.pexels.com') return undefined;
    if (expectedPrefix && !url.pathname.startsWith(expectedPrefix)) return undefined;
    return url.toString();
  } catch {
    return undefined;
  }
}

function pexelsImageUrl(value?: string): string | undefined {
  try {
    const url = new URL(value || '');
    return url.protocol === 'https:' && url.hostname === 'images.pexels.com' ? url.toString() : undefined;
  } catch {
    return undefined;
  }
}

async function requestPexels(url: URL, apiKey: string) {
  return fetch(url, {
    headers: { Authorization: apiKey, Accept: 'application/json' },
    signal: AbortSignal.timeout(9000),
  });
}

async function fetchPexelsImage(startUrl: URL): Promise<Buffer | null> {
  let current = startUrl;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    if (current.protocol !== 'https:' || current.hostname !== 'images.pexels.com') return null;
    const response = await fetch(current, {
      headers: { Accept: 'image/jpeg,image/png,image/webp' },
      signal: AbortSignal.timeout(12000),
      redirect: 'manual',
    });
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      if (!location) return null;
      current = new URL(location, current);
      continue;
    }
    if (!response.ok) return null;
    const contentLength = Number(response.headers.get('content-length') || 0);
    if (contentLength > MAX_IMAGE_BYTES) throw new Error('Pexels image exceeds size limit.');
    const reader = response.body?.getReader();
    if (!reader) return null;
    const chunks: Uint8Array[] = [];
    let totalBytes = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > MAX_IMAGE_BYTES) {
        await reader.cancel();
        throw new Error('Pexels image exceeds size limit.');
      }
      chunks.push(value);
    }
    return Buffer.concat(chunks.map((chunk) => Buffer.from(chunk)), totalBytes);
  }
  return null;
}

function allowSearch(request: FastifyRequest): boolean {
  // Internal service calls (n8n via fastify.inject) are already bounded by the generation pipeline.
  if (request.principal?.kind === 'service') return true;
  const ip = request.principal?.id || request.ip;
  const now = Date.now();
  let bucket = searchWindows.get(ip);
  if (!bucket || now - bucket.startedAt > SEARCH_WINDOW_MS) {
    bucket = { startedAt: now, count: 0 };
    searchWindows.set(ip, bucket);
  }
  bucket.count += 1;
  if (searchWindows.size > 5000) {
    for (const [key, value] of searchWindows) {
      if (now - value.startedAt > SEARCH_WINDOW_MS) searchWindows.delete(key);
    }
  }
  return bucket.count <= SEARCH_LIMIT;
}

export const mediaRoutes: FastifyPluginAsync = async (fastify: FastifyInstance) => {
  fastify.get('/media/pexels/search', async (request, reply) => {
    const parsed = PexelsSearchQuerySchema.safeParse(request.query);
    if (!parsed.success) return reply.code(400).send({ error: 'INVALID_SEARCH', message: parsed.error.issues[0]?.message });
    const apiKey = pexelsApiKey();
    if (!apiKey) return reply.code(503).send({ error: 'PEXELS_NOT_CONFIGURED', message: 'Configure PEXELS_API_KEY no ambiente da API para habilitar a busca de imagens.' });
    if (!allowSearch(request)) return reply.code(429).send({ error: 'SEARCH_RATE_LIMIT', message: 'Muitas buscas em sequência. Aguarde um pouco e tente novamente.' });

    const { q, orientation, color, per_page } = parsed.data;
    const cacheKey = JSON.stringify([q.toLowerCase(), orientation, color || '', per_page]);
    const cached = searchCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) return reply.header('Cache-Control', 'private, max-age=300').send(cached.value);

    const url = new URL('https://api.pexels.com/v1/search');
    url.searchParams.set('query', q);
    url.searchParams.set('orientation', orientation);
    url.searchParams.set('locale', 'pt-BR');
    url.searchParams.set('per_page', String(per_page));
    if (color) url.searchParams.set('color', color);

    try {
      const response = await requestPexels(url, apiKey);
      if (!response.ok) {
        request.log.warn({ status: response.status }, 'Pexels search request failed');
        return reply.code(response.status === 429 ? 429 : 502).send({ error: 'PEXELS_SEARCH_FAILED', message: 'A busca de imagens está temporariamente indisponível.' });
      }
      const payload = await response.json() as { photos?: PexelsPhoto[]; total_results?: number; next_page?: string };
      const value = {
        total_results: payload.total_results || 0,
        photos: (payload.photos || []).map((photo) => ({
          id: photo.id,
          width: photo.width,
          height: photo.height,
          alt: photo.alt || '',
          photographer: photo.photographer,
          photographer_url: pexelsPageUrl(photo.photographer_url, '/@') || pexelsPageUrl(photo.photographer_url),
          pexels_url: pexelsPageUrl(photo.url),
          preview_url: pexelsImageUrl(photo.src?.medium),
          image_url: pexelsImageUrl(photo.src?.large2x || photo.src?.large || photo.src?.original),
        })).filter((photo) => photo.preview_url && photo.image_url && photo.pexels_url),
          attribution: { label: 'Fotos fornecidas por Pexels', url: 'https://www.pexels.com' },
      };
      searchCache.set(cacheKey, { expiresAt: Date.now() + SEARCH_CACHE_MS, value });
      return reply.header('Cache-Control', 'private, max-age=300').send(value);
    } catch (error) {
      request.log.warn({ err: error }, 'Pexels is unavailable');
      return reply.code(502).send({ error: 'PEXELS_UNAVAILABLE', message: 'Não foi possível consultar o Pexels agora.' });
    }
  });

  fastify.post('/media/pexels/import', async (request, reply) => {
    const parsed = PexelsImportBodySchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: 'INVALID_PHOTO', message: 'Informe um ID de foto válido do Pexels.' });
    const apiKey = pexelsApiKey();
    if (!apiKey) return reply.code(503).send({ error: 'PEXELS_NOT_CONFIGURED', message: 'Configure PEXELS_API_KEY no ambiente da API.' });
    if (!allowSearch(request)) return reply.code(429).send({ error: 'MEDIA_RATE_LIMIT', message: 'Muitas requisições de mídia. Aguarde um pouco e tente novamente.' });

    try {
      const detailsUrl = new URL(`https://api.pexels.com/v1/photos/${parsed.data.photoId}`);
      const details = await requestPexels(detailsUrl, apiKey);
      if (!details.ok) return reply.code(details.status === 404 ? 404 : 502).send({ error: 'PEXELS_PHOTO_UNAVAILABLE', message: 'Essa foto não está mais disponível no Pexels.' });
      const photo = await details.json() as PexelsPhoto;
      const imageUrl = photo.src?.large2x || photo.src?.large || photo.src?.original;
      if (!imageUrl) return reply.code(502).send({ error: 'PEXELS_IMAGE_MISSING', message: 'O Pexels não retornou uma imagem para esta foto.' });
      const image = new URL(imageUrl);
      if (image.protocol !== 'https:' || image.hostname !== 'images.pexels.com') {
        return reply.code(502).send({ error: 'PEXELS_IMAGE_HOST_INVALID', message: 'O endereço de imagem retornado pelo Pexels é inválido.' });
      }
      const bytes = await fetchPexelsImage(image);
      if (!bytes) {
        return reply.code(502).send({ error: 'PEXELS_DOWNLOAD_FAILED', message: 'Não foi possível baixar essa imagem do Pexels.' });
      }
      const assetId = randomUUID();
      const stored = await storeAsset(bytes, assetId);
      const asset = AssetReferenceSchema.parse({
        asset_id: assetId,
        ...stored,
        source: 'pexels',
        alt_text: photo.alt || '',
        photographer: photo.photographer,
        photographer_url: pexelsPageUrl(photo.photographer_url, '/@') || pexelsPageUrl(photo.photographer_url),
        source_url: pexelsPageUrl(photo.url),
      });
      return reply.code(201).send(asset);
    } catch (error) {
      request.log.warn({ err: error, photoId: parsed.data.photoId }, 'Could not import Pexels image');
      return reply.code(502).send({ error: 'PEXELS_IMPORT_FAILED', message: 'Não foi possível importar essa imagem do Pexels.' });
    }
  });

  fastify.get('/media/cloudinary/textures', async (request, reply) => {
    const config = cloudinaryConfig();
    if (!cloudinaryConfigured(config)) {
      return reply.code(503).send({
        error: 'CLOUDINARY_NOT_CONFIGURED',
        message: 'Configure CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET e CLOUDINARY_TEXTURE_FOLDER no ambiente protegido da API.',
      });
    }
    if (!allowSearch(request)) return reply.code(429).send({ error: 'SEARCH_RATE_LIMIT', message: 'Muitas buscas em sequência. Aguarde um pouco e tente novamente.' });

    const cacheKey = `cloudinary:${config.cloudName}:${config.textureFolder}`;
    const cached = searchCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) return reply.header('Cache-Control', 'private, max-age=300').send(cached.value);

    const url = new URL(`https://api.cloudinary.com/v1_1/${encodeURIComponent(config.cloudName!)}/resources/by_asset_folder`);
    url.searchParams.set('asset_folder', config.textureFolder!);
    url.searchParams.set('max_results', String(MAX_TEXTURE_RESULTS));
    url.searchParams.set('direction', 'desc');
    url.searchParams.set('tags', 'true');
    url.searchParams.set('context', 'true');

    try {
      const response = await cloudinaryAdminRequest(url, config.apiKey!, config.apiSecret!);
      if (!response.ok) {
        request.log.warn({ status: response.status }, 'Cloudinary texture catalog request failed');
        return reply.code(response.status === 429 ? 429 : 502).send({ error: 'CLOUDINARY_SEARCH_FAILED', message: 'Não foi possível consultar a pasta de patterns do Cloudinary.' });
      }
      const payload = await response.json() as { resources?: CloudinaryResource[]; total_count?: number };
      const textures = (payload.resources || []).filter((asset) => {
        const format = String(asset.format || '').toLowerCase();
        return asset.resource_type === 'image'
          && /^[a-zA-Z0-9_-]{16,80}$/.test(String(asset.asset_id || ''))
          && ['png', 'jpg', 'jpeg', 'webp'].includes(format)
          && Number(asset.bytes || 0) <= MAX_IMAGE_BYTES
          && Number(asset.width || 0) > 0 && Number(asset.height || 0) > 0;
      }).map((asset) => ({
        asset_id: asset.asset_id,
        public_id: asset.public_id,
        name: String(asset.display_name || asset.public_id || 'Textura').slice(0, 200),
        description: cloudinaryDescription(asset),
        tags: Array.isArray(asset.tags) ? asset.tags.slice(0, 24).map((tag) => String(tag).slice(0, 80)) : [],
        width: asset.width,
        height: asset.height,
        aspect_ratio: Number((Number(asset.width) / Number(asset.height)).toFixed(3)),
        format: String(asset.format).toLowerCase(),
      }));
      const value = { folder: config.textureFolder, total_results: Number(payload.total_count || textures.length), textures };
      searchCache.set(cacheKey, { expiresAt: Date.now() + SEARCH_CACHE_MS, value });
      return reply.header('Cache-Control', 'private, max-age=300').send(value);
    } catch (error) {
      request.log.warn({ err: error }, 'Cloudinary texture catalog is unavailable');
      return reply.code(502).send({ error: 'CLOUDINARY_UNAVAILABLE', message: 'Não foi possível consultar o Cloudinary agora.' });
    }
  });

  fastify.post('/media/cloudinary/import-batch', async (request, reply) => {
    const parsed = CloudinaryTextureImportBodySchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: 'INVALID_CLOUDINARY_ASSETS', message: 'Informe até oito asset IDs válidos do catálogo de textures.' });
    const assetIds = [...new Set(parsed.data.assetIds)];
    if (!assetIds.length) return reply.send({ assets: [], errors: [] });
    if (!allowSearch(request)) return reply.code(429).send({ error: 'MEDIA_RATE_LIMIT', message: 'Muitas requisições de mídia. Aguarde um pouco e tente novamente.' });

    const config = cloudinaryConfig();
    if (!cloudinaryConfigured(config)) {
      return reply.code(503).send({ error: 'CLOUDINARY_NOT_CONFIGURED', message: 'Cloudinary não está configurado na API.' });
    }

    const assets: Array<Record<string, unknown>> = [];
    const errors: Array<{ cloudinary_asset_id: string; error: string; message: string }> = [];
    try {
      const url = new URL(`https://api.cloudinary.com/v1_1/${encodeURIComponent(config.cloudName!)}/resources/by_asset_ids`);
      for (const assetId of assetIds) url.searchParams.append('asset_ids[]', assetId);
      const response = await cloudinaryAdminRequest(url, config.apiKey!, config.apiSecret!);
      if (!response.ok) {
        request.log.warn({ status: response.status }, 'Cloudinary texture import lookup failed');
        return reply.code(response.status === 429 ? 429 : 502).send({ error: 'CLOUDINARY_LOOKUP_FAILED', message: 'Não foi possível carregar os patterns selecionados.' });
      }
      const payload = await response.json() as { resources?: CloudinaryResource[] };
      const resources = new Map((payload.resources || []).map((asset) => [String(asset.asset_id || ''), asset]));
      for (const requestedId of assetIds) {
        const resource = resources.get(requestedId);
        if (!resource || resource.resource_type !== 'image'
          || String(resource.asset_folder || '').toLocaleLowerCase() !== config.textureFolder!.toLocaleLowerCase()) {
          errors.push({ cloudinary_asset_id: requestedId, error: 'TEXTURE_NOT_IN_CATALOG', message: 'Esse asset não pertence à pasta de patterns configurada.' });
          continue;
        }
        if (!['png', 'jpg', 'jpeg', 'webp'].includes(String(resource.format || '').toLowerCase())
          || Number(resource.bytes || 0) > MAX_IMAGE_BYTES
          || !isCloudinaryDeliveryUrl(resource.secure_url, config.cloudName!)) {
          errors.push({ cloudinary_asset_id: requestedId, error: 'TEXTURE_UNSUPPORTED', message: 'O pattern não está em um formato de imagem compatível ou excede 12 MB.' });
          continue;
        }
        const bytes = await fetchCloudinaryImage(new URL(resource.secure_url!));
        if (!bytes) {
          errors.push({ cloudinary_asset_id: requestedId, error: 'TEXTURE_DOWNLOAD_FAILED', message: 'Não foi possível baixar esse pattern do Cloudinary.' });
          continue;
        }
        const assetId = randomUUID();
        const stored = await storeAsset(bytes, assetId);
        const asset = AssetReferenceSchema.parse({
          asset_id: assetId,
          ...stored,
          source: 'cloudinary',
          label: String(resource.display_name || resource.public_id || 'Texture OutDeck').slice(0, 200),
          alt_text: cloudinaryDescription(resource),
          cloudinary_asset_id: requestedId,
          cloudinary_public_id: resource.public_id,
        });
        assets.push({ ...asset, cloudinary_asset_id: requestedId });
      }
      return reply.send({ assets, errors });
    } catch (error) {
      request.log.warn({ err: error }, 'Cloudinary texture import failed');
      return reply.code(502).send({ error: 'CLOUDINARY_IMPORT_FAILED', message: 'Não foi possível importar os patterns selecionados.' });
    }
  });

  fastify.post('/media/uploads', async (request, reply) => {
    if (!Buffer.isBuffer(request.body)) return reply.code(415).send({ error: 'BINARY_IMAGE_REQUIRED', message: 'Envie a imagem como conteúdo binário.' });
    if (request.body.length > MAX_IMAGE_BYTES) return reply.code(413).send({ error: 'IMAGE_TOO_LARGE', message: 'Cada imagem pode ter até 12 MB.' });
    const assetId = randomUUID();
    try {
      const stored = await storeAsset(request.body, assetId);
      return reply.code(201).send(AssetReferenceSchema.parse({ asset_id: assetId, ...stored, source: 'upload', alt_text: '' }));
    } catch (error) {
      return reply.code(400).send({ error: 'INVALID_IMAGE', message: error instanceof Error ? error.message : 'Arquivo de imagem inválido.' });
    }
  });

  fastify.get<{ Params: { assetId: string } }>('/media/assets/:assetId', async (request, reply) => {
    const { assetId } = request.params;
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(assetId)) {
      return reply.code(400).send({ error: 'INVALID_ASSET_ID', message: 'ID de imagem inválido.' });
    }
    const directory = path.join(storageRoot(), 'assets');
    for (const [extension, mime] of [['png', 'image/png'], ['jpg', 'image/jpeg'], ['webp', 'image/webp'],['svg','image/svg+xml']] as const) {
      const absolutePath = path.join(directory, `${assetId}.${extension}`);
      try {
        const stats = await fs.stat(absolutePath);
        return reply.header('Content-Type', mime).header('X-Content-Type-Options','nosniff')
          .header('Content-Length', stats.size)
          .header('Cache-Control', 'private, no-store')
          .send(fsSync.createReadStream(absolutePath));
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      }
    }
    return reply.code(404).send({ error: 'ASSET_NOT_FOUND', message: 'Imagem não encontrada.' });
  });

  fastify.delete<{ Params: { assetId: string } }>('/media/assets/:assetId', async (request, reply) => {
    const { assetId } = request.params;
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(assetId)) {
      return reply.code(400).send({ error: 'INVALID_ASSET_ID', message: 'ID de imagem inválido.' });
    }
    const directory = path.join(storageRoot(), 'assets');
    const { query } = await import('../db/index.js');
    const linked = await query(`SELECT 1 FROM jobs WHERE input_payload @> $1::jsonb
      UNION ALL SELECT 1 FROM revisions WHERE snapshot_spec::text LIKE $2 LIMIT 1`,
      [JSON.stringify({assets:[{asset_id:assetId}]}),`%assets/${assetId}.%`]);
    if(linked.rowCount) return reply.code(409).send({error:'ASSET_IN_USE',message:'A imagem é usada por uma apresentação. Remova apenas a referência no briefing.'});
    const nativeTable = await query("SELECT to_regclass('public.design_documents') AS name");
    if (nativeTable.rows[0]?.name) {
      const native = await query("SELECT 1 FROM design_documents d, jsonb_each(d.document->'assets') a WHERE a.value->>'uri'=$1 OR a.value->>'uri' LIKE $2 LIMIT 1", [`/api/v1/media/assets/${assetId}`, `assets/${assetId}.%`]);
      if (native.rowCount) return reply.code(409).send({ error: 'ASSET_IN_USE', message: 'A imagem é usada por um projeto de design.' });
    }
    for (const extension of ['png', 'jpg', 'webp', 'svg']) {
      const key = `assets/${assetId}.${extension}`;
      const absolutePath = path.join(directory, `${assetId}.${extension}`);
      try {
        await fs.unlink(absolutePath);
        return reply.code(200).send({ asset_id: assetId, deleted: true, storage_key: key });
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
          request.log.error({ err: error, assetId }, 'Could not delete media asset');
          return reply.code(500).send({ error: 'ASSET_DELETE_FAILED', message: 'Não foi possível remover a imagem.' });
        }
      }
    }
    return reply.code(404).send({ error: 'ASSET_NOT_FOUND', message: 'Imagem não encontrada.' });
  });
};
