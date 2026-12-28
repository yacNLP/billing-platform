import { INestApplication } from '@nestjs/common';
import { Server } from 'http';
import request from 'supertest';
import { PrismaService } from '../../src/prisma.service';
import { TERMS_VERSION } from '../../src/terms/terms';
import { createE2eApp } from '../utils/e2e-app';
import { TestWorkspace } from '../utils/e2e-billing';
import { PASSWORD, uniqueEmail } from '../utils/e2e-signup';

describe('Terms of service e2e', () => {
  let app: INestApplication;
  let server: Server;
  let prisma: PrismaService;

  beforeAll(async () => {
    ({ app, server } = await createE2eApp());
    prisma = app.get(PrismaService);
  });

  afterAll(() => app.close());

  it('opens no account without the terms that were read', async () => {
    const email = uniqueEmail('terms');
    const signup = (terms: object) =>
      request(server)
        .post('/auth/signup')
        .send({ companyName: 'Acme', email, password: PASSWORD, ...terms });

    await signup({}).expect(400);
    await signup({ acceptedTerms: true }).expect(400);
    await signup({ acceptedTerms: 'older' }).expect(400);
    expect(await prisma.user.count({ where: { email } })).toBe(0);
    await signup({ acceptedTerms: TERMS_VERSION }).expect(201);

    const user = await prisma.user.findUniqueOrThrow({
      where: { email },
      include: { termsAcceptances: true },
    });
    expect(user.termsAcceptances).toEqual([
      expect.objectContaining({
        tenantId: user.tenantId,
        version: TERMS_VERSION,
      }),
    ]);
  });

  it('asks a company that existed before, and keeps the first proof', async () => {
    const { admin, email } = await TestWorkspace.create(server);
    const { id: userId, tenantId } = await prisma.user.findUniqueOrThrow({
      where: { email },
    });
    await prisma.termsAcceptance.deleteMany({ where: { tenantId } });
    await prisma.auditLog.deleteMany({
      where: { tenantId, action: 'workspace.terms_accepted' },
    });
    expect((await admin.get('/workspace/terms').expect(200)).body).toEqual({
      version: TERMS_VERSION,
      accepted: null,
    });
    // Nothing stops meanwhile.
    await admin.get('/customers').expect(200);
    await admin.post('/workspace/terms', { version: 'older' }).expect(400);

    const accept = () =>
      admin.post('/workspace/terms', { version: TERMS_VERSION }).expect(201);
    const [first] = await Promise.all([accept(), accept()]);
    expect(first.body).toMatchObject({ accepted: { acceptedBy: email } });
    expect((await accept()).body).toEqual(first.body);
    expect(
      await prisma.auditLog.count({
        where: { tenantId, action: 'workspace.terms_accepted' },
      }),
    ).toBe(1);

    // The proof outlives the account.
    const proof = {
      where: { tenantId_version: { tenantId, version: TERMS_VERSION } },
    };
    const before = await prisma.termsAcceptance.findUniqueOrThrow(proof);
    await prisma.user.delete({ where: { id: userId } });
    expect(await prisma.termsAcceptance.findUniqueOrThrow(proof)).toEqual({
      ...before,
      userId: null,
    });

    // Written once, even by somebody with the database.
    await expect(
      prisma.termsAcceptance.updateMany({
        where: { tenantId },
        data: { version: 'other' },
      }),
    ).rejects.toThrow('never changes');
  });
});
