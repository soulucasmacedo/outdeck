import { FastifyInstance, FastifyPluginAsync } from 'fastify';
import { z } from 'zod/v3';

const ImportBatchBodySchema = z.object({
  photoIds: z.array(z.number().int().positive()).max(6).default([]),
  cloudinaryAssetIds: z.array(z.string().min(16).max(80).regex(/^[a-zA-Z0-9_-]+$/)).max(8).default([]),
});

export const internalMediaRoutes: FastifyPluginAsync = async (fastify: FastifyInstance) => {
  fastify.get('/internal/media/pexels/search', async (request, reply) => {
    const apiToken = process.env.OUTDECK_API_TOKEN?.trim();
    if (!apiToken) {
      return reply.code(503).send({ error: 'API_NOT_CONFIGURED', message: 'API token is not configured.' });
    }

    try {
      const incoming = new URL(request.url, 'http://outdeck.internal');
      const upstream = await fastify.inject({
        method: 'GET',
        url: `/api/v1/media/pexels/search${incoming.search}`,
        headers: {
          authorization: `Bearer ${apiToken}`,
          accept: 'application/json',
        },
      });
      const contentType = upstream.headers['content-type'];
      if (contentType) reply.header('content-type', contentType);
      return reply.code(upstream.statusCode).send(upstream.payload);
    } catch (error) {
      request.log.warn({ err: error }, 'Internal Pexels search proxy failed');
      return reply.code(502).send({ error: 'PEXELS_SEARCH_FAILED', message: 'A busca Pexels falhou.' });
    }
  });

  fastify.get('/internal/media/cloudinary/textures', async (request, reply) => {
    const apiToken = process.env.OUTDECK_API_TOKEN?.trim();
    if (!apiToken) return reply.code(503).send({ error: 'API_NOT_CONFIGURED', message: 'API token is not configured.' });

    try {
      const upstream = await fastify.inject({
        method: 'GET',
        url: '/api/v1/media/cloudinary/textures',
        headers: { authorization: `Bearer ${apiToken}`, accept: 'application/json' },
      });
      const contentType = upstream.headers['content-type'];
      if (contentType) reply.header('content-type', contentType);
      return reply.code(upstream.statusCode).send(upstream.payload);
    } catch (error) {
      request.log.warn({ err: error }, 'Internal Cloudinary texture catalog proxy failed');
      return reply.code(502).send({ error: 'CLOUDINARY_SEARCH_FAILED', message: 'A busca de patterns do Cloudinary falhou.' });
    }
  });

  fastify.post('/internal/media/pexels/import-batch', async (request, reply) => {
    const parsed = ImportBatchBodySchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: 'INVALID_PHOTO_IDS',
        message: 'photoIds deve conter até seis IDs Pexels válidos.',
      });
    }

    const apiToken = process.env.OUTDECK_API_TOKEN?.trim();
    if (!apiToken) {
      return reply.code(503).send({ error: 'API_NOT_CONFIGURED', message: 'API token is not configured.' });
    }

    const assets: Array<Record<string, unknown>> = [];
    const errors: Array<{ photo_id: number; error: string; message: string }> = [];

    for (const photoId of [...new Set(parsed.data.photoIds)]) {
      try {
        const upstream = await fastify.inject({
          method: 'POST',
          url: '/api/v1/media/pexels/import',
          headers: {
            authorization: `Bearer ${apiToken}`,
            accept: 'application/json',
            'content-type': 'application/json',
          },
          payload: { photoId },
        });

        const body = upstream.json<Record<string, unknown>>();
        if (upstream.statusCode === 201) {
          assets.push({ photo_id: photoId, ...body });
        } else {
          errors.push({
            photo_id: photoId,
            error: String(body.error || 'PEXELS_IMPORT_FAILED'),
            message: String(body.message || 'A imagem não pôde ser importada.'),
          });
        }
      } catch (error) {
        request.log.warn({ err: error, photoId }, 'Internal Pexels import failed');
        errors.push({
          photo_id: photoId,
          error: 'PEXELS_IMPORT_FAILED',
          message: 'A imagem não pôde ser importada.',
        });
      }
    }

    const textures: Array<Record<string, unknown>> = [];
    const textureErrors: Array<{ cloudinary_asset_id: string; error: string; message: string }> = [];
    if (parsed.data.cloudinaryAssetIds.length) {
      try {
        const upstream = await fastify.inject({
          method: 'POST',
          url: '/api/v1/media/cloudinary/import-batch',
          headers: {
            authorization: `Bearer ${apiToken}`,
            accept: 'application/json',
            'content-type': 'application/json',
          },
          payload: { assetIds: [...new Set(parsed.data.cloudinaryAssetIds)] },
        });
        const body = upstream.json<{ assets?: Array<Record<string, unknown>>; errors?: Array<{ cloudinary_asset_id: string; error: string; message: string }> }>();
        if (upstream.statusCode < 300) {
          textures.push(...(body.assets || []));
          textureErrors.push(...(body.errors || []));
        } else {
          for (const cloudinaryAssetId of parsed.data.cloudinaryAssetIds) {
            textureErrors.push({
              cloudinary_asset_id: cloudinaryAssetId,
              error: String((body as Record<string, unknown>).error || 'CLOUDINARY_IMPORT_FAILED'),
              message: String((body as Record<string, unknown>).message || 'O pattern não pôde ser importado.'),
            });
          }
        }
      } catch (error) {
        request.log.warn({ err: error }, 'Internal Cloudinary texture import failed');
        for (const cloudinaryAssetId of parsed.data.cloudinaryAssetIds) {
          textureErrors.push({ cloudinary_asset_id: cloudinaryAssetId, error: 'CLOUDINARY_IMPORT_FAILED', message: 'O pattern não pôde ser importado.' });
        }
      }
    }

    return reply.send({ assets, errors, textures, texture_errors: textureErrors });
  });
};
