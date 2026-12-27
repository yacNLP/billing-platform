import { PrismaClient, Role, VatRegime } from '@prisma/client';
import bcrypt from 'bcrypt';
import { ADDRESS } from '../utils/e2e-legal';

const prisma = new PrismaClient();

const TENANT_1_ID = 1;
const TENANT_2_ID = 2;

async function hashPassword() {
  return bcrypt.hash('password123', 10);
}

async function syncSequence(modelName: string) {
  await prisma.$executeRawUnsafe(`
    SELECT setval(
      pg_get_serial_sequence('"${modelName}"', 'id'),
      COALESCE((SELECT MAX(id) FROM "${modelName}"), 1),
      true
    )
  `);
}

/**
 * Minimal, idempotent fixtures for e2e tests.
 * Multi-tenant aware.
 */
export async function seedTestData() {
  // =============================
  // TENANTS
  // =============================

  const tenant1 = await prisma.tenant.upsert({
    where: { id: TENANT_1_ID },
    update: {},
    create: {
      id: TENANT_1_ID,
      name: 'Test Tenant 1',
    },
  });

  const tenant2 = await prisma.tenant.upsert({
    where: { id: TENANT_2_ID },
    update: {},
    create: {
      id: TENANT_2_ID,
      name: 'Test Tenant 2',
    },
  });

  await syncSequence('Tenant');

  // Set again for each file: another one can have changed them.
  for (const tenant of [tenant1, tenant2]) {
    const details = {
      companyName: tenant.name,
      billingEmail: `billing@test-tenant-${tenant.id}.example`,
      addressLine1: `${tenant.id} Test Billing Street`,
      city: 'Paris',
      postalCode: '75001',
      country: 'FR',
      siren: '303265045',
      legalForm: 'EI',
      vatRegime: VatRegime.EXEMPT,
      defaultCurrency: 'EUR',
      paymentTerms: 30,
    };
    await prisma.tenantSettings.upsert({
      where: { tenantId: tenant.id },
      update: details,
      create: { tenantId: tenant.id, ...details },
    });
  }

  // =============================
  // TENANT 1 DATA
  // =============================

  await prisma.customer.upsert({
    where: {
      tenantId_email: {
        tenantId: tenant1.id,
        email: 'billing@acme.com',
      },
    },
    update: {},
    create: {
      tenantId: tenant1.id,
      name: 'ACME Corp',
      email: 'billing@acme.com',
      ...ADDRESS,
    },
  });

  for (const productData of [
    {
      tenantId: tenant1.id,
      name: 'Standard Workspace',
      description: 'Core SaaS workspace for e2e tests',
      isActive: true,
    },
    {
      tenantId: tenant1.id,
      name: 'Premium Workspace',
      description: 'Expanded SaaS workspace for e2e tests',
      isActive: true,
    },
  ]) {
    const existingProduct = await prisma.product.findFirst({
      where: {
        tenantId: productData.tenantId,
        name: productData.name,
      },
    });

    if (!existingProduct) {
      await prisma.product.create({ data: productData });
    }
  }

  // =============================
  // USERS
  // =============================

  const passwordHash = await hashPassword();

  // Tenant 1
  await prisma.user.upsert({
    where: { email: 'admin@test.com' },
    update: {},
    create: {
      email: 'admin@test.com',
      password: passwordHash,
      emailVerifiedAt: new Date(),
      tenantId: tenant1.id,
      memberships: { create: { tenantId: tenant1.id, role: Role.ADMIN } },
    },
  });

  await prisma.user.upsert({
    where: { email: 'user@test.com' },
    update: {},
    create: {
      email: 'user@test.com',
      password: passwordHash,
      emailVerifiedAt: new Date(),
      tenantId: tenant1.id,
      memberships: { create: { tenantId: tenant1.id, role: Role.USER } },
    },
  });

  // Tenant 2 (needed for isolation test)
  await prisma.user.upsert({
    where: { email: 'admin2@test.com' },
    update: {},
    create: {
      email: 'admin2@test.com',
      password: passwordHash,
      emailVerifiedAt: new Date(),
      tenantId: tenant2.id,
      memberships: { create: { tenantId: tenant2.id, role: Role.ADMIN } },
    },
  });
}

export async function disconnectPrisma() {
  await prisma.$disconnect();
}
