import cors from '@fastify/cors';
import Fastify, { FastifyInstance } from 'fastify';
import { authConfigured, authenticate, authRoutes, tokenMatches } from './auth.js';
import { authorizeMutation } from './authorization.js';
import { registerExportWorker } from './services/export-queue.js';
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
import { designRoutes } from './routes/designs.js';
import { designAgentRoutes } from './routes/design-agent.js';
import {designLibraryRoutes} from './routes/design-library.js';
import { designExportRoutes } from './routes/design-exports.js';
import { referenceRoutes } from './routes/references.js';
import { documentRoutes } from './routes/documents.js';

// Without explicit configuration the API refuses requests; ALLOW_INSECURE_DEV=1 opens it for local development only.
const insecureDev = process.env.ALLOW_INSECURE_DEV === '1' && process.env.NODE_ENV !== 'production';

export function buildServer(): FastifyInstance {
  const server = Fastify({
    bodyLimit: 12 * 1024 * 1024,
    logger: {
      level: process.env.LOG_LEVEL || (process.env.NODE_ENV === 'production' ? 'info' : 'debug'),
    },
    requestIdHeader: 'x-request-id',
    // nginx (loopback) and Docker bridges are the only hops in front of the API.
    trustProxy: ['127.0.0.1', '::1', '172.16.0.0/12'],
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
    exposedHeaders: ['Content-Disposition', 'X-Outdeck-Export-Receipt', 'X-Outdeck-Source-Version'],
  });

  server.addHook('preHandler', async (request, reply) => {
    const route = request.routeOptions.url || request.url.split('?')[0];
    if (route === '/health') return;
    if (route.startsWith('/internal/')) {
      const expected = process.env.INTERNAL_API_TOKEN;
      if (!expected) {
        if (insecureDev) return;
        return reply.code(503).send({ error: 'API_NOT_CONFIGURED', message: 'Internal token is not configured.' });
      }
      if (!tokenMatches(request.headers['x-internal-token'], expected)) {
        return reply.code(401).send({ error: 'Unauthorized' });
      }
      return;
    }
    if (!authConfigured()) {
      if (insecureDev) return;
      return reply.code(503).send({ error: 'API_NOT_CONFIGURED', message: 'Authentication is not configured.' });
    }
    try {
      const principal = await authenticate(request);
      if (!principal) return reply.code(401).send({ error: 'Unauthorized', message: 'Sua sessão expirou ou seu acesso não está ativo.' });
      request.principal = principal;
      if (!(await authorizeMutation(request))) return reply.code(403).send({ error: 'FORBIDDEN', message: 'Somente o responsável pelo projeto ou um administrador pode fazer esta alteração.' });
    } catch (err) {
      request.log.error({ err }, 'Authentication provider failed');
      return reply.code(503).send({ error: 'AUTH_UNAVAILABLE', message: 'Não foi possível validar seu acesso agora. Tente novamente em instantes.' });
    }
  });

  // Health checks
  server.register(healthRoutes);

  // Core API routes
  server.register(presentationRoutes);

  // Jobs routes
  server.register(jobsRoutes);
  server.register(downloadRoutes);
  server.register(authRoutes, { prefix: '/api/v1' });
  server.register(consoleRoutes, { prefix: '/api/v1' });
  server.register(studioRoutes, { prefix: '/api/v1' });
  server.register(mediaRoutes, { prefix: '/api/v1' });
  server.register(documentRoutes, { prefix: '/api/v1' });
  server.register(designRoutes, { prefix: '/api/v1' });
  server.register(designAgentRoutes, { prefix: '/api/v1' });
  server.register(designLibraryRoutes,{prefix:'/api/v1'});
  server.register(designExportRoutes, { prefix: '/api/v1' });
  server.register(referenceRoutes, { prefix: '/api/v1' });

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
    // Client errors keep their message; server errors never expose internals.
    return reply.status(statusCode).send({
      error: statusCode < 500 ? err.name || 'BadRequest' : 'InternalServerError',
      message: statusCode < 500 ? err.message : 'Ocorreu um erro inesperado.',
      requestId: request.id,
      statusCode,
    });
  });

  registerExportWorker(server);
  return server;
}
