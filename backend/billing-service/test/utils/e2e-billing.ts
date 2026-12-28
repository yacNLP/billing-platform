import type { Role } from '@prisma/client';
import type { Server } from 'http';
import request from 'supertest';
import { E2EClient } from './e2e-client';
import { ADDRESS, completeSettings } from './e2e-legal';
import { TERMS_VERSION } from '../../src/terms/terms';

export const PASSWORD = 'password123';
export const DAY_MS = 24 * 60 * 60 * 1000;

type Created = { id: number };

export interface TestSubscription extends Created {
  tenantId: number;
  customerId: number;
  status: 'ACTIVE' | 'CANCELED' | 'EXPIRED' | 'PAST_DUE' | 'SUSPENDED';
  amountSnapshot: number;
  currentPeriodStart: string;
  currentPeriodEnd: string;
  trialEnd: string | null;
  endedAt: string | null;
  isReplaced: boolean;
  productId: number;
}

export interface TestInvoice extends Created {
  customerId: number;
  status: 'ISSUED' | 'PAID' | 'VOID' | 'OVERDUE';
  invoiceNumber: string;
  amountDue: number;
  amountPaid: number;
  periodStart: string;
  periodEnd: string;
  issuedAt: string;
  dueAt: string;
}

let uniqueCounter = 0;

export function unique(): string {
  uniqueCounter += 1;
  return `${process.pid}${Date.now()}${uniqueCounter}`;
}

/** A brand new workspace, so that tests do not depend on shared data. */
export class TestWorkspace {
  private constructor(
    readonly admin: E2EClient,
    readonly email: string,
    private readonly server: Server,
  ) {}

  static async create(server: Server): Promise<TestWorkspace> {
    const email = `owner_${unique()}@example.com`;
    await request(server)
      .post('/auth/signup')
      .send({
        companyName: `Workspace ${unique()}`,
        email,
        password: PASSWORD,
        acceptedTerms: TERMS_VERSION,
      })
      .expect(201);

    const admin = new E2EClient(server);
    await admin.login({ email, password: PASSWORD });
    // No VAT, so that an invoice has the amount of its plan.
    await completeSettings(admin);

    return new TestWorkspace(admin, email, server);
  }

  async customer(): Promise<number> {
    return this.createdId('/customers', {
      name: 'Customer',
      email: `customer_${unique()}@example.com`,
      ...ADDRESS,
    });
  }

  async product(): Promise<number> {
    return this.createdId('/products', { name: `Product ${unique()}` });
  }

  async plan(overrides: Record<string, unknown> = {}): Promise<number> {
    return this.createdId('/plans', {
      code: `PLAN_${unique()}`,
      name: 'Plan',
      amount: 1000,
      currency: 'EUR',
      interval: 'MONTH',
      intervalCount: 1,
      trialDays: 0,
      productId: await this.product(),
      ...overrides,
    });
  }

  async subscribe(
    planId: number,
    overrides: Record<string, unknown> = {},
  ): Promise<TestSubscription> {
    const res = await this.admin
      .post('/subscriptions', {
        customerId: await this.customer(),
        planId,
        ...overrides,
      })
      .expect(201);

    return res.body as TestSubscription;
  }

  async subscription(id: number): Promise<TestSubscription> {
    const res = await this.admin.get(`/subscriptions/${id}`).expect(200);
    return res.body as TestSubscription;
  }

  /** Oldest period first. */
  async invoices(subscriptionId: number): Promise<TestInvoice[]> {
    const res = await this.admin
      .get(`/invoices?subscriptionId=${subscriptionId}&pageSize=100`)
      .expect(200);

    return (res.body as { data: TestInvoice[] }).data.sort((a, b) =>
      a.periodStart.localeCompare(b.periodStart),
    );
  }

  pay(invoice: TestInvoice) {
    return this.admin.post('/payments', {
      invoiceId: invoice.id,
      status: 'SUCCESS',
      amount: invoice.amountDue,
      currency: 'EUR',
      paidAt: new Date().toISOString(),
    });
  }

  async runJob(job: string): Promise<{ updated: number }> {
    const res = await this.admin.post(`/admin/jobs/${job}`).expect(201);
    return res.body as { updated: number };
  }

  /** Bills several missed periods, after a dry run as an admin has to do. */
  async catchUp(): Promise<{ updated: number }> {
    const preview = await this.admin
      .get('/admin/jobs/renew-due-subscriptions/preview')
      .expect(200);
    const res = await this.admin
      .post('/admin/jobs/renew-due-subscriptions', {
        catchUpConfirmation: (preview.body as { confirmation: string })
          .confirmation,
      })
      .expect(201);

    return res.body as { updated: number };
  }

  /** A plan of the same product: subscribing to it replaces the subscription. */
  async planToReplace(subscriptionId: number): Promise<number> {
    const { productId } = await this.subscription(subscriptionId);
    return this.plan({ productId });
  }

  async replacementConfirmation(subscriptionId: number): Promise<string> {
    const { customerId, productId } = await this.subscription(subscriptionId);
    const res = await this.admin
      .get(
        `/subscriptions/replacement-preview?customerId=${customerId}&productId=${productId}`,
      )
      .expect(200);

    return (res.body as { confirmation: string }).confirmation;
  }

  async addMember(
    role: Role,
    extraPermissions: string[] = [],
  ): Promise<Created & { email: string }> {
    const email = `member_${unique()}@example.com`;
    const id = await this.createdId('/team/members', {
      email,
      password: PASSWORD,
      role,
      extraPermissions,
    });

    return { id, email };
  }

  async loginAs(email: string): Promise<E2EClient> {
    const client = new E2EClient(this.server);
    await client.login({ email, password: PASSWORD });

    return client;
  }

  private async createdId(url: string, body: unknown): Promise<number> {
    const res = await this.admin.post(url, body).expect(201);
    return (res.body as Created).id;
  }
}
