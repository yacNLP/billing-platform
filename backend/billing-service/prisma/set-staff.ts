import { PrismaClient } from '@prisma/client';

/**
 * Opens or closes the internal administration for an account. Only who can reach
 * the database does it: no route of the API changes it.
 *
 *   STAFF_EMAIL=someone@example.com npm run db:set-staff
 *   STAFF_EMAIL=someone@example.com STAFF=false npm run db:set-staff
 */
const prisma = new PrismaClient();

async function main(): Promise<void> {
  const email = process.env.STAFF_EMAIL?.trim().toLowerCase();

  if (!email) {
    throw new Error('STAFF_EMAIL is required');
  }

  const isStaff = process.env.STAFF?.trim().toLowerCase() !== 'false';
  const { count } = await prisma.user.updateMany({
    where: { email },
    // The sessions already open do not get or keep the right.
    data: { isStaff, tokenVersion: { increment: 1 } },
  });

  if (count === 0) {
    throw new Error('No account has this email');
  }

  console.log(`isStaff=${isStaff}`);
}

main()
  .catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
