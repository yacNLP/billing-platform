import { ValidationPipe } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import helmet from 'helmet';
import { getCorsOrigins, getTrustedProxyHops } from './config/env';
import { requestLogger } from './monitoring/request-logger';

/** Everything around the modules, shared by the server and the e2e tests. */
export function configureApp(app: NestExpressApplication): void {
  const swaggerEnabled = isSwaggerEnabled();

  app.set('trust proxy', getTrustedProxyHops());
  app.use(requestLogger);
  app.use(
    helmet({
      contentSecurityPolicy: swaggerEnabled ? false : undefined,
    }),
  );
  // The dashboard sends the session cookie.
  app.enableCors({
    origin: getCorsOrigins(),
    credentials: true,
    // The name of the exported files.
    exposedHeaders: ['Content-Disposition'],
  });
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );
  app.enableShutdownHooks();

  if (swaggerEnabled) {
    const config = new DocumentBuilder()
      .setTitle('RevenueOps Platform API')
      .setDescription('API documentation for RevenueOps Platform backend')
      .setVersion('1.0.0')
      .addBearerAuth()
      .build();

    SwaggerModule.setup('docs', app, SwaggerModule.createDocument(app, config));
  }
}

function isSwaggerEnabled(): boolean {
  const configuredValue = process.env.ENABLE_SWAGGER?.trim().toLowerCase();

  if (configuredValue) {
    return ['1', 'true', 'yes', 'on'].includes(configuredValue);
  }

  return process.env.NODE_ENV !== 'production';
}
