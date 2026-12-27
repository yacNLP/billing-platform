// test/utils/e2e-app.ts
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from '../../src/app.module';
import { configureApp } from '../../src/configure-app';
import { Server } from 'http';

export interface TestApp {
  app: INestApplication;
  server: Server;
}

/**
 * Create a real NestJS application instance for e2e tests.
 * - Uses the real AppModule
 * - Configured like the real server
 */
export async function createE2eApp(): Promise<TestApp> {
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule],
  }).compile();

  const app = moduleRef.createNestApplication<NestExpressApplication>({
    rawBody: true,
  });
  configureApp(app);

  await app.init();

  const server = app.getHttpServer();

  return { app, server };
}
