import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { INestApplication } from '@nestjs/common';
import type { Server } from 'http';
import { DocumentSnapshot } from '../../src/invoices/invoice-snapshot';
import { PrismaService } from '../../src/prisma.service';
import { createE2eApp } from '../utils/e2e-app';
import { TestInvoice, TestWorkspace } from '../utils/e2e-billing';

const LOOK = '/tenant-settings/document-look';
const fixture = (name: string) =>
  readFileSync(join(__dirname, '../fixtures', name));
// 320 x 120, and 200 x 200.
const PNG = fixture('logo.png');
const JPEG = fixture('logo.jpg');

type Look = {
  accentColor: string | null;
  paymentTermsText: string | null;
  documentNote: string | null;
  logo: { sha256: string; width: number; height: number } | null;
};

describe('Look of the documents e2e', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let workspace: TestWorkspace;
  let tenantId: number;

  beforeAll(async () => {
    ({ app } = await createE2eApp());
    await app.listen(0);
    prisma = app.get(PrismaService);
  });

  beforeEach(async () => {
    workspace = await TestWorkspace.create(app.getHttpServer() as Server);
    ({ tenantId } = await prisma.tenantSettings.findFirstOrThrow({
      where: { tenant: { users: { some: { email: workspace.email } } } },
    }));
  });

  afterAll(() => app.close());

  const read = async () =>
    (await workspace.admin.get(LOOK).expect(200)).body as Look;
  const upload = (file: Buffer, name = 'logo.png') =>
    workspace.admin.upload(`${LOOK}/logo`, file, name);
  const logos = () => prisma.documentLogo.count({ where: { tenantId } });

  async function bill(): Promise<TestInvoice> {
    const { id } = await workspace.subscribe(await workspace.plan());

    return (await workspace.invoices(id))[0];
  }

  async function pdf(url: string): Promise<string> {
    const res = await workspace.admin.get(url).buffer(true).expect(200);

    return (res.body as Buffer).toString('latin1');
  }

  async function snapshotOf(id: number): Promise<DocumentSnapshot> {
    const { snapshot } = await prisma.invoice.findUniqueOrThrow({
      where: { id },
    });

    return snapshot as DocumentSnapshot;
  }

  it('saves the texts, the color and the logo of the company', async () => {
    expect(await read()).toEqual({
      accentColor: null,
      paymentTermsText: null,
      documentNote: null,
      logo: null,
    });
    await workspace.admin.get(`${LOOK}/logo`).expect(404);

    await workspace.admin
      .put(LOOK, {
        accentColor: '#1D4ED8',
        paymentTermsText: ' 30 % à la commande ',
        documentNote: 'Membre d’une association agréée',
      })
      .expect(200);
    // Only what is sent changes.
    await workspace.admin.put(LOOK, { documentNote: '' }).expect(200);
    await upload(PNG).expect(200);

    const look = await read();
    expect(look).toMatchObject({
      accentColor: '#1d4ed8',
      paymentTermsText: '30 % à la commande',
      documentNote: null,
      logo: { width: 320, height: 120 },
    });
    const res = await workspace.admin.get(`${LOOK}/logo`).expect(200);
    expect(res.headers).toMatchObject({
      'content-type': 'image/png',
      'x-content-type-options': 'nosniff',
      'cache-control': 'private, no-store',
      'content-security-policy': "default-src 'none'; sandbox",
    });
    expect(res.body).toEqual(PNG);

    // The same file twice is one picture, and a replaced one is not kept.
    await upload(PNG).expect(200);
    expect(await logos()).toBe(1);
    await upload(JPEG, 'logo.jpg').expect(200);
    expect(await logos()).toBe(1);
    await workspace.admin.delete(`${LOOK}/logo`).expect(200);
    expect((await read()).logo).toBeNull();
    expect(await logos()).toBe(0);
  });

  it('refuses other files, whatever their name says', async () => {
    const svg = Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg"><script/></svg>',
    );
    await upload(svg).expect(400);
    await upload(Buffer.from('%PDF-1.7')).expect(400);
    await upload(PNG.subarray(0, 100)).expect(400);
    await upload(Buffer.alloc(513 * 1024)).expect(413);
    await workspace.admin.put(`${LOOK}/logo`, { url: 'http://x' }).expect(400);
    expect((await read()).logo).toBeNull();
  });

  it('refuses a color that nobody could read, and texts too long', async () => {
    for (const body of [
      { accentColor: '#fde047' },
      { accentColor: 'red' },
      { accentColor: '#1d4ed8;}' },
      { paymentTermsText: 'x'.repeat(501) },
      { documentNote: 'x'.repeat(1001) },
      { logoId: 1 },
    ]) {
      await workspace.admin.put(LOOK, body).expect(400);
      await workspace.admin.post(`${LOOK}/preview`, body).expect(400);
    }
  });

  it('keeps on an issued document the look of its day', async () => {
    await workspace.admin
      .put(LOOK, { accentColor: '#1d4ed8', documentNote: 'Note' })
      .expect(200);
    await upload(PNG).expect(200);
    const invoice = await bill();
    const { look } = await snapshotOf(invoice.id);
    expect(look).toMatchObject({ accentColor: '#1d4ed8', note: 'Note' });

    // Its PDF is made only now, after another logo and none.
    await workspace.admin.put(LOOK, { accentColor: '#9f1239' }).expect(200);
    await upload(JPEG, 'logo.jpg').expect(200);
    const second = await bill();
    await workspace.admin.delete(`${LOOK}/logo`).expect(200);
    const third = await bill();
    expect(await logos()).toBe(2);

    expect(await pdf(`/invoices/${invoice.id}/pdf`)).toContain('/Width 320');
    expect(await pdf(`/invoices/${second.id}/pdf`)).toContain('/Width 200');
    expect(await pdf(`/invoices/${third.id}/pdf`)).not.toContain('/Width');
    expect((await snapshotOf(invoice.id)).look).toEqual(look);

    // A credit note looks like the invoice that it corrects.
    const creditNote = (
      await workspace.admin
        .post(`/invoices/${invoice.id}/credit-notes`, {
          reason: 'Erreur',
          remainingAfter: 0,
        })
        .expect(201)
    ).body as { id: number };
    expect(
      await pdf(`/invoices/${invoice.id}/credit-notes/${creditNote.id}/pdf`),
    ).toContain('/Width 320');
  });

  it('is protected by the database itself', async () => {
    await upload(PNG).expect(200);
    const logo = await prisma.documentLogo.findFirstOrThrow({
      where: { tenantId },
    });
    await expect(
      prisma.documentLogo.update({
        where: { id: logo.id },
        data: { content: new Uint8Array(JPEG) },
      }),
    ).rejects.toThrow('cannot change');

    const other = await TestWorkspace.create(app.getHttpServer() as Server);
    await other.admin.get(LOOK).expect(200);
    await expect(
      prisma.tenantSettings.updateMany({
        where: { tenant: { users: { some: { email: other.email } } } },
        data: { logoId: logo.id },
      }),
    ).rejects.toThrow();
  });

  it('never loses the logo of an invoice issued during a change', async () => {
    await upload(PNG).expect(200);
    const plans = await Promise.all(
      Array.from({ length: 6 }, () => workspace.plan()),
    );
    const [, ...subscriptions] = await Promise.all([
      upload(JPEG, 'logo.jpg').expect(200),
      ...plans.map((plan) => workspace.subscribe(plan)),
    ]);

    for (const { id } of subscriptions) {
      const [invoice] = await workspace.invoices(id);
      expect(await pdf(`/invoices/${invoice.id}/pdf`)).toContain('/Width');
    }
  });

  it('shows an example without writing anything', async () => {
    await upload(PNG).expect(200);
    const count = () =>
      Promise.all([
        prisma.invoice.count({ where: { tenantId } }),
        prisma.storedDocument.count({ where: { tenantId } }),
        prisma.tenant.findUniqueOrThrow({
          where: { id: tenantId },
          select: { lastInvoiceNumber: true },
        }),
      ]);
    const before = await count();

    for (const body of [{}, { accentColor: '#166534', locale: 'en' }]) {
      const res = await workspace.admin
        .post(`${LOOK}/preview`, body)
        .buffer(true)
        .expect(200);
      expect(res.headers['content-type']).toBe('application/pdf');
      expect((res.body as Buffer).toString('latin1')).toContain('/Width 320');
    }

    expect(await count()).toEqual(before);
    expect((await read()).accentColor).toBeNull();
  });

  it('is read by the members, changed by the admins, and hidden from the others', async () => {
    await upload(PNG).expect(200);
    const { email } = await workspace.addMember('BILLING');
    const member = await workspace.loginAs(email);
    await member.get(LOOK).expect(200);
    await member.get(`${LOOK}/logo`).expect(200);
    await member.put(LOOK, { documentNote: 'x' }).expect(403);
    await member.upload(`${LOOK}/logo`, JPEG, 'logo.jpg').expect(403);
    await member.delete(`${LOOK}/logo`).expect(403);
    await member.post(`${LOOK}/preview`, {}).expect(403);

    const other = await TestWorkspace.create(app.getHttpServer() as Server);
    expect((await other.admin.get(LOOK).expect(200)).body).toMatchObject({
      logo: null,
    });
    await other.admin.get(`${LOOK}/logo`).expect(404);
  });
});
