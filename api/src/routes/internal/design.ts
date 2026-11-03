import { FastifyInstance, FastifyPluginAsync } from 'fastify';
import { z } from 'zod/v3';
import { searchSvgCatalog, SVG_VARIANTS } from '../../services/svg-catalog.js';

const SvgSearchQuerySchema = z.object({
  q: z.string().trim().min(2).max(160),
  limit: z.coerce.number().int().min(1).max(20).optional().default(8),
  variant: z.enum(SVG_VARIANTS).optional().default('duotone'),
});

export const internalDesignRoutes: FastifyPluginAsync = async (fastify: FastifyInstance) => {
  fastify.get('/internal/design/svg/search', async (request, reply) => {
    const parsed = SvgSearchQuerySchema.safeParse(request.query);
    if (!parsed.success) {
      return reply.code(400).send({
        error: 'INVALID_SVG_SEARCH',
        message: 'Informe uma consulta de SVG válida, limite de 1 a 20 e uma variante Phosphor reconhecida.',
      });
    }

    return reply.send(searchSvgCatalog({
      query: parsed.data.q,
      limit: parsed.data.limit,
      variant: parsed.data.variant,
    }));
  });
};
