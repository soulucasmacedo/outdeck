import express, { Request, Response, NextFunction } from 'express';
import { timingSafeEqual } from 'crypto';
import dotenv from 'dotenv';
import { healthRouter } from './routes/health';
import { renderRouter } from './routes/render';

dotenv.config();

const app = express();
const PORT = parseInt(process.env.PORT || '5000', 10);
const INTERNAL_API_TOKEN = process.env.INTERNAL_API_TOKEN || process.env.PROCESSOR_INTERNAL_API_TOKEN;

if (!INTERNAL_API_TOKEN && process.env.NODE_ENV === 'production') {
  console.error('[Processor] INTERNAL_API_TOKEN is required in production.');
  process.exit(1);
}

function tokenMatches(value: unknown, expected: string): boolean {
  const actual = Buffer.from(typeof value === 'string' ? value : '');
  const target = Buffer.from(expected);
  return actual.length === target.length && timingSafeEqual(actual, target);
}

// Middlewares (internal service: no CORS, only reachable from the Docker network)
app.use(express.json({ limit: '15mb' }));
app.use(express.urlencoded({ extended: true, limit: '15mb' }));

// Request Logging
app.use((req: Request, _res: Response, next: NextFunction) => {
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
app.use('/', healthRouter);

// Authentication Guard for rendering API (always on in production)
if (INTERNAL_API_TOKEN) {
  app.use('/api', (req: Request, res: Response, next: NextFunction) => {
    const authHeader = req.headers['authorization'];
    const tokenHeader = req.headers['x-internal-token'];

    const bearerToken = authHeader?.startsWith('Bearer ') ? authHeader.substring(7) : null;
    const providedToken = bearerToken || tokenHeader;

    if (!tokenMatches(providedToken, INTERNAL_API_TOKEN)) {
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
app.use('/api/v1', renderRouter);

// Global 404 Handler
app.use((_req: Request, res: Response) => {
  res.status(404).json({
    error: {
      code: 'NOT_FOUND',
      message: 'Endpoint does not exist on OutDeck processor',
    },
  });
});

// Start Server only if executed directly
export function startServer(port: number = PORT) {
  return app.listen(port, '0.0.0.0', () => {
    console.log(`=======================================================`);
    console.log(`  OutDeck - Processor Microservice`);
    console.log(`  Running on: http://0.0.0.0:${port}`);
    console.log(`  Data Root:  ${process.env.DATA_ROOT || './data'}`);
    console.log(`=======================================================`);
  });
}

if (require.main === module) {
  const server = startServer(PORT);

  // Graceful Shutdown
  const handleShutdown = (signal: string) => {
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

export default app;
