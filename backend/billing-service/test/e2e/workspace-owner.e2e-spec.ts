import type { INestApplication } from '@nestjs/common';
import type { Server } from 'http';
import { PrismaService } from '../../src/prisma.service';
import { createE2eApp } from '../utils/e2e-app';
import { PASSWORD, TestWorkspace } from '../utils/e2e-billing';
import { tenantIdOf } from '../utils/e2e-platform';

const NOT_OWNER = 'Only the owner of the workspace can do it';

describe('Workspace owner e2e', () => {
  let app: INestApplication;
  let server: Server;
  let prisma: PrismaService;

  beforeAll(async () => {
    ({ app, server } = await createE2eApp());
    prisma = app.get(PrismaService);
  });

  afterAll(() => app.close());

  async function setUp() {
    const workspace = await TestWorkspace.create(server);
    const next = await workspace.addMember('ADMIN');
    const { id: ownerId } = await prisma.user.findUniqueOrThrow({
      where: { email: workspace.email },
    });

    return {
      workspace,
      next,
      ownerId,
      admin: await workspace.loginAs(next.email),
      tenantId: await tenantIdOf(prisma, workspace.email),
      transfer: (id: number, currentPassword = PASSWORD) =>
        workspace.admin.post(`/team/members/${id}/ownership`, {
          currentPassword,
        }),
    };
  }

  const ownersOf = async (tenantId: number) =>
    (
      await prisma.membership.findMany({ where: { tenantId, isOwner: true } })
    ).map(({ userId }) => userId);

  it('protects the owner from the other admins', async () => {
    const { admin, next, ownerId } = await setUp();
    const res = await admin.delete(`/team/members/${ownerId}`).expect(409);
    expect(res.body).toMatchObject({
      message: 'This person owns the workspace: transfer the ownership first',
    });
    await admin
      .patch(`/team/members/${ownerId}/role`, { role: 'USER' })
      .expect(409);
    const denied = await admin
      .post(`/team/members/${next.id}/ownership`, { currentPassword: PASSWORD })
      .expect(403);
    expect(denied.body).toMatchObject({ message: NOT_OWNER });
    await admin
      .post('/workspace/close', {
        companyName: 'Any',
        currentPassword: PASSWORD,
      })
      .expect(403);
  });

  it('is transferred to an admin, with the password', async () => {
    const { admin, next, ownerId, tenantId, transfer, workspace } =
      await setUp();
    const member = await workspace.addMember('USER');
    await transfer(next.id, 'wrong-password').expect(400);
    await transfer(member.id).expect(409);
    await transfer(next.id).expect(204);
    await transfer(next.id).expect(403);

    expect(await ownersOf(tenantId)).toEqual([next.id]);
    expect((await admin.get('/account').expect(200)).body).toMatchObject({
      isOwner: true,
    });
    await admin.delete(`/team/members/${ownerId}`).expect(204);
  });

  it('has one owner after two transfers at once', async () => {
    const { next, tenantId, transfer, workspace } = await setUp();
    const other = await workspace.addMember('ADMIN');
    const results = await Promise.all([transfer(next.id), transfer(other.id)]);

    expect(results.map(({ status }) => status).sort()).toEqual([204, 403]);
    expect(await ownersOf(tenantId)).toHaveLength(1);
    await expect(
      prisma.membership.updateMany({
        where: { tenantId },
        data: { isOwner: true },
      }),
    ).rejects.toThrow();
  });

  it('shares the rights when a workspace has no owner', async () => {
    const { admin, next, tenantId, workspace } = await setUp();
    // As an older version, or a script, leaves it.
    await prisma.membership.updateMany({
      where: { tenantId },
      data: { isOwner: false },
    });
    expect(
      (await workspace.admin.get('/account').expect(200)).body,
    ).toMatchObject({ isOwner: true });
    await admin
      .post(`/team/members/${next.id}/ownership`, { currentPassword: PASSWORD })
      .expect(204);
    expect(await ownersOf(tenantId)).toEqual([next.id]);
    await workspace.admin
      .post(`/team/members/${next.id}/ownership`, { currentPassword: PASSWORD })
      .expect(403);
  });
});
