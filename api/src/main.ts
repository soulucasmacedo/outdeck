import './config/env.js';
import { checkDbHealth, closePool } from './db/index.js';
import { buildServer } from './server.js';

async function bootstrap() {
  const server = buildServer();

  const port = parseInt(process.env.PORT || '3000', 10);
  const host = process.env.HOST || '0.0.0.0';

  // Check PostgreSQL connection at startup
  server.log.info('Checking database connectivity...');
  const dbHealth = await checkDbHealth();
  if (dbHealth.status === 'ok') {
    server.log.info('PostgreSQL connected successfully.');
  } else {
    server.log.warn(
      { error: dbHealth.error },
      'PostgreSQL connection could not be established at startup. API will start in degraded mode.'
    );
  }

  // Graceful shutdown
  const closeSignals: NodeJS.Signals[] = ['SIGINT', 'SIGTERM'];
  closeSignals.forEach((signal) => {
    process.on(signal, async () => {
      server.log.info(`Received ${signal}. Gracefully shutting down...`);
      try {
        await server.close();
        await closePool();
        server.log.info('Server and DB connections closed cleanly.');
        process.exit(0);
      } catch (err) {
        server.log.error({ err }, 'Error during shutdown');
        process.exit(1);
      }
    });
  });

  process.on('unhandledRejection', (reason) => {
    server.log.error({ reason }, 'Unhandled Rejection detected');
  });

  process.on('uncaughtException', (error) => {
    server.log.error({ error }, 'Uncaught Exception detected');
    process.exit(1);
  });

  try {
    const address = await server.listen({ port, host });
    server.log.info(`OutDeck API is running at ${address}`);
    server.log.info(`Health check available at ${address}/health`);
  } catch (err) {
    server.log.error({ err }, 'Error starting Fastify server');
    process.exit(1);
  }
}

bootstrap();
