import request from 'supertest';
import { hashSecretToken } from '../../src/auth/secret-token';
import { TestWorkspace, unique } from '../utils/e2e-billing';
import { chooseVat } from '../utils/e2e-legal';
import { Mailbox } from '../utils/e2e-mailbox';
import { openPortal, PortalClient } from '../utils/e2e-portal';
import { verifyWithoutEmail } from '../utils/e2e-signup';
import { StripeTestApp, StripeWorkspace } from '../utils/e2e-stripe';
import { sleep, waitFor } from '../utils/e2e-wait';

jest.setTimeout(60_000);

type Overview = {
  company: { key: string; name: string };
  customer: Record<string, unknown>;
  balances: { currency: string; amount: number; invoices: number }[];
  payment: { autoPay: { isEnabled: boolean; method: string | null } };
};
type Subscription = {
  id: number;
  canCancel: boolean;
  canUndoCancellation: boolean;
  cancelAtPeriodEnd: boolean;
};
type Page<T> = { data: T[]; total: number };

/** With the simulator of test/utils, not with Stripe. */
describe('Customer portal (e2e)', () => {
  let test: StripeTestApp;
  let company: StripeWorkspace;
  let mailbox: Mailbox;
  let key: string;

  beforeAll(async () => {
    test = await StripeTestApp.start();
    mailbox = new Mailbox(test.app);
    company = await test.connected();
    key = await openPortal(company.admin, { canCustomersCancel: true });
  });

  afterEach(() => {
    process.env.EMAIL_MODE = 'noop';
  });

  afterAll(() => test.stop());

  const customerEmail = async (id: number) =>
    (await test.prisma.customer.findUniqueOrThrow({ where: { id } })).email;
  const askLink = (email: string, companyKey = key) =>
    request(test.server)
      .post('/portal/links')
      .send({ company: companyKey, email });
  const signIn = (customerId: number, workspace = company.workspace) =>
    PortalClient.signIn(test.server, workspace.admin, customerId);
  const overview = async (portal: PortalClient) =>
    (await portal.get('/me').expect(200)).body as Overview;
  const linksOf = (customerId: number) =>
    test.prisma.portalLink.count({ where: { customerId } });

  describe('the link that opens it', () => {
    it('is sent to the customer who asks for it, and works once', async () => {
      process.env.EMAIL_MODE = 'file';
      const id = await company.workspace.customer();
      const email = await customerEmail(id);
      await askLink(` ${email.toUpperCase()} `).expect(204);
      let token = '';
      await waitFor(() => {
        const [message] = mailbox.to(email);
        token = message?.text?.match(/#([0-9a-f]{64})/)?.[1] ?? '';
        expect(token).not.toBe('');
        expect(message.replyTo).toBe('billing@acme.test');
        expect(message.text).toContain(`/portal/${key}#`);
      });

      const opened = await Promise.all(
        [1, 2, 3].map(() =>
          request(test.server).post('/portal/session').send({ token }),
        ),
      );
      expect(opened.map(({ status }) => status).sort()).toEqual([
        204, 400, 400,
      ]);
      const cookie = opened.find(({ status }) => status === 204)!.headers[
        'set-cookie'
      ][0];
      expect(cookie).toContain('HttpOnly');
      expect(cookie).toContain('SameSite=Strict');
      // Neither the link nor the session is stored in clear.
      const session = await test.prisma.portalSession.findFirstOrThrow({
        where: { customerId: id },
      });
      const secret = cookie.split(';')[0].split('=')[1];
      expect(session.tokenHash).toBe(hashSecretToken(secret));
      await waitFor(async () => {
        const sent = await test.prisma.emailMessage.findFirstOrThrow({
          where: { customerId: id },
        });
        expect(sent).toMatchObject({ kind: 'portal_access', content: null });
      });
    });

    it('does not tell who is a customer', async () => {
      const id = await company.workspace.customer();
      const known = await askLink(await customerEmail(id)).expect(204);
      const unknown = await askLink('nobody@example.com').expect(204);

      expect(known.body).toEqual(unknown.body);
      await askLink('nobody@example.com', 'unknown').expect(404);
    });

    it('is not sent to an address that only looks the same', async () => {
      const name = `a_b${unique()}`;
      const created = await company.admin
        .post('/customers', { name: 'Other', email: `${name}@example.com` })
        .expect(201);
      const { id } = created.body as { id: number };
      await askLink(`${name.replace('_', 'x')}@example.com`).expect(204);
      await askLink(`${name}@example.com`).expect(204);

      await waitFor(async () => expect(await linksOf(id)).toBe(1));
      await sleep(100);
      expect(await linksOf(id)).toBe(1);
    });

    it('cannot fill a mailbox', async () => {
      const id = await company.workspace.customer();
      const email = await customerEmail(id);
      await Promise.all([1, 2, 3, 4].map(() => askLink(email).expect(204)));
      await waitFor(async () => expect(await linksOf(id)).toBe(1));
      await sleep(200);

      expect(await linksOf(id)).toBe(1);
      await company.admin.post(`/customers/${id}/portal-access`).expect(429);
    });

    it('expires', async () => {
      const id = await company.workspace.customer();
      const res = await company.admin
        .post(`/customers/${id}/portal-access`)
        .expect(200);
      const token = (res.body as { url: string }).url.split('#')[1];
      await test.prisma.portalLink.updateMany({
        where: { customerId: id },
        data: { expiresAt: new Date(Date.now() - 1) },
      });

      await request(test.server)
        .post('/portal/session')
        .send({ token })
        .expect(400);
      await request(test.server)
        .post('/portal/session')
        .send({ token: { not: null } })
        .expect(400);
    });

    it('is only shown to the admin when no email can be sent', async () => {
      await verifyWithoutEmail(test.prisma, company.workspace.email);
      const id = await company.workspace.customer();
      process.env.EMAIL_MODE = 'file';
      const res = await company.admin
        .post(`/customers/${id}/portal-access`)
        .expect(200);

      expect(res.body).toEqual({
        recipient: await customerEmail(id),
        url: null,
      });
    });
  });

  describe('the session', () => {
    it('is asked for everywhere', async () => {
      const paths = ['/me', '/invoices', '/subscriptions', '/payments'];

      for (const path of paths) {
        await request(test.server).get(`/portal${path}`).expect(401);
        await request(test.server)
          .get(`/portal${path}`)
          .set('Cookie', `revenueops-portal=${'0'.repeat(64)}`)
          .expect(401);
        // An account of the dashboard is not a customer.
        await company.admin.get(`/portal${path}`).expect(401);
      }
    });

    it('does not open the dashboard', async () => {
      const portal = await signIn(await company.workspace.customer());

      for (const path of ['/customers', '/invoices', '/tenant-settings']) {
        await request(test.server)
          .get(path)
          .set('Cookie', portal.cookie)
          .expect(401);
      }
    });

    it('is refused to another site', async () => {
      const portal = await signIn(await company.workspace.customer());

      await portal
        .get('/me')
        .set('Origin', 'https://attacker.example')
        .expect(403);
      await portal
        .delete('/payment-method')
        .set('Origin', 'https://attacker.example')
        .expect(403);
    });

    it('ends when the customer signs out, here or everywhere', async () => {
      const id = await company.workspace.customer();
      const [first, second] = [await signIn(id), await again(id)];
      await first.delete('/session').expect(204);
      await first.get('/me').expect(401);
      await second.get('/me').expect(200);
      const third = await again(id);
      await third.delete('/sessions').expect(204);

      await second.get('/me').expect(401);
      await third.get('/me').expect(401);
    });

    it('expires', async () => {
      const id = await company.workspace.customer();
      const portal = await signIn(id);
      await test.prisma.portalSession.updateMany({
        where: { customerId: id },
        data: { expiresAt: new Date(Date.now() - 1) },
      });

      await portal.get('/me').expect(401);
    });

    it('ends at once when an admin removes the access', async () => {
      const id = await company.workspace.customer();
      const portal = await signIn(id);
      await company.admin.delete(`/customers/${id}/portal-access`).expect(204);
      await portal.get('/me').expect(401);
      await askLink(await customerEmail(id)).expect(204);
      await sleep(150);

      expect(await linksOf(id)).toBe(0);
      const access = await company.admin
        .get(`/customers/${id}/portal-access`)
        .expect(200);
      expect(access.body).toMatchObject({ isBlocked: true, sessions: [] });

      // Until an admin gives it back.
      await (await signIn(id)).get('/me').expect(200);
    });

    it('ends when the email of the customer changes', async () => {
      const id = await company.workspace.customer();
      const portal = await signIn(id);
      await company.admin
        .patch(`/customers/${id}`, { name: 'Same person' })
        .expect(200);
      await portal.get('/me').expect(200);
      await company.admin
        .patch(`/customers/${id}`, { email: `new_${unique()}@example.com` })
        .expect(200);

      await portal.get('/me').expect(401);
    });

    it('ends when the portal or the workspace is closed', async () => {
      const other = await TestWorkspace.create(test.server);
      const otherKey = await openPortal(other.admin);
      const id = await other.customer();
      const portal = await signIn(id, other);
      await openPortal(other.admin, { isPortalEnabled: false });
      await portal.get('/me').expect(401);
      await request(test.server)
        .get(`/portal/companies/${otherKey}`)
        .expect(404);
      await other.admin.post(`/customers/${id}/portal-access`).expect(409);

      // The address stays the same, not the sessions.
      expect(await openPortal(other.admin)).toBe(otherKey);
      await portal.get('/me').expect(401);
      await test.prisma.portalLink.deleteMany({ where: { customerId: id } });
      const back = await signIn(id, other);
      const { tenantId } = await test.prisma.customer.findUniqueOrThrow({
        where: { id },
      });
      await test.prisma.tenant.update({
        where: { id: tenantId },
        data: { closedAt: new Date() },
      });
      await back.get('/me').expect(401);
    });

    it('ends when the customer is anonymized, who leaves no trace', async () => {
      const id = await company.workspace.customer();
      const email = await customerEmail(id);
      const portal = await signIn(id);
      const data = await company.admin
        .get(`/customers/${id}/personal-data`)
        .expect(200);
      expect(data.body).toMatchObject({
        portalSessions: [{}],
        emails: [{ kind: 'portal_access' }],
      });
      await company.admin
        .post(`/customers/${id}/anonymize`, { email })
        .expect(200);

      await portal.get('/me').expect(401);
      const traces = await test.prisma.emailMessage.count({
        where: { recipient: email },
      });
      expect(traces).toBe(0);
    });

    /** Another device, without waiting for the minute between two links. */
    async function again(id: number): Promise<PortalClient> {
      await test.prisma.portalLink.deleteMany({ where: { customerId: id } });
      return signIn(id);
    }
  });

  describe('what it shows', () => {
    it('is the customer, and what remains due', async () => {
      const invoice = await company.invoice();
      const portal = await signIn(invoice.customerId);
      const res = await portal.get('/me').expect(200);

      expect(res.headers['cache-control']).toBe('no-store');
      expect(res.body).toMatchObject({
        company: { key, name: 'Acme' },
        balances: [
          { currency: 'EUR', amount: 1000, overdueAmount: 0, invoices: 1 },
        ],
        payment: {
          isAvailable: true,
          isTestMode: true,
          autoPay: { isEnabled: false },
        },
      });
      expect(JSON.stringify(res.body)).not.toContain('tenantId');
    });

    it('has the invoices, credit notes, files, payments and refunds', async () => {
      const invoice = await company.invoice();
      const portal = await signIn(invoice.customerId);
      await company.workspace.pay(invoice).expect(201);
      const note = await company.admin
        .post(`/invoices/${invoice.id}/credit-notes`, { reason: 'Secret' })
        .expect(201);
      await company.admin
        .post(`/invoices/${invoice.id}/refunds`, {
          amount: 1000,
          refundedAt: new Date().toISOString(),
          reason: 'Internal reason',
        })
        .expect(201);
      const list = await portal.get('/invoices').expect(200);
      const details = await portal.get(`/invoices/${invoice.id}`).expect(200);
      const movements = await portal.get('/payments').expect(200);

      expect(list.body).toMatchObject({
        total: 1,
        data: [{ id: invoice.id, amountDue: 1000 }],
      });
      expect(details.body).toMatchObject({
        amountCredited: 1000,
        canPay: false,
        lines: [{ amount: 1000, quantity: 1 }],
        creditNotes: [{ amount: 1000 }],
      });
      expect((movements.body as Page<object>).data).toMatchObject([
        { kind: 'REFUND', amount: 1000, status: 'SUCCESS' },
        { kind: 'PAYMENT', amount: 1000, status: 'SUCCESS' },
      ]);
      // What the company writes for itself stays with it.
      expect(JSON.stringify([movements.body, details.body])).not.toMatch(
        /reason|reference/i,
      );
      const { id: creditNoteId } = note.body as { id: number };

      for (const path of ['', `/credit-notes/${creditNoteId}`]) {
        const pdf = await portal
          .get(`/invoices/${invoice.id}${path}/pdf`)
          .expect(200);
        expect(pdf.headers['content-type']).toBe('application/pdf');
      }
    });

    it('tells where to send a transfer when nothing can be paid online', async () => {
      const own = await TestWorkspace.create(test.server);
      await chooseVat(own, { iban: 'FR7630006000011234567890189', bic: '' });
      await openPortal(own.admin);
      const subscription = await own.subscribe(await own.plan());
      const [invoice] = await own.invoices(subscription.id);
      const portal = await signIn(subscription.customerId, own);

      expect(
        (await portal.get(`/invoices/${invoice.id}`).expect(200)).body,
      ).toMatchObject({
        canPay: false,
        bankAccount: { iban: 'FR7630006000011234567890189', bic: null },
      });
    });

    it('never has what belongs to somebody else', async () => {
      const neighbor = await company.invoice();
      const other = await test.connected();
      const stranger = await other.invoice();
      const portal = await signIn(await company.workspace.customer());

      for (const { id, customerId } of [neighbor, stranger]) {
        const subscription = await test.prisma.subscription.findFirstOrThrow({
          where: { customerId },
        });
        const creditNote = await (id === neighbor.id ? company : other).admin
          .post(`/invoices/${id}/credit-notes`, {
            reason: 'Partial',
            amount: 100,
          })
          .expect((res) => expect([201, 400]).toContain(res.status));
        const noteId = (creditNote.body as { id?: number }).id ?? 1;

        await portal.get(`/invoices/${id}`).expect(404);
        await portal.get(`/invoices/${id}/pdf`).expect(404);
        await portal
          .get(`/invoices/${id}/credit-notes/${noteId}/pdf`)
          .expect(404);
        await portal
          .post(`/invoices/${id}/checkout`, { savesMethod: false })
          .expect(404);
        await portal
          .post(`/subscriptions/${subscription.id}/cancel`)
          .expect(404);
        await portal
          .post(`/subscriptions/${subscription.id}/undo-cancellation`)
          .expect(404);
      }

      for (const path of ['/invoices', '/payments']) {
        const res = await portal.get(path).expect(200);
        expect(res.body).toMatchObject({ data: [], total: 0 });
      }

      expect((await portal.get('/subscriptions').expect(200)).body).toEqual([]);
    });
  });

  describe('what the customer can do', () => {
    it('is to correct their address, not their legal identity', async () => {
      const id = await company.workspace.customer();
      const portal = await signIn(id);
      const res = await portal
        .patch('/me', {
          addressLine1: '2 rue Neuve',
          city: 'Lyon',
          locale: 'en',
        })
        .expect(200);
      expect((res.body as Overview).customer).toMatchObject({
        addressLine1: '2 rue Neuve',
        locale: 'en',
      });

      for (const body of [
        { email: 'other@example.com' },
        { siren: '303265045' },
        { vatTreatment: 'EXEMPT' },
        { tenantId: 1 },
      ]) {
        await portal.patch('/me', body).expect(400);
      }

      const log = await test.prisma.auditLog.findFirstOrThrow({
        where: { entityType: 'customer', entityId: id },
        orderBy: { id: 'desc' },
      });
      expect(log).toMatchObject({
        action: 'customer.updated',
        actorUserId: null,
        metadata: { by: 'customer', changedFields: expect.any(Array) as [] },
      });
    });

    it('is to pay an invoice, and come back to it', async () => {
      const invoice = await company.invoice();
      const portal = await signIn(invoice.customerId);
      const res = await portal
        .post(`/invoices/${invoice.id}/checkout`, { savesMethod: true })
        .expect(200);
      const sessionId = (res.body as { url: string }).url.split('/').pop()!;
      expect(test.stripe.get(sessionId).success_url).toMatch(
        new RegExp(`/portal/${key}/invoices/${invoice.id}\\?result=`),
      );
      await test.stripe.pay(sessionId);

      // Even before the event.
      const paid = await portal.get(`/invoices/${invoice.id}`).expect(200);
      expect(paid.body).toMatchObject({ status: 'PAID', remainingAmount: 0 });
      expect((await overview(portal)).payment.autoPay).toMatchObject({
        isEnabled: true,
        method: 'visa 4242',
      });
      await test.deliverAll();
      await portal
        .post(`/invoices/${invoice.id}/checkout`, { savesMethod: false })
        .expect(409);
    });

    it('is to give, replace and remove a payment method', async () => {
      const id = await company.workspace.customer();
      const portal = await signIn(id);
      const start = async () => {
        const res = await portal.post('/payment-method').expect(200);
        return (res.body as { url: string }).url.split('/').pop()!;
      };
      const method = async () => (await overview(portal)).payment.autoPay;
      const abandoned = await start();
      const session = await start();
      const [call] = test.stripe.callsTo('POST', 'checkout/sessions').slice(-1);
      expect(call).toMatchObject({
        account: company.stripeAccountId,
        body: { mode: 'setup', currency: 'eur' },
      });

      // Only the last page counts.
      await test.stripe.pay(abandoned, 'sepa_debit');
      await test.deliverAll();
      expect(await method()).toMatchObject({ isEnabled: false });
      await test.stripe.pay(session);
      const events = test.stripe.events.splice(0);
      expect(await method()).toMatchObject({ method: 'visa 4242' });

      // An event that comes late does not undo what the customer chose since.
      await portal.delete('/payment-method').expect(204);

      for (const event of [...events, ...events]) {
        await test.deliver(event).expect(200);
      }

      expect(await method()).toMatchObject({ isEnabled: false, method: null });
      await test.stripe.pay(await start(), 'sepa_debit');
      await test.deliverAll();
      expect(await method()).toMatchObject({ method: 'SEPA 3000' });
      const accepted = await test.prisma.auditLog.count({
        where: { action: 'customer.auto_pay_accepted', entityId: id },
      });
      expect(accepted).toBe(2);
    });

    it('is not to give a method to a company that takes none', async () => {
      const other = await TestWorkspace.create(test.server);
      await openPortal(other.admin);
      const portal = await signIn(await other.customer(), other);

      expect((await overview(portal)).payment).toMatchObject({
        isAvailable: false,
      });
      await portal.post('/payment-method').expect(409);
    });

    it('is to end a subscription and change their mind', async () => {
      const { customerId } = await company.invoice();
      const portal = await signIn(customerId);
      const find = async () =>
        (
          (await portal.get('/subscriptions').expect(200))
            .body as Subscription[]
        )[0];
      const { id, ...before } = await find();
      expect(before).toMatchObject({ canCancel: true });
      await portal.post(`/subscriptions/${id}/cancel`).expect(204);
      await portal.post(`/subscriptions/${id}/cancel`).expect(204);
      expect(await find()).toMatchObject({
        status: 'ACTIVE',
        cancelAtPeriodEnd: true,
        canCancel: false,
        canUndoCancellation: true,
      });
      const actions = await company.admin
        .get('/revenue-actions?type=CUSTOMER_CANCELLATION')
        .expect(200);
      expect((actions.body as Page<object>).data).toContainEqual(
        expect.objectContaining({ entityId: id }),
      );

      await portal.post(`/subscriptions/${id}/undo-cancellation`).expect(204);
      expect(await find()).toMatchObject({ cancelAtPeriodEnd: false });

      // What the company decided is not for the customer to change.
      await company.admin.patch(`/subscriptions/${id}/cancel`, {}).expect(200);
      await portal.post(`/subscriptions/${id}/cancel`).expect(204);
      expect(await find()).toMatchObject({ canUndoCancellation: false });
      await portal.post(`/subscriptions/${id}/undo-cancellation`).expect(409);
    });

    it('is not to end a subscription when the company does not allow it', async () => {
      const other = await TestWorkspace.create(test.server);
      await openPortal(other.admin);
      const { customerId, id } = await other.subscribe(await other.plan());
      const portal = await signIn(customerId, other);
      const res = await portal.get('/subscriptions').expect(200);

      expect(res.body).toMatchObject([{ id, canCancel: false }]);
      await portal.post(`/subscriptions/${id}/cancel`).expect(403);
      await portal.post(`/subscriptions/${id}/undo-cancellation`).expect(403);
    });
  });

  it('is managed by the admins only', async () => {
    const id = await company.workspace.customer();
    const { email } = await company.workspace.addMember('USER');
    const member = await company.workspace.loginAs(email);

    await member.get(`/customers/${id}/portal-access`).expect(200);
    await member.post(`/customers/${id}/portal-access`).expect(403);
    await member.delete(`/customers/${id}/portal-access`).expect(403);
  });

  it('limits the links that one address asks for', async () => {
    const disabled = process.env.AUTH_THROTTLE_DISABLED;
    process.env.AUTH_THROTTLE_DISABLED = 'false';

    try {
      const statuses: number[] = [];

      for (let i = 0; i < 6; i += 1) {
        statuses.push((await askLink(`nobody${i}@example.com`)).status);
      }

      expect(statuses).toEqual([204, 204, 204, 204, 204, 429]);
    } finally {
      process.env.AUTH_THROTTLE_DISABLED = disabled;
    }
  });
});
