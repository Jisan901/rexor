import 'reflect-metadata';
import { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import * as express from 'express';
import * as fs from 'fs';
import * as path from 'path';
import { AppModule } from './app.module';
import { ensureRexorDirs, getWebDistDir } from './config';

export async function createServerApp(): Promise<INestApplication> {
  ensureRexorDirs();

  const app = await NestFactory.create(AppModule, {
    logger: ['error', 'warn', 'log'],
  });

  app.enableCors();
  app.use(express.json({ limit: '50mb' }));
  app.use(express.urlencoded({ extended: true, limit: '50mb' }));

  const swaggerConfig = new DocumentBuilder()
    .setTitle('Rexor Encrypted Filesystem API')
    .setDescription(
      'Lightweight encrypted filesystem over the internet with 2GB binary disks, worker pool, RBAC API keys, and zero-knowledge key vault.',
    )
    .setVersion('1.0.0')
    .addBearerAuth()
    .addApiKey(
      { type: 'apiKey', name: 'X-API-Key', in: 'header' },
      'api-key',
    )
    .build();

  const document = SwaggerModule.createDocument(app, swaggerConfig);
  SwaggerModule.setup('docs', app, document);

  const webDistDir = getWebDistDir();
  if (fs.existsSync(webDistDir)) {
    app.use(express.static(webDistDir));
    app.use((req: express.Request, res: express.Response, next: express.NextFunction) => {
      if (
        req.method === 'GET' &&
        !req.path.startsWith('/api') &&
        !req.path.startsWith('/docs')
      ) {
        const indexPath = path.join(webDistDir, 'index.html');
        if (fs.existsSync(indexPath)) {
          res.sendFile(indexPath);
          return;
        }
      }
      next();
    });
  }

  return app;
}

export async function startServer(
  port = Number(process.env.REXOR_PORT) || 3912,
  host = process.env.REXOR_HOST || '127.0.0.1',
): Promise<INestApplication> {
  const app = await createServerApp();
  app.enableShutdownHooks();
  await app.listen(port, host);
  console.log(`Rexor server listening at http://${host}:${port}`);
  console.log(`Swagger docs available at http://${host}:${port}/docs`);
  return app;
}

if (require.main === module) {
  startServer().catch((err) => {
    console.error('Failed to start Rexor server:', err);
    process.exit(1);
  });
}
