import { ConsoleLogger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { validateRuntimeEnv } from './config/env';
import { configureApp } from './configure-app';
import {
  closeErrorReporting,
  initErrorReporting,
  reportError,
} from './monitoring/error-reporting';

async function bootstrap() {
  initErrorReporting();
  validateRuntimeEnv();

  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    // One JSON object per line, that a log service can filter.
    // The signature of the events of Stripe is on the exact bytes received.
    rawBody: true,
    logger: new ConsoleLogger({ json: process.env.NODE_ENV === 'production' }),
  });

  configureApp(app);

  await app.listen(process.env.PORT ?? 3000);
}

bootstrap().catch(async (err) => {
  console.error('Failed to bootstrap the application', err);
  reportError(err, { operation: 'bootstrap' });
  await closeErrorReporting();
  process.exit(1);
});
