import request from 'supertest';
import { Server } from 'http';
import { PrismaService } from '../../src/prisma.service';
import { TERMS_VERSION } from '../../src/terms/terms';

export const PASSWORD = 'password123';
let counter = 0;

export function uniqueEmail(prefix: string): string {
  counter += 1;
  return `${prefix}_${Date.now()}_${counter}@example.com`;
}

export type SignedIn = {
  email: string;
  accessToken: string;
  /** The session cookie, as a browser would send it back. */
  cookie: string;
};

export function sessionCookie(res: request.Response): string {
  const [cookie] = (res.headers['set-cookie'] ?? []) as unknown as string[];

  return cookie?.split(';')[0] ?? '';
}

export async function signUp(
  server: Server,
  overrides: Record<string, unknown> = {},
): Promise<SignedIn> {
  const email = uniqueEmail('account');
  const res = await request(server)
    .post('/auth/signup')
    .send({
      companyName: 'Acme',
      email,
      password: PASSWORD,
      acceptedTerms: TERMS_VERSION,
      ...overrides,
    })
    .expect(201);

  return {
    email,
    accessToken: (res.body as { accessToken: string }).accessToken,
    cookie: sessionCookie(res),
  };
}

export async function verifyWithoutEmail(
  prisma: PrismaService,
  email: string,
): Promise<void> {
  await prisma.user.update({
    where: { email },
    data: { emailVerifiedAt: new Date() },
  });
}
