import { Logger } from '@nestjs/common';
import { randomUUID } from 'crypto';
import type { NextFunction, Request, Response } from 'express';

const REQUEST_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;
const PROBES = ['/healthz', '/readyz'];

export type IdentifiedRequest = Request & {
  requestId?: string;
  tenantId?: number;
};

const logger = new Logger('HTTP');

/**
 * Logs each request once it is answered, including the ones that a guard
 * rejects. The query string is left out: it can hold a name or an email.
 */
export function requestLogger(
  req: IdentifiedRequest,
  res: Response,
  next: NextFunction,
): void {
  const received = req.header('x-request-id') ?? '';
  const requestId = REQUEST_ID_PATTERN.test(received) ? received : randomUUID();
  const start = Date.now();
  const path = req.path;

  req.requestId = requestId;
  res.setHeader('x-request-id', requestId);

  res.on('finish', () => {
    const { statusCode } = res;

    if (PROBES.includes(path) && statusCode < 400) {
      return;
    }

    const message = `requestId=${requestId} method=${req.method} path=${path} statusCode=${statusCode} durationMs=${Date.now() - start} tenantId=${req.tenantId ?? '-'}`;

    if (statusCode >= 500) {
      logger.error(message);
    } else {
      logger.log(message);
    }
  });

  next();
}
