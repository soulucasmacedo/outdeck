"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.healthRoutes = void 0;
const index_js_1 = require("../db/index.js");
const healthRoutes = async (fastify) => {
    fastify.get('/health', async (request, reply) => {
        const dbHealth = await (0, index_js_1.checkDbHealth)();
        const isDbOk = dbHealth.status === 'ok';
        const response = {
            status: isDbOk ? 'ok' : 'degraded',
            uptime_seconds: Math.floor(process.uptime()),
            timestamp: new Date().toISOString(),
            db: isDbOk ? 'ok' : 'error',
            ...(dbHealth.error ? { db_error: dbHealth.error } : {}),
        };
        const statusCode = isDbOk ? 200 : 503;
        return reply.status(statusCode).send(response);
    });
};
exports.healthRoutes = healthRoutes;
//# sourceMappingURL=health.js.map