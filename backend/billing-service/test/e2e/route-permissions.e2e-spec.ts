import { INestApplication, RequestMethod } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { ModulesContainer, Reflector } from '@nestjs/core';
import { Server } from 'http';

import { IS_PUBLIC_KEY } from '../../src/auth/public.decorator';
import { STAFF_ONLY_KEY } from '../../src/auth/access.decorators';
import {
  Permission,
  PERMISSIONS,
  ROLE_PERMISSIONS,
} from '../../src/auth/permissions';
import { PERMISSION_KEY } from '../../src/auth/requires.decorator';
import { PrismaService } from '../../src/prisma.service';
import { createE2eApp } from '../utils/e2e-app';
import { PASSWORD, TestWorkspace } from '../utils/e2e-billing';
import { E2EClient } from '../utils/e2e-client';
import { uniqueEmail, verifyWithoutEmail } from '../utils/e2e-signup';

type Route = {
  name: string;
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  path: string;
  isPublic: boolean;
  permission: Permission | null;
  isStaffOnly: boolean;
};

/** What any member may change: only their own account. */
const OPEN_TO_MEMBERS = [
  'PATCH /account',
  'POST /account/password',
  'POST /account/email',
  'POST /account/email/verification',
  'DELETE /account/sessions/others',
  'DELETE /account/sessions/:id',
  'POST /account/two-factor/setup',
  'POST /account/two-factor/confirm',
  'POST /account/two-factor/recovery-codes',
  'POST /account/two-factor/disable',
  'POST /account/workspaces',
  'POST /account/workspaces/:id/open',
  'POST /account/invitations/accept',
];

/** What answers without signing in. */
const PUBLIC_ROUTES = [
  'GET /healthz',
  'GET /readyz',
  'POST /auth/login',
  'POST /auth/login/second-factor',
  'POST /auth/signup',
  'POST /auth/refresh',
  'POST /auth/logout',
  'POST /auth/forgot-password',
  'POST /auth/reset-password',
  'POST /auth/verify-email',
  'POST /auth/invitations/preview',
  'POST /auth/invitations/accept',
  // With the secret token of the invoice in the body.
  'POST /public/invoice',
  'POST /public/invoice/pdf',
  'POST /public/invoice/checkout',
  'POST /public/invoice/stop-auto-pay',
  // The portal of the customers, before they open it.
  'GET /portal/companies/:key',
  'POST /portal/links',
  'POST /portal/session',
  'DELETE /portal/session',
  // With the session of a customer: see customer-portal.e2e-spec.ts.
  'GET /portal/me',
  'PATCH /portal/me',
  'DELETE /portal/sessions',
  'POST /portal/payment-method',
  'DELETE /portal/payment-method',
  'GET /portal/subscriptions',
  'POST /portal/subscriptions/:id/cancel',
  'POST /portal/subscriptions/:id/undo-cancellation',
  'GET /portal/invoices',
  'GET /portal/invoices/:id',
  'GET /portal/invoices/:id/pdf',
  'GET /portal/invoices/:id/credit-notes/:creditNoteId/pdf',
  'POST /portal/invoices/:id/checkout',
  'GET /portal/payments',
  // With the signature of Stripe.
  'POST /stripe/webhook',
  'POST /stripe/platform-webhook',
  // The prices.
  'GET /public/offers',
];

function findRoutes(app: INestApplication): Route[] {
  const reflector = app.get(Reflector);
  const routes: Route[] = [];

  for (const { controllers } of app.get(ModulesContainer).values()) {
    for (const { metatype } of controllers.values()) {
      const controller = metatype as unknown as {
        prototype: Record<string, () => unknown>;
      } & (new () => unknown);
      const base = Reflect.getMetadata(PATH_METADATA, controller) as string;

      for (const key of Object.getOwnPropertyNames(controller.prototype)) {
        if (key === 'constructor') {
          continue;
        }

        const handler = controller.prototype[key];
        const path = Reflect.getMetadata(PATH_METADATA, handler) as
          string | undefined;

        if (path === undefined) {
          continue;
        }

        const method = RequestMethod[
          Reflect.getMetadata(METHOD_METADATA, handler) as number
        ] as Route['method'];
        const fullPath =
          `/${base}/${path}`.replace(/\/+/g, '/').replace(/(.)\/$/, '$1') ||
          '/';
        routes.push({
          name: `${method} ${fullPath}`,
          method,
          path: fullPath,
          isPublic:
            reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
              handler,
              controller,
            ]) ?? false,
          permission:
            reflector.getAllAndOverride<Permission>(PERMISSION_KEY, [
              handler,
              controller,
            ]) ?? null,
          isStaffOnly:
            reflector.getAllAndOverride<boolean>(STAFF_ONLY_KEY, [
              handler,
              controller,
            ]) ?? false,
        });
      }
    }
  }

  return routes;
}

/**
 * On every route, so that a route added later cannot forget its permissions or
 * the isolation between companies.
 */
describe('Route permissions e2e', () => {
  let app: INestApplication;
  let routes: Route[];
  let owner: TestWorkspace;
  let stranger: TestWorkspace;

  beforeAll(async () => {
    let server: Server;
    ({ app, server } = await createE2eApp());
    routes = findRoutes(app);
    owner = await TestWorkspace.create(server);
    stranger = await TestWorkspace.create(server);
    const prisma = app.get(PrismaService);
    await verifyWithoutEmail(prisma, owner.email);
    await verifyWithoutEmail(prisma, stranger.email);
  });

  afterAll(async () => {
    await app.close();
  });

  it('finds the routes', () => {
    expect(routes.length).toBeGreaterThan(60);
  });

  it('has no unexpected public route', () => {
    const names = routes
      .filter((each) => each.isPublic)
      .map(({ name }) => name);

    expect(names.sort()).toEqual([...PUBLIC_ROUTES].sort());
  });

  it('asks a permission for every change, except on one’s own account', () => {
    const open = routes
      .filter(
        ({ isPublic, isStaffOnly, method, permission }) =>
          !isPublic && !isStaffOnly && method !== 'GET' && !permission,
      )
      .map(({ name }) => name);

    expect(open.sort()).toEqual([...OPEN_TO_MEMBERS].sort());
  });

  /** Written here in full: a change of the rights of a role is a decision. */
  it('gives each role its permissions', () => {
    expect(ROLE_PERMISSIONS).toEqual({
      ADMIN: PERMISSIONS,
      BILLING: [
        'customers.manage',
        'customers.contact',
        'catalog.manage',
        'subscriptions.manage',
        'invoices.manage',
        'payments.manage',
        'reports.read',
        'data.export',
      ],
      ACCOUNTANT: ['reports.read', 'accounting.manage', 'data.export'],
      SUPPORT: ['customers.manage', 'customers.contact'],
      USER: ['reports.read'],
    });
  });

  it.each(['BILLING', 'ACCOUNTANT', 'SUPPORT', 'USER'] as const)(
    'refuses to %s every route that its permissions do not open',
    async (role) => {
      const { email } = await owner.addMember(role);
      const member = await owner.loginAs(email);
      const refused = routes.filter(
        ({ permission }) =>
          permission && !ROLE_PERMISSIONS[role].includes(permission),
      );

      expect(refused.length).toBeGreaterThan(15);

      const answers: Record<string, number> = {};

      for (const { method, name, path } of refused) {
        answers[name] = await statusOf(
          member,
          method,
          path.replace(/:\w+/g, '1'),
        );
      }

      expect(
        Object.entries(answers).filter(([, status]) => status !== 403),
      ).toEqual([]);
    },
  );

  it('reserves the internal administration to the staff', async () => {
    const platform = routes.filter(({ path }) => path.startsWith('/platform'));

    expect(platform.length).toBeGreaterThan(10);

    for (const { method, path, isStaffOnly } of platform) {
      const url = path.replace(/:\w+/, '1');
      expect({ path, isStaffOnly }).toEqual({ path, isStaffOnly: true });
      expect(await statusOf(owner.admin, method, url)).toBe(403);
    }
  });

  it('answers 404 to another company on every route with an id', async () => {
    const productId = await owner.product();
    const planId = await owner.plan({ productId });
    const subscription = await owner.subscribe(planId);
    const [invoice] = await owner.invoices(subscription.id);
    const payment = await owner.pay(invoice).expect(201);
    const creditNote = await owner.admin
      .post(`/invoices/${invoice.id}/credit-notes`, { reason: 'Reason' })
      .expect(201);
    const member = await owner.addMember('USER');
    const invitation = await owner.admin
      .post('/team/invitations', {
        email: uniqueEmail('isolation'),
        role: 'USER',
      })
      .expect(201);
    const run = await owner.admin
      .post('/admin/jobs/mark-overdue-invoices')
      .expect(201);
    const sessions = await owner.admin.get('/account/sessions').expect(200);
    const day = new Date().toISOString().slice(0, 10);
    const accountingExport = await owner.admin
      .post('/accounting/exports', { from: day, to: day, format: 'CSV' })
      .expect(201);
    const draftBody = {
      customerId: subscription.customerId,
      lines: [],
      serviceStart: day,
      dueOn: day,
    };
    const draft = await owner.admin
      .post('/invoice-drafts', draftBody)
      .expect(201);
    const idOf = (body: unknown) => (body as { id: number }).id;
    const ids: Record<string, number> = {
      '/customers': subscription.customerId,
      '/products': productId,
      '/plans': planId,
      '/subscriptions': subscription.id,
      '/invoices': invoice.id,
      '/invoice-drafts': idOf(draft.body),
      '/e-invoicing/invoices': invoice.id,
      '/e-invoicing/credit-notes': idOf(creditNote.body),
      '/payments': idOf(payment.body),
      '/team/members': member.id,
      '/team/invitations': idOf(invitation.body),
      '/admin/jobs/runs': idOf(run.body),
      '/accounting/exports': idOf(accountingExport.body),
      '/account/sessions': idOf((sessions.body as unknown[])[0]),
      '/account/workspaces': subscription.tenantId,
    };
    // Valid bodies: a refusal must come from the isolation.
    const effectiveAt = new Date().toISOString();
    const change = { effectiveAt, confirmation: 'none' };
    const bodies: Record<string, unknown> = {
      'PUT /invoice-drafts/:id': { ...draftBody, version: 1 },
      'POST /invoice-drafts/:id/issue': { version: 1 },
      'PATCH /subscriptions/:id/suspend': change,
      'PATCH /subscriptions/:id/resume': change,
      'POST /subscriptions/:id/changes': {
        when: 'NOW',
        quantity: 2,
        confirmation: 'none',
      },
      'PUT /subscriptions/:id/discount': { rate: 1000 },
      'PATCH /invoices/:id/regularization': {
        resolution: 'KEPT_DUE',
        note: 'Note',
      },
      'POST /invoices/:id/credit-notes': { reason: 'Reason' },
      'POST /invoices/:id/refunds': {
        amount: 1,
        refundedAt: effectiveAt,
        reason: 'Reason',
      },
      'POST /invoices/:id/online-refunds': {
        amount: 1,
        paymentId: 1,
        reason: 'Reason',
      },
      'PATCH /invoices/:id/refunds/:refundId/cancel': { reason: 'Reason' },
      'PATCH /payments/:id/cancel': { reason: 'Reason' },
      'PATCH /customers/:id': { name: 'Stolen' },
      'POST /customers/:id/anonymize': { email: 'a@example.com' },
      'PATCH /products/:id': { name: 'Stolen' },
      'PATCH /plans/:id': { name: 'Stolen' },
      'PATCH /payments/:id': { status: 'FAILED' },
      'PATCH /team/members/:id/role': { role: 'ADMIN' },
      'POST /team/members/:id/ownership': { currentPassword: PASSWORD },
    };
    const results: Record<string, number> = {};

    for (const { name, method, path, isPublic, isStaffOnly } of routes) {
      if (isPublic || isStaffOnly || !path.includes(':')) {
        continue;
      }

      const [prefix] = path.split('/:');

      // Named by its kind, not by an id: each company has its own. See
      // email-wordings.e2e-spec.ts.
      if (prefix === '/email-wordings') {
        continue;
      }

      const query = path.endsWith('-preview')
        ? `?effectiveAt=${effectiveAt}`
        : path.endsWith('/changes/preview')
          ? '?when=NOW&quantity=2'
          : name === 'DELETE /invoice-drafts/:id'
            ? '?version=1'
            : '';
      const url =
        path.replace(/:\w+/, String(ids[prefix])).replace(/:\w+/, '1') + query;
      results[name] = await statusOf(stranger.admin, method, url, bodies[name]);
    }

    const leaks = Object.entries(results).filter(
      ([, status]) => status !== 404,
    );
    expect(leaks).toEqual([]);
    expect(Object.keys(results).length).toBeGreaterThan(20);

    // And the owner still has everything.
    for (const prefix of ['/customers', '/plans', '/subscriptions']) {
      await owner.admin.get(`${prefix}/${ids[prefix]}`).expect(200);
    }
  });
});

async function statusOf(
  client: E2EClient,
  method: Route['method'],
  url: string,
  body?: unknown,
): Promise<number> {
  const res = await {
    GET: () => client.get(url),
    POST: () => client.post(url, body),
    PUT: () => client.put(url, body),
    PATCH: () => client.patch(url, body),
    DELETE: () => client.delete(url),
  }[method]();

  return res.status;
}
