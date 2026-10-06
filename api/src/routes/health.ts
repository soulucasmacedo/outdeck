import { FastifyInstance, FastifyPluginAsync } from 'fastify';
import { checkDbHealth } from '../db/index.js';

export const healthRoutes: FastifyPluginAsync = async (fastify: FastifyInstance) => {
  fastify.get('/health', async (request, reply) => {
    const dbHealth = await checkDbHealth();
    const isDbOk = dbHealth.status === 'ok';

    const response = {
      status: isDbOk ? 'ok' : 'degraded',
      uptime_seconds: Math.floor(process.uptime()),
      timestamp: new Date().toISOString(),
      db: isDbOk ? ('ok' as const) : ('error' as const),
      ...(dbHealth.error ? { db_error: dbHealth.error } : {}),
    };

    const statusCode = isDbOk ? 200 : 503;
    return reply.status(statusCode).send(response);
  });
};
