import cors from '@fastify/cors';
import Fastify, { FastifyInstance } from 'fastify';
import { timingSafeEqual } from 'node:crypto';
import { healthRoutes } from './routes/health.js';
import { n8nCallbackRoutes } from './routes/internal/n8n.js';
import { processorCallbackRoutes } from './routes/internal/processor.js';
import { presentationRoutes } from './routes/presentations.js';
import { jobsRoutes } from './routes/jobs.js';
import { downloadRoutes } from './routes/api/download.js';
import { consoleRoutes } from './routes/console.js';
import { mediaRoutes } from './routes/media.js';
import { internalMediaRoutes } from './routes/internal/media.js';
import { internalDesignRoutes } from './routes/internal/design.js';
import { studioRoutes } from './routes/studio.js';

function tokenMatches(value: unknown, expected: string): boolean {
  const actual = Buffer.from(typeof value === 'string' ? value : '');
  const target = Buffer.from(expected);
  return actual.length === target.length && timingSafeEqual(actual, target);
}

export function buildServer(): FastifyInstance {
  const server = Fastify({
    bodyLimit: 12 * 1024 * 1024,
    logger: {
      level: process.env.LOG_LEVEL || (process.env.NODE_ENV === 'production' ? 'info' : 'debug'),
    },
    requestIdHeader: 'x-request-id',
  });

  server.addContentTypeParser('application/octet-stream', { parseAs: 'buffer' }, (_request, payload, done) => {
    done(null, payload);
  });

  const allowedOrigins = (process.env.CORS_ORIGINS || 'http://localhost:5173,http://127.0.0.1:5173')
    .split(',').map((origin) => origin.trim()).filter(Boolean);
  server.register(cors, {
    origin: allowedOrigins,
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Authorization', 'Content-Type', 'X-Internal-Token', 'X-Request-Id'],
  });

  server.addHook('preHandler', async (request, reply) => {
    const route = request.routeOptions.url || request.url.split('?')[0];
    if (route === '/health') return;
    if (route.startsWith('/internal/')) {
      const expected = process.env.INTERNAL_API_TOKEN;
      if (!expected && process.env.NODE_ENV === 'production') {
        return reply.code(503).send({ error: 'API_NOT_CONFIGURED', message: 'Internal token is not configured.' });
      }
      if (expected && !tokenMatches(request.headers['x-internal-token'], expected)) {
        return reply.code(401).send({ error: 'Unauthorized' });
      }
      return;
    }
    const expected = process.env.OUTDECK_API_TOKEN;
    if (!expected && process.env.NODE_ENV === 'production') {
      return reply.code(503).send({ error: 'API_NOT_CONFIGURED', message: 'API token is not configured.' });
    }
    if (expected && !tokenMatches(request.headers.authorization?.replace(/^Bearer /i, ''), expected)) {
      return reply.code(401).send({ error: 'Unauthorized' });
    }
  });

  // Health checks
  server.register(healthRoutes);

  // Core API routes
  server.register(presentationRoutes);

  // Jobs routes
  server.register(jobsRoutes);
  server.register(downloadRoutes);
  server.register(consoleRoutes, { prefix: '/api/v1' });
  server.register(studioRoutes, { prefix: '/api/v1' });
  server.register(mediaRoutes, { prefix: '/api/v1' });

  // Also support /api/v1/ prefix alias
  server.register(presentationRoutes, { prefix: '/api/v1' });
  server.register(jobsRoutes, { prefix: '/api/v1' });

  // Internal Webhook / Callback routes
  server.register(n8nCallbackRoutes);
  server.register(processorCallbackRoutes);
  server.register(internalMediaRoutes);
  server.register(internalDesignRoutes);

  // Global error handler
  server.setErrorHandler((error, request, reply) => {
    request.log.error(error);
    const err = error as any;
    const statusCode = err.statusCode || 500;
    return reply.status(statusCode).send({
      error: err.name || 'InternalServerError',
      message: err.message || 'An unexpected error occurred',
      statusCode,
    });
  });

  return server;
}
