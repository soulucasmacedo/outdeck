"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.buildServer = buildServer;
const cors_1 = __importDefault(require("@fastify/cors"));
const fastify_1 = __importDefault(require("fastify"));
const crypto_1 = require("node:crypto");
const health_js_1 = require("./routes/health.js");
const n8n_js_1 = require("./routes/internal/n8n.js");
const processor_js_1 = require("./routes/internal/processor.js");
const presentations_js_1 = require("./routes/presentations.js");
const jobs_js_1 = require("./routes/jobs.js");
const download_js_1 = require("./routes/api/download.js");
const console_js_1 = require("./routes/console.js");
function buildServer() {
    const server = (0, fastify_1.default)({
        logger: {
            level: process.env.LOG_LEVEL || (process.env.NODE_ENV === 'production' ? 'info' : 'debug'),
        },
        requestIdHeader: 'x-request-id',
    });
    // Browser origins are explicit in production; local Vite origins are the development default.
    const allowedOrigins = (process.env.CORS_ORIGINS || 'http://localhost:5173,http://127.0.0.1:5173')
        .split(',').map((value) => value.trim()).filter(Boolean);
    server.register(cors_1.default, {
        origin: allowedOrigins,
        methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
        allowedHeaders: ['Authorization', 'Content-Type', 'X-Internal-Token', 'X-Request-Id'],
    });
    server.addHook('preHandler', async (request, reply) => {
        const route = request.routeOptions?.url || request.url.split('?')[0];
        if (route === '/health' || route.startsWith('/internal/')) {
            const internalToken = process.env.INTERNAL_API_TOKEN;
            if (route.startsWith('/internal/') && internalToken) {
                const supplied = request.headers['x-internal-token'] ||
                    (request.headers.authorization?.startsWith('Bearer ') ? request.headers.authorization.slice(7) : '');
                const expectedBuffer = Buffer.from(internalToken);
                const suppliedBuffer = Buffer.from(typeof supplied === 'string' ? supplied : '');
                if (expectedBuffer.length !== suppliedBuffer.length || !crypto_1.timingSafeEqual(expectedBuffer, suppliedBuffer)) {
                    return reply.code(401).send({ error: 'Unauthorized', message: 'Invalid internal API token' });
                }
            }
            return;
        }
        const expected = process.env.OUTDECK_API_TOKEN;
        if (!expected) {
            if (process.env.NODE_ENV === 'production') {
                return reply.code(503).send({ error: 'API_NOT_CONFIGURED', message: 'API access token has not been configured.' });
            }
            return;
        }
        const suppliedHeader = request.headers.authorization;
        const supplied = suppliedHeader?.startsWith('Bearer ') ? suppliedHeader.slice(7) : '';
        const expectedBuffer = Buffer.from(expected);
        const suppliedBuffer = Buffer.from(supplied);
        if (expectedBuffer.length !== suppliedBuffer.length || !crypto_1.timingSafeEqual(expectedBuffer, suppliedBuffer)) {
            return reply.code(401).send({ error: 'Unauthorized', message: 'A valid OutDeck API token is required.' });
        }
    });
    // Health checks
    server.register(health_js_1.healthRoutes);
    // Core API routes
    server.register(presentations_js_1.presentationRoutes);
    // Jobs routes
    server.register(jobs_js_1.jobsRoutes);
    server.register(download_js_1.downloadRoutes);
    server.register(console_js_1.consoleRoutes, { prefix: '/api/v1' });
    // Also support /api/v1/ prefix alias
    server.register(presentations_js_1.presentationRoutes, { prefix: '/api/v1' });
    server.register(jobs_js_1.jobsRoutes, { prefix: '/api/v1' });
    // Internal Webhook / Callback routes
    server.register(n8n_js_1.n8nCallbackRoutes);
    server.register(processor_js_1.processorCallbackRoutes);
    // Global error handler
    server.setErrorHandler((error, request, reply) => {
        request.log.error(error);
        const err = error;
        const statusCode = err.statusCode || 500;
        return reply.status(statusCode).send({
            error: err.name || 'InternalServerError',
            message: err.message || 'An unexpected error occurred',
            statusCode,
        });
    });
    return server;
}
//# sourceMappingURL=server.js.map
