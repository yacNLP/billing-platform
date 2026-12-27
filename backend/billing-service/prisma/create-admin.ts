import bcrypt from 'bcrypt';
import { PrismaClient, Role } from '@prisma/client';

const prisma = new PrismaClient();

function getRequiredEnv(name: string): string {
  const value = process.env[name]?.trim();

  if (!value) {
    throw new Error(`${name} is required`);
  }

  return value;
}

async function main() {
  const tenantName = process.env.TENANT_NAME?.trim() || 'RevenueOps';
  const adminEmail = getRequiredEnv('ADMIN_EMAIL').toLowerCase();
  const adminPassword = getRequiredEnv('ADMIN_PASSWORD');

  if (adminPassword.length < 12) {
    throw new Error('ADMIN_PASSWORD must be at least 12 characters long');
  }

  let tenant = await prisma.tenant.findFirst({
    where: { name: tenantName },
  });

  if (!tenant) {
    tenant = await prisma.tenant.create({
      data: { name: tenantName },
    });
  }

  const tenantId = tenant.id;
  const existing = await prisma.user.findUnique({
    where: { email: adminEmail },
  });
  const { id: userId } =
    existing ??
    (await prisma.user.create({
      data: {
        email: adminEmail,
        password: await bcrypt.hash(adminPassword, 10),
        tenantId,
      },
    }));

  // The other workspaces of the account do not change.
  await prisma.membership.upsert({
    where: { tenantId_userId: { tenantId, userId } },
    create: { tenantId, userId, role: Role.ADMIN },
    update: { role: Role.ADMIN },
  });
  await prisma.user.update({
    where: { id: userId },
    data: { tenantId, ...(existing && { emailVerifiedAt: new Date() }) },
  });

  console.log(
    existing
      ? `Admin user already exists: ${adminEmail}`
      : `Created admin user: ${adminEmail}`,
  );
}

main()
  .catch((error: unknown) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
