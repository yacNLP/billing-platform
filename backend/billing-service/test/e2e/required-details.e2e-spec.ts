import { INestApplication } from '@nestjs/common';
import type { Server } from 'http';
import { PrismaService } from '../../src/prisma.service';
import { createE2eApp } from '../utils/e2e-app';
import { DAY_MS, TestSubscription, TestWorkspace } from '../utils/e2e-billing';
import { ADDRESS, chooseVat, completeSettings } from '../utils/e2e-legal';

const daysAgo = (days: number) =>
  new Date(Date.now() - days * DAY_MS).toISOString();

type Missing = { seller: string[]; customer: string[] };
type Action = { type: string; description: string; entityType: string };

describe('Details required by an invoice e2e', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let workspace: TestWorkspace;

  beforeAll(async () => {
    ({ app } = await createE2eApp());
    await app.listen(0);
    prisma = app.get(PrismaService);
  });

  beforeEach(async () => {
    workspace = await TestWorkspace.create(app.getHttpServer() as Server);
  });

  afterAll(() => app.close());

  const tenantOf = async () =>
    (await prisma.user.findUniqueOrThrow({ where: { email: workspace.email } }))
      .tenantId;

  /** As a company that existed before the details were required. */
  async function forgetSettings(data: Record<string, unknown> = {}) {
    await prisma.tenantSettings.update({
      where: { tenantId: await tenantOf() },
      data: { vatRegime: null, siren: null, addressLine1: '', ...data },
    });
  }

  const requirements = async (customerId?: number) =>
    (
      await workspace.admin
        .get(
          `/invoices/requirements${customerId ? `?customerId=${customerId}` : ''}`,
        )
        .expect(200)
    ).body as { canIssue: boolean; missing: Missing };

  const actions = async () =>
    (
      (
        await workspace.admin
          .get('/revenue-actions?type=INCOMPLETE_DETAILS')
          .expect(200)
      ).body as { data: Action[] }
    ).data;

  it('creates neither the subscription nor its invoice, and keeps the number', async () => {
    const planId = await workspace.plan();
    const customerId = await workspace.customer();
    const tenantId = await tenantOf();
    await forgetSettings();
    await prisma.customer.update({
      where: { id: customerId },
      data: { city: null },
    });

    const res = await workspace.admin
      .post('/subscriptions', { planId, customerId })
      .expect(422);
    expect(res.body).toMatchObject({
      message: [
        'No invoice can be issued before the settings are complete: SIREN, address, VAT regime',
        'No invoice can be issued before the customer Customer is complete: city',
      ],
      missing: {
        seller: ['SIREN', 'address', 'VAT regime'],
        customer: ['city'],
      },
      customerId,
    });
    expect(await prisma.subscription.count({ where: { tenantId } })).toBe(0);
    expect(await prisma.invoice.count({ where: { tenantId } })).toBe(0);

    await completeSettings(workspace.admin);
    await workspace.admin
      .patch(`/customers/${customerId}`, ADDRESS)
      .expect(200);
    const subscription = await workspace.subscribe(planId, { customerId });
    const [invoice] = await workspace.invoices(subscription.id);
    expect(invoice.invoiceNumber).toBe(`INV-${tenantId}-000001`);
  });

  it('asks for what the VAT regime and the form of the company need', async () => {
    const customerId = await workspace.customer();
    expect(await requirements(customerId)).toEqual({
      canIssue: true,
      missing: { seller: [], customer: [] },
    });

    // A small business exempted from the VAT has no VAT number to give.
    await forgetSettings({
      vatRegime: 'EXEMPT',
      siren: '303265045',
      addressLine1: '5 rue des Essais',
      legalForm: 'S.A.S.',
    });
    expect((await requirements()).missing.seller).toEqual(['share capital']);

    await chooseVat(workspace);
    expect((await requirements()).canIssue).toBe(true);
    await forgetSettings({
      vatRegime: 'STANDARD',
      siren: '303265045',
      addressLine1: '5 rue des Essais',
      vatNumber: null,
    });
    expect((await requirements()).missing.seller).toEqual(['VAT number']);

    await prisma.customer.update({
      where: { id: customerId },
      data: {
        country: 'IE',
        postalCode: null,
        vatTreatment: 'REVERSE_CHARGE',
        vatNumber: null,
      },
    });
    expect((await requirements(customerId)).missing.customer).toEqual([
      'VAT number',
    ]);
  });

  it('tells nothing about the customer of another company', async () => {
    const other = await TestWorkspace.create(app.getHttpServer() as Server);
    const customerId = await other.customer();
    await prisma.customer.update({
      where: { id: customerId },
      data: { city: null },
    });

    expect((await requirements(customerId)).missing.customer).toEqual([]);
  });

  it('refuses a manual invoice, a change and a resumption the same way', async () => {
    await workspace.plan();
    const subscription = await workspace.subscribe(await workspace.plan());
    const [invoice] = await workspace.invoices(subscription.id);
    await forgetSettings();

    await workspace.admin
      .post('/invoices', {
        subscriptionId: subscription.id,
        customerId: subscription.customerId,
        periodStart: subscription.currentPeriodEnd,
        periodEnd: new Date(
          Date.parse(subscription.currentPeriodEnd) + 30 * DAY_MS,
        ),
        dueAt: new Date(Date.now() + 30 * DAY_MS),
        lines: [{ description: 'Conseil', quantity: 1, unitAmount: 100 }],
      })
      .expect(422);

    const { confirmation } = (
      await workspace.admin
        .get(
          `/subscriptions/${subscription.id}/changes/preview?when=NOW&quantity=3`,
        )
        .expect(200)
    ).body as { confirmation: string };
    await workspace.admin
      .post(`/subscriptions/${subscription.id}/changes`, {
        when: 'NOW',
        quantity: 3,
        confirmation,
      })
      .expect(422);

    // What was already issued stays as it was, and can still be corrected.
    expect(await workspace.invoices(subscription.id)).toEqual([invoice]);
    expect(await workspace.subscription(subscription.id)).toMatchObject({
      quantity: 1,
    });
    await workspace.admin.patch(`/invoices/${invoice.id}/void`).expect(200);
  });

  describe('renewals', () => {
    let subscription: TestSubscription;

    beforeEach(async () => {
      subscription = await workspace.subscribe(await workspace.plan(), {
        startDate: daysAgo(32),
      });
      await forgetSettings();
    });

    const renew = async () =>
      (
        await workspace.admin
          .post('/admin/jobs/renew-due-subscriptions')
          .expect(201)
      ).body as Record<string, unknown>;

    it('waits without failing, says why, and resumes once completed', async () => {
      expect(await renew()).toMatchObject({
        status: 'SUCCEEDED',
        updated: 0,
        skipped: 1,
        failed: 0,
      });
      expect(await workspace.subscription(subscription.id)).toMatchObject({
        status: 'ACTIVE',
        currentPeriodStart: subscription.currentPeriodStart,
      });
      expect(await workspace.invoices(subscription.id)).toHaveLength(1);
      expect(await actions()).toMatchObject([
        {
          entityType: 'tenant_settings',
          description: 'Missing from the settings: SIREN, address, VAT regime',
        },
      ]);
      const preview = await workspace.admin
        .get('/admin/jobs/renew-due-subscriptions/preview')
        .expect(200);
      expect(preview.body).toMatchObject({
        items: [
          {
            isIncomplete: true,
            invoices: [],
            error:
              'No invoice can be issued before the settings are complete: SIREN, address, VAT regime',
          },
        ],
      });

      await completeSettings(workspace.admin);
      expect(await actions()).toEqual([]);
      expect(await renew()).toMatchObject({ updated: 1 });
      expect(await renew()).toMatchObject({ updated: 0 });
      expect(await workspace.invoices(subscription.id)).toHaveLength(2);
    });

    it('bills the others when one customer is incomplete', async () => {
      await completeSettings(workspace.admin);
      const other = await workspace.subscribe(await workspace.plan(), {
        startDate: daysAgo(32),
      });
      await prisma.customer.update({
        where: { id: subscription.customerId },
        data: { addressLine1: null },
      });

      expect(await renew()).toMatchObject({ updated: 1, skipped: 1 });
      expect(await workspace.invoices(other.id)).toHaveLength(2);
      expect(await actions()).toMatchObject([
        {
          entityType: 'customer',
          entityId: subscription.customerId,
          description: 'Missing from the customer: address',
        },
      ]);
    });

    it('asks to confirm the periods missed in the meantime', async () => {
      // Two more periods ended while nobody completed the settings.
      await completeSettings(workspace.admin);
      const late = await workspace.subscribe(await workspace.plan(), {
        startDate: daysAgo(100),
      });
      await forgetSettings();
      const confirmation = (
        (
          await workspace.admin
            .get('/admin/jobs/renew-due-subscriptions/preview')
            .expect(200)
        ).body as { confirmation: string }
      ).confirmation;
      await workspace.admin
        .post('/admin/jobs/renew-due-subscriptions', {
          catchUpConfirmation: confirmation,
        })
        .expect(201);
      expect(await workspace.invoices(late.id)).toHaveLength(1);

      await completeSettings(workspace.admin);
      await renew();
      expect(await workspace.invoices(late.id)).toHaveLength(1);
      await workspace.catchUp();
      expect((await workspace.invoices(late.id)).length).toBeGreaterThan(2);
    });
  });

  it('keeps the sample data apart from the identity of the company', async () => {
    await forgetSettings();
    await workspace.admin.post('/demo/load-sample-data').expect(201);
    const { data } = (await workspace.admin.get('/invoices').expect(200))
      .body as { data: { invoiceNumber: string }[] };

    expect(data).toHaveLength(3);
    expect(data.every((i) => i.invoiceNumber.startsWith('DEMO-'))).toBe(true);
    expect((await requirements()).canIssue).toBe(false);
  });
});
