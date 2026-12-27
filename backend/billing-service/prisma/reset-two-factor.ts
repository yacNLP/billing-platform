import { PrismaClient } from '@prisma/client';

/**
 * For somebody who lost their phone and their recovery codes. Check who asks
 * first, another way than by email: the password alone then signs in again.
 *
 *   USER_EMAIL=someone@example.com npm run db:reset-two-factor
 */
const prisma = new PrismaClient();

async function main(): Promise<void> {
  const email = process.env.USER_EMAIL?.trim().toLowerCase();

  if (!email) {
    throw new Error('USER_EMAIL is required');
  }

  const user = await prisma.user.findUnique({ where: { email } });

  if (!user) {
    throw new Error('No account has this email');
  }

  const [{ count }] = await prisma.$transaction([
    prisma.twoFactor.deleteMany({ where: { userId: user.id } }),
    prisma.auditLog.create({
      data: {
        tenantId: user.tenantId,
        action: 'auth.two_factor_disabled',
        entityType: 'auth',
        entityId: user.id,
        metadata: { email, by: 'RevenueOps' },
      },
    }),
  ]);

  console.log(count > 0 ? 'Turned off' : 'It was not on');
}

main()
  .catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
