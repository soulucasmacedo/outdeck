"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.downloadRoutes = void 0;
const path = __importStar(require("path"));
const fs = __importStar(require("fs"));
const downloadRoutes = async (fastify) => {
    // Rota para PPTX e PDF
    fastify.get('/api/v1/download/:jobId/:filename', async (request, reply) => {
        const { jobId, filename } = request.params;
        const logger = fastify.log;
        let baseName;
        if (filename === 'deck.pptx') {
            baseName = 'presentation.pptx';
        }
        else if (filename === 'deck.pdf') {
            baseName = 'presentation.pdf';
        }
        else {
            baseName = filename;
        }
        const storagePath = path.join('/app/storage/generated', jobId, baseName);
        logger.info(`Download requested: ${storagePath}`);
        if (!fs.existsSync(storagePath)) {
            logger.error(`File not found: ${storagePath}`);
            return reply.code(404).send({ error: 'Not Found', message: 'File not found' });
        }
        try {
            const stat = fs.statSync(storagePath);
            logger.info(`File size: ${stat.size} bytes`);
            const file = fs.createReadStream(storagePath);
            const contentType = filename.endsWith('.pptx') ? 'application/vnd.openxmlformats-officedocument.presentationml.presentation' :
                filename.endsWith('.pdf') ? 'application/pdf' :
                    filename.endsWith('.png') ? 'image/png' :
                        'application/octet-stream';
            reply
                .code(200)
                .header('Content-Type', contentType)
                .header('Content-Disposition', `inline; filename="${path.basename(filename)}"`)
                .header('Content-Length', stat.size);
            // Usa send sem await - o Fastify gerencia o stream
            return reply.send(file);
        }
        catch (err) {
            logger.error(`Error: ${err.message}`);
            return reply.code(500).send({ error: 'Internal Error', message: err.message });
        }
    });
    // Rota para thumbnails
    fastify.get('/api/v1/download/:jobId/thumbnails/:thumb', async (request, reply) => {
        const { jobId, thumb } = request.params;
        const logger = fastify.log;
        const baseName = `preview_${thumb}`;
        const storagePath = path.join('/app/storage/generated', jobId, baseName);
        logger.info(`Thumbnail requested: ${storagePath}`);
        if (!fs.existsSync(storagePath)) {
            logger.error(`File not found: ${storagePath}`);
            return reply.code(404).send({ error: 'Not Found', message: 'File not found' });
        }
        const stat = fs.statSync(storagePath);
        logger.info(`File size: ${stat.size} bytes`);
        const file = fs.createReadStream(storagePath);
        reply
            .code(200)
            .header('Content-Type', 'image/png')
            .header('Content-Disposition', `inline; filename="${thumb}"`)
            .header('Content-Length', stat.size);
        return reply.send(file);
    });
};
exports.downloadRoutes = downloadRoutes;
//# sourceMappingURL=download.js.map