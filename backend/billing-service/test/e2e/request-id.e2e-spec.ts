import { INestApplication, Logger } from '@nestjs/common';
import type { Server } from 'http';
import request from 'supertest';
import { createE2eApp } from '../utils/e2e-app';

describe('Request logs (e2e)', () => {
  let app: INestApplication;
  let server: Server;
  let log: jest.SpyInstance;

  beforeAll(async () => {
    ({ app, server } = await createE2eApp());
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    log = jest.spyOn(Logger.prototype, 'log').mockImplementation();
  });

  afterEach(() => {
    log.mockRestore();
  });

  const lines = () => log.mock.calls.map(([line]) => String(line));

  it('keeps the id sent by the caller', async () => {
    const res = await request(server).get('/healthz').set('x-request-id', 'a1');

    expect(res.headers['x-request-id']).toBe('a1');
  });

  it('replaces an id that could forge a log line', async () => {
    const res = await request(server)
      .get('/healthz')
      .set('x-request-id', 'a1 statusCode=200');

    expect(res.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('logs a refused request, without its query string', async () => {
    await request(server).get('/customers?search=jane@example.com').expect(401);

    const line = lines().find((entry) => entry.includes('path=/customers'));
    expect(line).toContain('statusCode=401');
    expect(lines().join()).not.toContain('jane@example.com');
  });

  it('does not log the health checks that succeed', async () => {
    await request(server).get('/healthz').expect(200);

    expect(lines().join()).not.toContain('/healthz');
  });

  it('answers 400 to a body that is not JSON', async () => {
    await request(server)
      .post('/auth/login')
      .set('content-type', 'application/json')
      .send('{')
      .expect(400);
  });
});
