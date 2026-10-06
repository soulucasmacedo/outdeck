import { Router, Request, Response } from 'express';
import { storageService } from '../services/storage.service';
import { processService } from '../services/process.service';

export const healthRouter = Router();

/**
 * Liveness Probe: Checks if the HTTP server process is running.
 */
healthRouter.get('/health', (_req: Request, res: Response) => {
  res.status(200).json({
    status: 'ok',
    uptime_seconds: Math.floor(process.uptime()),
    timestamp: new Date().toISOString(),
  });
});

/**
 * Readiness Probe: Checks if critical runtime dependencies and storage are ready.
 */
healthRouter.get('/ready', async (_req: Request, res: Response) => {
  const [isStorageWritable, isSofficeReady, isPdftoppmReady] = await Promise.all([
    storageService.isWritable(),
    processService.isSofficeAvailable(),
    processService.isPdftoppmAvailable(),
  ]);

  const ready = isStorageWritable && isSofficeReady && isPdftoppmReady;

  const statusResponse = {
    status: ready ? 'ready' : 'not_ready',
    timestamp: new Date().toISOString(),
    checks: {
      storage_writable: isStorageWritable,
      soffice_available: isSofficeReady,
      pdftoppm_available: isPdftoppmReady,
      data_root: storageService.getDataRoot(),
    },
  };

  return res.status(ready ? 200 : 503).json(statusResponse);
});
