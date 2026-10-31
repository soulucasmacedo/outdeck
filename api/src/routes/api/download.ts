import { FastifyPlugin } from 'fastify';
import * as path from 'path';
import * as fs from 'fs';

export const downloadRoutes: FastifyPlugin = async (fastify: any) => {
  // Rota para PPTX e PDF
  fastify.get('/api/v1/download/:jobId/:filename', async (request: any, reply: any) => {
    const { jobId, filename } = request.params;
    const logger = fastify.log;

    if (!/^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(jobId) ||
        !/^(deck|presentation)\.(pptx|pdf)$|^preview_slide_\d+\.png$/.test(filename)) {
      return reply.code(400).send({ error: 'Invalid Request', message: 'Invalid artifact path' });
    }

    let baseName: string;
    if (filename === 'deck.pptx') {
      baseName = 'presentation.pptx';
    } else if (filename === 'deck.pdf') {
      baseName = 'presentation.pdf';
    } else {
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
      
      const contentType =
        filename.endsWith('.pptx') ? 'application/vnd.openxmlformats-officedocument.presentationml.presentation' :
        filename.endsWith('.pdf')  ? 'application/pdf' :
        filename.endsWith('.png')  ? 'image/png' :
        'application/octet-stream';

      reply
        .code(200)
        .header('Content-Type', contentType)
        .header('Content-Disposition', `inline; filename="${path.basename(filename)}"`)
        .header('Content-Length', stat.size);
      
      // Usa send sem await - o Fastify gerencia o stream
      return reply.send(file);
    } catch (err: any) {
      logger.error(`Error: ${err.message}`);
      return reply.code(500).send({ error: 'Internal Error', message: 'Não foi possível abrir o arquivo.' });
    }
  });

  // Rota para thumbnails
  fastify.get('/api/v1/download/:jobId/thumbnails/:thumb', async (request: any, reply: any) => {
    const { jobId, thumb } = request.params;
    const logger = fastify.log;

    if (!/^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(jobId) || !/^slide_\d+\.png$/.test(thumb)) {
      return reply.code(400).send({ error: 'Invalid Request', message: 'Invalid thumbnail path' });
    }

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
