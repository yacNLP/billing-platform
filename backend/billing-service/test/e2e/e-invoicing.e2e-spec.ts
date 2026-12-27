import { EInvoicingAccountService } from '../../src/e-invoicing/e-invoicing-account.service';
import { TestWorkspace } from '../utils/e2e-billing';
import { chooseVat } from '../utils/e2e-legal';
import { EInvoicingTestApp } from '../utils/e2e-e-invoicing';

describe('electronic invoicing (simulated platform)', () => {
  let test: EInvoicingTestApp;

  beforeAll(async () => {
    test = await EInvoicingTestApp.start();
  });

  afterAll(async () => {
    await test.stop();
  });

  describe('account', () => {
    it('saves credentials that the platform accepts, and never shows the secret', async () => {
      const { workspace, admin, clientId } = await test.connected();
      const answer = await admin.get('/e-invoicing').expect(200);

      expect(answer.body).toMatchObject({
        platform: { name: 'Simulator', isLive: false },
        account: { clientId, isAutomatic: true },
        missing: [],
      });
      expect(answer.text).not.toMatch(/secret/i);

      const stored = await test.prisma.eInvoicingAccount.findFirstOrThrow({
        where: { clientId },
      });
      expect(stored.clientSecret).not.toContain('client-secret');

      // Kept when it is not given again.
      await admin
        .put('/e-invoicing/account', { clientId, isAutomatic: false })
        .expect(200);

      const archive = await admin.get('/audit-logs').expect(200);
      expect(archive.text).toContain('e_invoicing.connected');
      expect(archive.text).not.toContain('client-secret');
      expect(workspace.email).toBeDefined();
    });

    it('refuses wrong credentials, and a new identifier without its secret', async () => {
      const { admin, clientId } = await test.connected();
      const save = (body: object) =>
        admin.put('/e-invoicing/account', { isAutomatic: true, ...body });

      await save({ clientId, clientSecret: 'wrong' }).expect(400);
      await save({ clientId: 'other' }).expect(400);
      await save({
        clientId,
        clientSecret: 'client-secret',
        electronicAddress: '732829320',
      }).expect(400);
      expect(
        ((await admin.get('/e-invoicing')).body as { account: object }).account,
      ).toMatchObject({ clientId, electronicAddress: null });
    });

    it('is for the admins, and needs the SIREN of the company', async () => {
      const workspace = await TestWorkspace.create(test.server);
      const body = {
        clientId: 'client-id',
        clientSecret: 'client-secret',
        isAutomatic: true,
      };
      await test.prisma.tenantSettings.updateMany({
        where: { tenant: { users: { some: { email: workspace.email } } } },
        data: { siren: null },
      });
      await workspace.admin.put('/e-invoicing/account', body).expect(409);
      await chooseVat(workspace);
      const { email } = await workspace.addMember('USER');
      const member = await workspace.loginAs(email);
      await member.put('/e-invoicing/account', body).expect(403);
      await member.get('/e-invoicing').expect(200);
      await workspace.admin.post('/e-invoicing/sync').expect(409);
    });

    it('cannot open the secret of another company', async () => {
      const [one, two] = [await test.connected(), await test.connected()];
      const accounts = await Promise.all(
        [one, two].map(({ clientId }) =>
          test.prisma.eInvoicingAccount.findFirstOrThrow({
            where: { clientId },
          }),
        ),
      );
      const service = await test.app.resolve(EInvoicingAccountService);

      expect(service.credentialsOf(accounts[0]).clientSecret).toBe(
        'client-secret',
      );
      expect(() =>
        service.credentialsOf({
          ...accounts[1],
          clientSecret: accounts[0].clientSecret,
        }),
      ).toThrow();
    });
  });

  describe('sending', () => {
    it('sends the new invoices once, then follows their statuses', async () => {
      const company = await test.connected();
      const invoice = await company.invoice();
      expect(await company.exchange()).toMatchObject({ failed: 0 });
      await company.exchange();

      const [sent, ...others] = company.sent();
      expect(others).toHaveLength(0);
      expect(sent).toMatchObject({
        name: `${invoice.invoiceNumber}.xml`,
        processingRule: 'B2B',
      });
      expect(sent.content).toContain(
        '<ram:GrandTotalAmount>118.80</ram:GrandTotalAmount>',
      );
      expect(await company.read(invoice.id)).toMatchObject({
        statusCode: 200,
        canSend: false,
        sending: { status: 'ACCEPTED', error: null },
        events: [{ code: 200 }],
      });

      company.report(invoice, 207, {
        reason: { code: 'TX_TVA_ERR', text: 'Taux de TVA erroné' },
      });
      await company.exchange();
      await company.exchange();
      const read = await company.read(invoice.id);
      expect(read.statusCode).toBe(207);
      expect(read.events).toHaveLength(2);
      expect(read.events[1].reasons).toEqual([
        { code: 'TX_TVA_ERR', text: 'Taux de TVA erroné', action: null },
      ]);
    });

    it('downloads the file as it was sent', async () => {
      const company = await test.connected();
      const invoice = await company.deposited();
      const url = `/e-invoicing/invoices/${invoice.id}/xml`;
      const { text, headers } = await company.admin
        .get(url)
        .buffer(true)
        .expect(200);

      expect(headers['content-type']).toContain('application/xml');
      expect(text).toBe(company.sent()[0].content);
    });

    it('sends nothing alone when the company did not ask for it', async () => {
      const company = await test.connected({ isAutomatic: false });
      const invoice = await company.invoice();
      await company.exchange();
      expect(company.sent()).toHaveLength(0);

      // Nor the past, once it does.
      await company.admin
        .put('/e-invoicing/account', {
          clientId: company.clientId,
          isAutomatic: true,
        })
        .expect(200);
      await company.exchange();
      expect(company.sent()).toHaveLength(0);
      expect(await company.read(invoice.id)).toMatchObject({
        canSend: true,
        sending: null,
      });
    });

    it('sends once when several people click together', async () => {
      const company = await test.connected({ isAutomatic: false });
      const invoice = await company.invoice();
      const answers = await Promise.all(
        Array.from({ length: 5 }, () =>
          company.admin.post(`/e-invoicing/invoices/${invoice.id}/send`),
        ),
      );
      await Promise.all([company.exchange(), company.exchange()]);

      expect(answers.map(({ status }) => status)).toEqual(Array(5).fill(200));
      expect(company.sent()).toHaveLength(1);
    });

    it('tells what an invoice lacks instead of sending it', async () => {
      const company = await test.connected();
      const invoice = await company.invoice({ siren: null });
      await company.exchange();

      expect(company.sent()).toHaveLength(0);
      expect(await company.read(invoice.id)).toMatchObject({
        canSend: false,
        missing: ['BUYER_SIREN'],
      });
      await company.admin
        .post(`/e-invoicing/invoices/${invoice.id}/send`)
        .expect(409);
      await company.admin
        .get(`/e-invoicing/invoices/${invoice.id}/xml`)
        .expect(409);
      const actions = await company.admin
        .get('/revenue-actions?type=E_INVOICE')
        .expect(200);
      expect((actions.body as { data: object[] }).data).toMatchObject([
        { entityId: invoice.id, metadata: { problem: 'incomplete' } },
      ]);
    });

    it('uses the electronic address that a customer gave', async () => {
      const company = await test.connected();
      await company.deposited({ electronicAddress: '732829320_COMPTA' });
      expect(company.sent()[0].content).toContain(
        '<ram:URIID schemeID="0225">732829320_COMPTA</ram:URIID>',
      );
      await company.admin
        .post('/customers', {
          name: 'Client',
          email: 'x@example.com',
          electronicAddress: 'https://example.com',
        })
        .expect(400);
    });

    it('declares a sale abroad to the platform only', async () => {
      const company = await test.connected();
      await company.deposited({
        siren: null,
        country: 'DE',
        vatNumber: 'DE123456788',
        vatTreatment: 'REVERSE_CHARGE',
      });
      expect(company.sent()[0]).toMatchObject({ processingRule: 'B2BInt' });
    });
  });

  describe('failures', () => {
    it('tries again later when the platform is down', async () => {
      const company = await test.connected();
      const invoice = await company.invoice();
      test.platform.failNext('down');
      expect(await company.exchange()).toMatchObject({ failed: 1 });
      expect(await company.read(invoice.id)).toMatchObject({
        sending: { status: 'QUEUED' },
      });

      // Not before its time.
      await company.exchange();
      expect(company.sent()).toHaveLength(0);
      await company.forgetDelays();
      await company.exchange();
      expect(company.sent()).toHaveLength(1);
    });

    it('does not send twice a file whose answer was lost', async () => {
      const company = await test.connected({ isAutomatic: false });
      const invoice = await company.invoice();
      test.platform.failNext('lost-answer');
      const url = `/e-invoicing/invoices/${invoice.id}/send`;
      const answer = await company.admin.post(url).expect(200);
      expect(answer.body).toMatchObject({ sending: { status: 'QUEUED' } });

      const flow = await test.prisma.eInvoiceFlow.findFirstOrThrow({
        where: { eInvoice: { invoiceId: invoice.id } },
      });
      await company.forgetDelays();
      // Through the attempt itself, before any status is read.
      await company.admin.post(url).expect(200);
      expect(company.sent()).toHaveLength(1);
      expect(company.sent()[0].trackingId).toBe(flow.trackingId);
      await company.exchange();
      expect(await company.read(invoice.id)).toMatchObject({
        statusCode: 200,
        sending: { status: 'ACCEPTED' },
      });
    });

    it('sends again a file that the platform refused, when asked', async () => {
      const company = await test.connected();
      const invoice = await company.invoice();
      test.platform.failNext('refused');
      await company.exchange();
      await company.exchange();
      expect(company.sent()).toHaveLength(0);
      expect(await company.read(invoice.id)).toMatchObject({
        canSend: true,
        sending: {
          status: 'FAILED',
          error: 'INVALID_FLOW: This file is not accepted',
        },
      });
      const actions = await company.admin
        .get('/revenue-actions?type=E_INVOICE')
        .expect(200);
      expect(actions.body).toMatchObject({
        data: [{ metadata: { problem: 'not-sent' } }],
      });

      await company.admin
        .post(`/e-invoicing/invoices/${invoice.id}/send`)
        .expect(200);
      expect(company.sent()).toHaveLength(1);
    });

    it('reads the checks that the platform makes afterwards', async () => {
      const company = await test.connected();
      const invoice = await company.invoice();
      test.platform.isGenerous = false;

      try {
        await company.exchange();
      } finally {
        test.platform.isGenerous = true;
      }

      expect(await company.read(invoice.id)).toMatchObject({
        statusCode: null,
        sending: { status: 'SENT' },
      });
      test.platform.acknowledge(company.sent()[0], {
        status: 'Error',
        details: [
          { level: 'Error', reasonCode: 'InvalidSchema', reasonMessage: 'No' },
        ],
      });
      await company.exchange();
      expect(await company.read(invoice.id)).toMatchObject({
        canSend: true,
        sending: { status: 'FAILED', error: 'InvalidSchema: No' },
      });
    });

    it('skips a status that it cannot read, and reads the next ones', async () => {
      const company = await test.connected();
      const invoice = await company.deposited();
      company.report(invoice, 210, {
        content: '<!DOCTYPE x [<!ENTITY a "b">]><x>&a;</x>',
      });
      company.report(invoice, 210, { content: 'not XML' });
      company.report(invoice, 205);
      await company.exchange();

      expect((await company.read(invoice.id)).statusCode).toBe(205);
    });
  });

  describe('refusals', () => {
    it('asks for a credit note, which stays in the company', async () => {
      const company = await test.connected();
      const invoice = await company.deposited();
      company.report(invoice, 210, {
        reason: { code: 'CMD_ERR', text: 'Numéro de commande' },
      });
      await company.exchange();
      const findActions = async () =>
        (
          (await company.admin.get('/revenue-actions?type=E_INVOICE')).body as {
            data: { metadata: object }[];
          }
        ).data;
      expect(await findActions()).toMatchObject([
        { metadata: { problem: 'canceled' } },
      ]);
      await company.admin
        .post(`/e-invoicing/invoices/${invoice.id}/send`)
        .expect(409);

      const creditNoteId = await company.credit(invoice.id);
      await company.exchange();
      expect(company.sent()).toHaveLength(1);
      expect(await company.read(creditNoteId, 'credit-notes')).toMatchObject({
        canSend: false,
        sending: null,
      });
      await company.admin
        .post(`/e-invoicing/credit-notes/${creditNoteId}/send`)
        .expect(409);
      expect(await findActions()).toHaveLength(0);
    });

    it('is final, whatever the order of the statuses', async () => {
      const company = await test.connected();
      const invoice = await company.deposited();
      const at = (minutes: number) => new Date(Date.now() + minutes * 60_000);
      company.report(invoice, 205, { at: at(3) });
      company.report(invoice, 204, { at: at(1) });
      await company.exchange();
      expect((await company.read(invoice.id)).statusCode).toBe(205);

      company.report(invoice, 210, { at: at(2) });
      company.report(invoice, 209, { at: at(4) });
      await company.exchange();
      expect((await company.read(invoice.id)).statusCode).toBe(210);
    });

    it('does not cancel an invoice whose second copy is rejected', async () => {
      const company = await test.connected();
      const invoice = await company.deposited();
      company.report(invoice, 213, {
        reason: { code: 'DOUBLON', text: 'Déjà reçue' },
      });
      await company.exchange();
      expect(await company.read(invoice.id)).toMatchObject({
        statusCode: 200,
        events: [{ code: 200 }, { code: 213 }],
      });
    });
  });

  describe('credit notes', () => {
    it('follow their invoice once the platform has it', async () => {
      const company = await test.connected({ isAutomatic: false });
      const invoice = await company.invoice();
      const [line] = (
        (await company.admin.get(`/invoices/${invoice.id}`)).body as {
          lines: { id: number }[];
        }
      ).lines;
      const creditNoteId = await company.credit(invoice.id, {
        lines: [{ invoiceLineId: line.id, amount: 1000 }],
        remainingAfter: 10_680,
      });
      const url = `/e-invoicing/credit-notes/${creditNoteId}/send`;
      await company.admin.post(url).expect(409);
      await company.admin
        .post(`/e-invoicing/invoices/${invoice.id}/send`)
        .expect(200);
      await company.exchange();
      await company.admin.post(url).expect(200);
      await company.exchange();

      expect(company.sent()).toHaveLength(2);
      expect(company.sent()[1].content).toContain(
        `<ram:IssuerAssignedID>${invoice.invoiceNumber}</ram:IssuerAssignedID>`,
      );
      expect(await company.read(creditNoteId, 'credit-notes')).toMatchObject({
        statusCode: 200,
      });
      expect((await company.read(invoice.id)).events).toHaveLength(1);
    });
  });

  describe('payments', () => {
    const amountsOf = (xml: string) =>
      [...xml.matchAll(/<ram:ValueAmount[^>]*>([^<]+)/g)].map(([, a]) => a);

    it('tells what is received and given back, once', async () => {
      const company = await test.connected();
      const invoice = await company.deposited();
      const pay = async (amount: number, remainingAfter: number) =>
        (
          (
            await company.admin
              .post('/payments', {
                invoiceId: invoice.id,
                status: 'SUCCESS',
                amount,
                currency: 'EUR',
                paidAt: new Date().toISOString(),
                remainingAfter,
              })
              .expect(201)
          ).body as { id: number }
        ).id;
      const first = await pay(5000, 6880);
      await company.exchange();
      await company.exchange();
      await company.admin
        .patch(`/payments/${first}/cancel`, { reason: 'Erreur' })
        .expect(200);
      // Canceled before being told: the platform hears nothing of it.
      const second = await pay(100, 11_780);
      await company.admin
        .patch(`/payments/${second}/cancel`, { reason: 'Erreur' })
        .expect(200);
      await Promise.all([company.exchange(), company.exchange()]);

      const told = company.sent('CustomerInvoiceLC');
      expect(told.map(({ content }) => amountsOf(content))).toEqual([
        ['50.00'],
        ['-50.00'],
      ]);
      expect((await company.read(invoice.id)).payments).toMatchObject([
        { status: 'ACCEPTED' },
        { status: 'ACCEPTED' },
      ]);
    });

    it('tells nothing when the VAT is not due on payment', async () => {
      const company = await test.connected({
        settings: { isVatOnDebits: true },
      });
      const invoice = await company.deposited();
      await company.workspace.pay(invoice).expect(201);
      await company.exchange();
      expect(company.sent('CustomerInvoiceLC')).toHaveLength(0);
    });

    it('sends again a payment that the platform refused', async () => {
      const company = await test.connected();
      const invoice = await company.deposited();
      await company.workspace.pay(invoice).expect(201);
      test.platform.failNext('refused');
      await company.exchange();
      expect((await company.read(invoice.id)).payments).toMatchObject([
        { status: 'FAILED' },
      ]);
      await company.admin
        .post(`/e-invoicing/invoices/${invoice.id}/payments/retry`)
        .expect(200);
      expect(company.sent('CustomerInvoiceLC')).toHaveLength(1);
    });
  });

  it('keeps the companies apart', async () => {
    const [one, two] = [await test.connected(), await test.connected()];
    const invoice = await one.deposited();
    const url = `/e-invoicing/invoices/${invoice.id}`;
    await two.admin.get(url).expect(404);
    await two.admin.get(`${url}/xml`).expect(404);
    await two.admin.post(`${url}/send`).expect(404);
    await two.admin.post(`${url}/payments/retry`).expect(404);

    // A status about it, on the account of the other.
    test.platform.report(two.clientId, invoice.invoiceNumber, 210);
    await two.exchange();
    await one.exchange();
    expect((await one.read(invoice.id)).statusCode).toBe(200);
  });

  it('reads what happened while the company was disconnected', async () => {
    const company = await test.connected();
    const invoice = await company.deposited();
    await company.admin.delete('/e-invoicing/account').expect(200);
    company.report(invoice, 205);
    await company.exchange();
    expect((await company.read(invoice.id)).statusCode).toBe(200);
    await company.admin
      .put('/e-invoicing/account', {
        clientId: company.clientId,
        clientSecret: 'client-secret',
        isAutomatic: true,
      })
      .expect(200);
    await company.exchange();
    expect((await company.read(invoice.id)).statusCode).toBe(205);
  });
});
