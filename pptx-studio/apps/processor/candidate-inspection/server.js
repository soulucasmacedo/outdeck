"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.startServer = startServer;
const express_1 = __importDefault(require("express"));
const cors_1 = __importDefault(require("cors"));
const dotenv_1 = __importDefault(require("dotenv"));
const health_1 = require("./routes/health");
const render_1 = require("./routes/render");
dotenv_1.default.config();
const app = (0, express_1.default)();
const PORT = parseInt(process.env.PORT || '5000', 10);
const INTERNAL_API_TOKEN = process.env.INTERNAL_API_TOKEN || process.env.PROCESSOR_INTERNAL_API_TOKEN;
// Middlewares
app.use((0, cors_1.default)());
app.use(express_1.default.json({ limit: '15mb' }));
app.use(express_1.default.urlencoded({ extended: true, limit: '15mb' }));
// Request Logging
app.use((req, _res, next) => {
    const start = Date.now();
    const method = req.method;
    const path = req.path;
    _res.on('finish', () => {
        const duration = Date.now() - start;
        console.log(`[HTTP] ${method} ${path} ${_res.statusCode} - ${duration}ms`);
    });
    next();
});
// Health check routes (public to Docker internal network)
app.use('/', health_1.healthRouter);
// Authentication Guard for rendering API (if token configured)
if (INTERNAL_API_TOKEN) {
    app.use('/api', (req, res, next) => {
        const authHeader = req.headers['authorization'];
        const tokenHeader = req.headers['x-internal-token'];
        const bearerToken = authHeader?.startsWith('Bearer ') ? authHeader.substring(7) : null;
        const providedToken = bearerToken || tokenHeader;
        if (!providedToken || providedToken !== INTERNAL_API_TOKEN) {
            return res.status(401).json({
                error: {
                    code: 'UNAUTHORIZED',
                    message: 'Invalid or missing internal service token',
                },
            });
        }
        next();
    });
}
// API Routes
app.use('/api/v1', render_1.renderRouter);
// Global 404 Handler
app.use((_req, res) => {
    res.status(404).json({
        error: {
            code: 'NOT_FOUND',
            message: 'Endpoint does not exist on pptx-processor',
        },
    });
});
// Start Server only if executed directly
function startServer(port = PORT) {
    return app.listen(port, '0.0.0.0', () => {
        console.log(`=======================================================`);
        console.log(`  PPTX Studio - Processor Microservice`);
        console.log(`  Running on: http://0.0.0.0:${port}`);
        console.log(`  Data Root:  ${process.env.DATA_ROOT || './data'}`);
        console.log(`=======================================================`);
    });
}
if (require.main === module) {
    const server = startServer(PORT);
    // Graceful Shutdown
    const handleShutdown = (signal) => {
        console.log(`[Processor] Received ${signal}. Shutting down gracefully...`);
        server.close(() => {
            console.log('[Processor] HTTP server closed.');
            process.exit(0);
        });
        setTimeout(() => {
            console.error('[Processor] Forceful shutdown after timeout.');
            process.exit(1);
        }, 10000);
    };
    process.on('SIGTERM', () => handleShutdown('SIGTERM'));
    process.on('SIGINT', () => handleShutdown('SIGINT'));
}
exports.default = app;
