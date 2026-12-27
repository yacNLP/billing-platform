import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { Server } from 'http';
import { totpCode, totpStep } from '../../src/auth/totp';
import { PASSWORD } from './e2e-billing';
import { E2EClient } from './e2e-client';

export const TWO_FACTOR_KEY = Buffer.alloc(32, 7).toString('base64');

/** Of the phone, one period early: the current code can then sign in. */
export function phoneCode(secret: string, offset = 0): string {
  return totpCode(secret, totpStep() + offset);
}

/** The whole set-up. The code of the previous period is used by it. */
export async function turnOnTwoFactor(
  client: E2EClient,
): Promise<{ secret: string; recoveryCodes: string[] }> {
  const setup = await client
    .post('/account/two-factor/setup', { currentPassword: PASSWORD })
    .expect(200);
  const { secret } = setup.body as { secret: string };
  const confirmed = await client
    .post('/account/two-factor/confirm', { code: phoneCode(secret, -1) })
    .expect(200);

  return {
    secret,
    recoveryCodes: (confirmed.body as { recoveryCodes: string[] })
      .recoveryCodes,
  };
}

/** The first step: the password. */
export async function secondFactorToken(
  app: INestApplication,
  email: string,
): Promise<string> {
  const res = await request(app.getHttpServer() as Server)
    .post('/auth/login')
    .send({ email, password: PASSWORD })
    .expect(201);
  expect(res.headers['set-cookie']).toBeUndefined();
  expect(Object.keys(res.body as object)).toEqual(['secondFactorToken']);

  return (res.body as { secondFactorToken: string }).secondFactorToken;
}
