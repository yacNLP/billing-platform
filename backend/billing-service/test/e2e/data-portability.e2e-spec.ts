import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import type { Server } from 'http';
import request from 'supertest';
import { Entry, fromBuffer } from 'yauzl';
import { PrismaService } from '../../src/prisma.service';
import { createE2eApp } from '../utils/e2e-app';
import { PASSWORD, TestWorkspace } from '../utils/e2e-billing';
import { runScheduledJobs } from '../utils/e2e-jobs';
import { BUYER, chooseVat, SELLER } from '../utils/e2e-legal';

jest.setTimeout(60_000);

type Report = {
  created: number;
  existing: number;
  invalid: number;
  problems: { line: number; message: string }[];
  ignoredColumns: string[];
};

describe('Import, exports and personal data e2e', () => {
  let app: INestApplication;
  let server: Server;
  let prisma: PrismaService;
  let workspace: TestWorkspace;
  let tenantId: number;

  beforeAll(async () => {
    ({ app } = await createE2eApp());
    await app.listen(0);
    server = app.getHttpServer() as Server;
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    workspace = await TestWorkspace.create(server);
    ({ tenantId } = await prisma.user.findUniqueOrThrow({
      where: { email: workspace.email },
    }));
  });

  const customers = () =>
    prisma.customer.findMany({ where: { tenantId }, orderBy: { id: 'asc' } });

  describe('customer import', () => {
    const send = (
      content: string | Buffer,
      { dryRun = false, client = workspace.admin } = {},
    ) =>
      client
        .post(`/customers/import?dryRun=${dryRun}`)
        .attach('file', Buffer.from(content), 'clients.csv');

    it('adds the valid customers of a French Excel file, once', async () => {
      await workspace.admin
        .post('/customers', { name: 'Déjà là', email: 'deja@example.com' })
        .expect(201);
      const file = Buffer.from(
        [
          'Raison sociale;Adresse email;SIREN;N° TVA;Adresse;Code postal;Ville;Pays;Commercial',
          'Société Générale d’Élagage;contact@elagage.fr;732 829 320;;"12; rue ""des"" Chênes";01000;Bourg-en-Bresse;France;Paul',
          'Sans email;;;;;;;;',
          'Mauvais SIREN;siren@example.com;123456789;;;;;;',
          ';;;;;;;;',
          'Autre nom;DEJA@example.com;;;;;;;',
          'Doublon;Contact@elagage.fr;;;;;;;',
        ].join('\r\n'),
        // As Excel does: byte for byte, except for the curly apostrophe.
        'latin1',
      );
      const expected = {
        created: 1,
        existing: 1,
        invalid: 3,
        ignoredColumns: ['Commercial'],
      };

      const preview = await send(file, { dryRun: true }).expect(200);
      expect(preview.body).toMatchObject(expected);
      expect((preview.body as Report).problems.map(({ line }) => line)).toEqual(
        [3, 4, 7],
      );
      expect((preview.body as Report).problems[2].message).toBe(
        'same email as line 2',
      );
      expect(await customers()).toHaveLength(1);

      const result = await send(file).expect(200);
      expect(result.body).toMatchObject(expected);
      const all = await customers();
      expect(all).toHaveLength(2);
      expect(all[1]).toMatchObject({
        email: 'contact@elagage.fr',
        siren: '732829320',
        addressLine1: '12; rue "des" Chênes',
        postalCode: '01000',
        country: 'FR',
      });

      const again = await send(file).expect(200);
      expect(again.body).toMatchObject({ created: 0, existing: 2 });
      expect(await customers()).toHaveLength(2);
      expect(
        await prisma.auditLog.count({
          where: { tenantId, action: 'customer.imported' },
        }),
      ).toBe(1);
    });

    it('creates each customer once when the same file is sent twice at once', async () => {
      const lines = Array.from(
        { length: 5000 },
        (_, i) => `Client ${i},client${i}@example.com`,
      );
      const file = ['name,email', ...lines].join('\n');

      const answers = await Promise.all([send(file), send(file)]);

      expect(
        answers
          .map(({ body }) => (body as Report).created)
          .sort((a, b) => a - b),
      ).toEqual([0, 5000]);
      expect(await customers()).toHaveLength(5000);
    });

    it.each([
      ['an empty file', '', 'The file is empty'],
      ['no email column', 'nom;ville\nA;Paris', 'one called "email"'],
      ['two columns alike', 'nom;client;email\nA;B;a@b.fr', 'same meaning'],
      ['an open quote', 'nom;email\n"A;a@b.fr\n', 'never closed'],
    ])('refuses %s', async (_, content, message) => {
      const res = await send(content).expect(400);
      expect(JSON.stringify(res.body)).toContain(message.replace(/"/g, '\\"'));
    });

    it('refuses a file too large, a missing file and a member', async () => {
      await send('a'.repeat(1024 * 1024 + 1)).expect(413);
      await workspace.admin.post('/customers/import?dryRun=false').expect(400);
      const member = await workspace.loginAs(
        (await workspace.addMember('USER')).email,
      );
      await send('nom;email\nA;a@b.fr', { client: member }).expect(403);
      expect(await customers()).toHaveLength(0);
    });
  });

  describe('exports', () => {
    async function invoiced(name = 'Acheteur') {
      const { id } = (
        await workspace.admin
          .post('/customers', {
            ...BUYER,
            name,
            email: `${Math.random()}@example.com`,
          })
          .expect(201)
      ).body as { id: number };
      const subscription = await workspace.subscribe(
        await workspace.plan({ amount: 123456 }),
        { customerId: id },
      );
      const [invoice] = await workspace.invoices(subscription.id);
      return { customerId: id, subscription, invoice };
    }

    it('gives the invoices and payments in the format of the user', async () => {
      await chooseVat(workspace);
      const { invoice } = await invoiced('=HYPERLINK("http://x")');
      await workspace.pay(invoice).expect(201);

      const invoices = await workspace.admin
        .get('/exports/invoices')
        .expect(200);
      expect(invoices.headers['content-type']).toContain('text/csv');
      expect(invoices.headers['content-disposition']).toMatch(
        /filename="factures-\d{4}-\d\d-\d\d\.csv"/,
      );
      const [header, line, end] = invoices.text.split('\r\n');
      expect(header.startsWith('\uFEFFNuméro;Statut;')).toBe(true);
      expect(line).toContain(`${invoice.invoiceNumber};PAID;`);
      expect(line).toContain('"\'=HYPERLINK(""http://x"")"');
      expect(line).toContain(';EUR;1234,56;246,91;1481,47;0,00;1481,47;0,00;');
      expect(end).toBe('');

      const payments = await workspace.admin
        .get('/exports/payments?status=SUCCESS')
        .expect(200);
      expect(payments.text).toContain(';EUR;1481,47;');

      await workspace.admin.patch('/account', { locale: 'en' }).expect(200);
      const english = await workspace.admin
        .get('/exports/invoices')
        .expect(200);
      expect(english.text).toContain(',EUR,1234.56,246.91,1481.47,');
    });

    it('follows the filters and the days, both included', async () => {
      const { invoice } = await invoiced();
      await prisma.invoice.update({
        where: { id: invoice.id },
        data: { issuedAt: new Date('2026-03-31T23:30:00Z') },
      });
      const lines = async (query: string) =>
        (
          await workspace.admin.get(`/exports/invoices?${query}`).expect(200)
        ).text
          .trim()
          .split('\r\n').length - 1;

      expect(await lines('from=2026-03-31&to=2026-03-31')).toBe(1);
      expect(await lines('from=2026-04-01')).toBe(0);
      expect(await lines('to=2026-03-30')).toBe(0);
      expect(await lines('status=PAID')).toBe(0);
      expect(await lines('status=ISSUED')).toBe(1);
      await workspace.admin.get('/exports/invoices?from=x').expect(400);
    });

    it('reads more customers than one batch', async () => {
      await prisma.customer.createMany({
        data: Array.from({ length: 1201 }, (_, i) => ({
          tenantId,
          name: `Client ${i}`,
          email: `client${i}@example.com`,
        })),
      });
      const res = await workspace.admin.get('/exports/customers').expect(200);
      const emails = new Set(res.text.match(/client\d+@example.com/g));
      expect(emails.size).toBe(1201);
    });

    it('gives everything a company has, and nothing of another one', async () => {
      await chooseVat(workspace);
      const { invoice } = await invoiced('Acheteur unique');
      await workspace.admin
        .post(`/invoices/${invoice.id}/credit-notes`, { reason: 'Geste' })
        .expect(201);
      const stranger = await TestWorkspace.create(server);
      await stranger.customer();

      const logo = readFileSync(join(__dirname, '../fixtures/logo.png'));
      await workspace.admin
        .upload('/tenant-settings/document-look/logo', logo, 'any-name')
        .expect(200);

      const res = await workspace.admin
        .get('/exports/workspace')
        .buffer(true)
        .parse(toBuffer)
        .expect(200);
      const files = await unzip(res.body as Buffer);

      expect(files.get('logo.png')).toEqual(logo);
      expect([...files.keys()]).toEqual(
        expect.arrayContaining([
          'csv/customers.csv',
          'csv/invoices.csv',
          'json/settings.json',
          'json/audit-log.json',
          `invoices/${invoice.invoiceNumber}.pdf`,
        ]),
      );
      expect(
        [...files.keys()].filter((name) => name.startsWith('credit-notes/')),
      ).toHaveLength(1);
      expect(
        files.get(`invoices/${invoice.invoiceNumber}.pdf`)?.toString('latin1'),
      ).toMatch(/^%PDF/);

      for (const [name, content] of files) {
        if (!name.startsWith('json/')) {
          continue;
        }

        const rows = JSON.parse(content.toString()) as { tenantId?: number }[];
        expect(
          rows.every((row) => (row.tenantId ?? tenantId) === tenantId),
        ).toBe(true);
        expect(content.toString()).not.toMatch(/password|tokenHash/i);
      }
      expect(JSON.parse(files.get('json/customers.json')!.toString())).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ name: 'Acheteur unique' }),
        ]),
      );
    });

    it('is for the admins only', async () => {
      const member = await workspace.loginAs(
        (await workspace.addMember('USER')).email,
      );
      for (const path of ['customers', 'invoices', 'payments', 'workspace']) {
        await member.get(`/exports/${path}`).expect(403);
      }
    });
  });

  describe('personal data', () => {
    it('hands over what is known about a customer', async () => {
      const subscription = await workspace.subscribe(await workspace.plan());
      const res = await workspace.admin
        .get(`/customers/${subscription.customerId}/personal-data`)
        .expect(200);

      expect(res.body).toMatchObject({
        id: subscription.customerId,
        subscriptions: [{ id: subscription.id }],
        invoices: [{ subscriptionId: subscription.id }],
      });
    });

    it('erases the identity of a customer, but not from their invoices', async () => {
      await chooseVat(workspace);
      const email = 'jeanne.martin@example.com';
      const { id: customerId } = (
        await workspace.admin
          .post('/customers', { ...BUYER, name: 'Jeanne Martin', email })
          .expect(201)
      ).body as { id: number };
      const subscription = await workspace.subscribe(await workspace.plan(), {
        customerId,
      });
      const [invoice] = await workspace.invoices(subscription.id);
      await prisma.emailMessage.create({
        data: {
          tenantId,
          kind: 'invoice',
          invoiceId: invoice.id,
          recipient: email,
          subject: 'Facture',
          content: { text: 'Jeanne Martin' },
          nextAttemptAt: new Date(Date.now() + 3_600_000),
        },
      });
      const anonymize = (typed: string) =>
        workspace.admin.post(`/customers/${customerId}/anonymize`, {
          email: typed,
        });

      await anonymize('other@example.com').expect(409);
      // A live subscription, then an unpaid invoice.
      await anonymize(email).expect(409);
      await workspace.admin
        .patch(`/subscriptions/${subscription.id}/cancel`, {
          cancelAtPeriodEnd: false,
        })
        .expect(200);
      await anonymize(email).expect(409);
      await workspace.pay(invoice).expect(201);
      expect((await customers())[0].name).toBe('Jeanne Martin');

      await anonymize(email).expect(200);
      await anonymize(email).expect(200);

      const everywhere = JSON.stringify([
        await customers(),
        await prisma.auditLog.findMany({ where: { tenantId } }),
        await prisma.emailMessage.findMany({ where: { tenantId } }),
      ]);
      expect(everywhere).not.toMatch(/jeanne|732829320|Bellecour/i);
      expect(
        await prisma.emailMessage.count({
          where: { tenantId, status: 'PENDING', recipient: 'anonymized' },
        }),
      ).toBe(0);

      // Kept: the law asks for the invoice as it was issued.
      const kept = await prisma.invoice.findUniqueOrThrow({
        where: { id: invoice.id },
      });
      expect(JSON.stringify(kept.snapshot)).toContain('Jeanne Martin');
      await workspace.admin.get(`/invoices/${invoice.id}/pdf`).expect(200);

      await workspace.admin
        .patch(`/customers/${customerId}`, { name: 'Back' })
        .expect(409);
      await workspace.admin
        .post('/subscriptions', { customerId, planId: await workspace.plan() })
        .expect(409);
    });

    it('gives a member what is stored about them, without secrets', async () => {
      const { email } = await workspace.addMember('USER');
      const member = await workspace.loginAs(email);
      const res = await member.get('/account/personal-data').expect(200);

      expect(res.body).toMatchObject({ email, sessions: [{}] });
      expect(JSON.stringify(res.body)).not.toMatch(/password|tokenHash|\$2/i);
    });
  });

  describe('closing a workspace', () => {
    it('stops everything and keeps the data', async () => {
      await workspace.admin.put('/tenant-settings', SELLER).expect(200);
      const subscription = await workspace.subscribe(await workspace.plan());
      const member = await workspace.addMember('USER');
      const memberClient = await workspace.loginAs(member.email);
      const body = {
        currentPassword: PASSWORD,
        companyName: SELLER.companyName,
      };

      await memberClient.post('/workspace/close', body).expect(403);
      await workspace.admin
        .post('/workspace/close', { ...body, currentPassword: 'wrong' })
        .expect(400);
      await workspace.admin
        .post('/workspace/close', { ...body, companyName: 'Autre' })
        .expect(409);
      await workspace.admin.get('/customers').expect(200);

      await workspace.admin.post('/workspace/close', body).expect(204);

      await workspace.admin.get('/customers').expect(401);
      await memberClient.get('/customers').expect(401);
      for (const email of [workspace.email, member.email]) {
        await request(server)
          .post('/auth/login')
          .send({ email, password: PASSWORD })
          .expect(403);
        await request(server)
          .post('/auth/login')
          .send({ email, password: 'wrong-password' })
          .expect(401);
      }

      await prisma.subscription.update({
        where: { id: subscription.id },
        data: { currentPeriodEnd: new Date(Date.now() - 1000) },
      });
      await runScheduledJobs(app);
      expect(await prisma.jobRun.count({ where: { tenantId } })).toBe(0);
      expect(
        await prisma.invoice.count({
          where: { subscriptionId: subscription.id },
        }),
      ).toBe(1);
    });
  });
});

function toBuffer(
  res: request.Response,
  callback: (error: Error | null, body: Buffer) => void,
): void {
  const chunks: Buffer[] = [];
  const stream = res as unknown as NodeJS.ReadableStream;
  stream.on('data', (chunk: Buffer) => chunks.push(chunk));
  stream.on('end', () => callback(null, Buffer.concat(chunks)));
}

function unzip(content: Buffer): Promise<Map<string, Buffer>> {
  return new Promise((resolve, reject) => {
    const files = new Map<string, Buffer>();
    fromBuffer(content, { lazyEntries: true }, (error, zip) => {
      if (error) {
        reject(error);
        return;
      }

      zip.on('end', () => resolve(files));
      zip.on('error', reject);
      zip.on('entry', (entry: Entry) => {
        zip.openReadStream(entry, (readError, stream) => {
          if (readError) {
            reject(readError);
            return;
          }

          const chunks: Buffer[] = [];
          stream.on('data', (chunk: Buffer) => chunks.push(chunk));
          stream.on('end', () => {
            files.set(entry.fileName, Buffer.concat(chunks));
            zip.readEntry();
          });
        });
      });
      zip.readEntry();
    });
  });
}
