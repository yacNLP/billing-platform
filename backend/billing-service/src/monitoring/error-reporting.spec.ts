import { Prisma } from '@prisma/client';
import { createServer, type Server } from 'http';
import type { AddressInfo } from 'net';
import {
  closeErrorReporting,
  initErrorReporting,
  reportError,
} from './error-reporting';

describe('error reporting', () => {
  let sentry: Server;
  let received: string;

  beforeEach(async () => {
    received = '';
    sentry = createServer((req, res) => {
      req.on('data', (chunk: Buffer) => (received += chunk.toString()));
      req.on('end', () => res.end('{}'));
    });
    await new Promise<void>((resolve) =>
      sentry.listen(0, '127.0.0.1', resolve),
    );
  });

  afterEach(async () => {
    delete process.env.SENTRY_DSN;
    await new Promise((resolve) => sentry.close(resolve));
  });

  // First: once started, the client stays registered.
  it('does nothing without SENTRY_DSN', async () => {
    initErrorReporting();
    reportError(new Error('unseen'));
    await closeErrorReporting();

    expect(received).toBe('');
  });

  it('sends the error and its context, without the values of the database', async () => {
    const { port } = sentry.address() as AddressInfo;
    process.env.SENTRY_DSN = `http://key@127.0.0.1:${port}/1`;

    initErrorReporting();
    reportError(new Error('it broke'), { requestId: 'req-1', tenantId: 7 });
    reportError(
      new Prisma.PrismaClientUnknownRequestError(
        'Failing row contains (12, private@example.com)',
        { clientVersion: '6' },
      ),
    );
    await closeErrorReporting();

    expect(received).toContain('it broke');
    expect(received).toContain('"requestId":"req-1"');
    expect(received).toContain('"tenantId":7');
    expect(received).toContain('PrismaClientUnknownRequestError');
    expect(received).not.toContain('private@example.com');
  });
});
