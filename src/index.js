/**
 * Nuvio Omniverse Server Entrypoint with graceful shutdown handling.
 */

import { createApp } from './core/app.js';

const { app, context } = createApp();
const { appConfig, logger } = context;

const server = app.listen(appConfig.port, appConfig.host, () => {
  logger.info('Nuvio Omniverse server started', {
    host: appConfig.host,
    port: appConfig.port,
    manifestUrl: `${appConfig.baseUrl}/manifest.json`,
    nodeEnv: appConfig.nodeEnv,
  });
});

function shutdown(signal) {
  logger.info('Graceful shutdown initiated', { signal });
  server.close((err) => {
    if (err) {
      logger.error('Error closing HTTP server', { error: err });
      process.exit(1);
    }
    logger.info('HTTP server closed cleanly');
    process.exit(0);
  });
  setTimeout(() => {
    logger.error('Forced shutdown after timeout');
    process.exit(1);
  }, 10000).unref();
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
