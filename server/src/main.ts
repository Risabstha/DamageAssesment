import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { json, type Request, type Response, type NextFunction } from 'express';
import { LoggerMiddleware } from './common/middleware/logger/logger.middleware.js';
import { FileLogger } from './common/middleware/logger/file.logger.js';
import { Logger } from '@nestjs/common';
import { allowedOrigins } from './config/cors.config.js';
import helmet from 'helmet';


async function startServer() {
  const app = await NestFactory.create(AppModule, { logger: new FileLogger() });

  // Apply security headers globally
  app.use(helmet());
  
  const logger = app.get(LoggerMiddleware);
  app.use(logger.use.bind(logger));
  const origins = allowedOrigins(process.env.ALLOWED_ORIGINS);
  if (!origins.length) Logger.warn('ALLOWED_ORIGINS is empty; cross-origin requests are disabled.', 'CORS');
  app.enableCors({ origin: origins, credentials: true });
  app.use(json({ limit: '20mb' }));
  app.use((req: Request, res: Response, next: NextFunction) => {
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && req.header('X-Watershed-Client') !== '1') {
      res.status(403).json({ message: 'Missing request verification header.' });
      return;
    }
    next();
  });
  await app.listen(process.env.PORT ?? 3000);
}
await startServer();
