/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-return */
import { randomUUID } from 'node:crypto';
import {
  createServer,
  IncomingMessage,
  Server,
  ServerResponse,
} from 'node:http';
import type { AddressInfo } from 'node:net';
import { parse } from 'qs';
import Stripe from 'stripe';

type Item = Record<string, any> & { id: string };
type Kind =
  | 'account'
  | 'customer'
  | 'dispute'
  | 'payment_intent'
  | 'price'
  | 'refund'
  | 'session'
  | 'setup_intent'
  | 'subscription';
export type PayMethod = 'card' | 'sepa_debit' | 'wallet';
type Call = {
  method: string;
  path: string;
  account?: string;
  idempotencyKey?: string;
  body: Record<string, any>;
};

/**
 * NOT Stripe: a small imitation of the part of its API that RevenueOps uses, in
 * memory, for the tests. It proves how RevenueOps behaves, never that the real
 * integration works: only a test account of Stripe can.
 */
export class StripeSimulator {
  readonly webhookSecret = 'whsec_simulator';
  /** Of the account of RevenueOps, which sells itself. */
  readonly platformWebhookSecret = 'whsec_platform_simulator';
  readonly calls: Call[] = [];
  /** Events in the order of Stripe. The test chooses when they are delivered. */
  readonly events: Record<string, any>[] = [];
  /** Decline code of the next automatic charge, or a longer wait. */
  nextCharge?: 'processing' | 'network_error' | (string & {});
  /** Answers to refuse, by "METHOD path". */
  readonly failures = new Map<string, 'refuse' | 'lose_answer'>();
  /** Status of the next refund: a bank can take several days. */
  nextRefund?: 'pending' | (string & {});
  /** Runs once a request is done, for what happens before its answer arrives. */
  beforeAnswer?: (call: Call) => Promise<void>;
  url = '';
  /** For the browser tests, where nobody else delivers the events. */
  webhookUrl?: string;

  private readonly items = new Map<
    string,
    { kind: Kind; owner?: string; item: Item }
  >();
  private readonly replies = new Map<string, unknown>();
  private readonly server: Server = createServer((request, response) => {
    void this.serve(request, response);
  });

  async start(port = 0): Promise<this> {
    await new Promise<void>((resolve) =>
      this.server.listen(port, '127.0.0.1', resolve),
    );
    this.url = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
    return this;
  }

  async stop(): Promise<void> {
    this.server.closeAllConnections();
    await new Promise((resolve) => this.server.close(resolve));
  }

  get(id: string): Item {
    const found = this.items.get(id);

    if (!found) {
      throw new Error(`The simulator has no ${id}`);
    }

    return found.item;
  }

  sessionOf(reference: string): Item {
    return this.itemsOf('session').find(
      ({ client_reference_id }) => client_reference_id === reference,
    )!;
  }

  callsTo(method: string, path: string): Call[] {
    return this.calls.filter(
      (call) => call.method === method && call.path === path,
    );
  }

  /** The company fills in its account. */
  async activateAccount(id: string): Promise<void> {
    Object.assign(this.get(id), {
      charges_enabled: true,
      payouts_enabled: true,
      details_submitted: true,
    });
    await this.emit('account.updated', id);
  }

  /** The customer pays on the page of Stripe. */
  async pay(sessionId: string, method: PayMethod = 'card'): Promise<Item> {
    const session = this.get(sessionId);

    if (session.status !== 'open') {
      throw new Error(`This session is ${session.status}`);
    }

    if (session.mode === 'subscription') {
      return this.subscribe(session);
    }

    if (session.mode === 'setup') {
      return this.giveMethod(session, method);
    }

    const intent = this.intentOf(session);
    this.setMethod(intent, method);
    session.status = 'complete';

    if (method === 'sepa_debit') {
      intent.status = 'processing';
      await this.emit('payment_intent.processing', intent.id);
      await this.emit('checkout.session.completed', sessionId);
    } else {
      await this.succeed(intent.id);
      session.payment_status = 'paid';
      await this.emit('checkout.session.completed', sessionId);
    }

    return intent;
  }

  /** What RevenueOps sells, prepared in its Stripe dashboard. */
  addPrice(
    unit_amount: number,
    { id = newId('price'), interval = 'month', ...other }: Partial<Item> = {},
  ): Item {
    return this.add('price', undefined, {
      id,
      object: 'price',
      active: true,
      currency: 'eur',
      unit_amount,
      recurring: { interval, interval_count: 1, usage_type: 'licensed' },
      ...other,
    });
  }

  subscriptionsOf(customer: string): Item[] {
    return this.itemsOf('subscription').filter(
      (item) => item.customer === customer,
    );
  }

  /** What happens to a subscription, in the portal or with time. */
  async updateSubscription(id: string, change: object): Promise<void> {
    const subscription = this.get(id);
    Object.assign(subscription, change);
    await this.emit(
      subscription.status === 'canceled'
        ? 'customer.subscription.deleted'
        : 'customer.subscription.updated',
      id,
    );
  }

  /** A card is refused on the page: the customer can try another one. */
  async refuse(sessionId: string, code = 'insufficient_funds'): Promise<Item> {
    const intent = this.intentOf(this.get(sessionId));
    this.setMethod(intent, 'card');
    this.decline(intent, code);
    await this.emit('payment_intent.payment_failed', intent.id);
    return intent;
  }

  async expire(sessionId: string): Promise<void> {
    this.get(sessionId).status = 'expired';
    await this.emit('checkout.session.expired', sessionId);
  }

  async succeed(intentId: string): Promise<void> {
    const intent = this.get(intentId);
    const charge = this.add('payment_intent', this.ownerOf(intentId), {
      id: newId('ch'),
      object: 'charge',
      created: now(),
      amount: intent.amount,
      balance_transaction: {
        id: newId('txn'),
        object: 'balance_transaction',
        currency: intent.currency,
        fee: Math.round(intent.amount * 0.015) + 25,
      },
    });
    Object.assign(intent, {
      status: 'succeeded',
      amount_received: intent.amount,
      last_payment_error: null,
      latest_charge: charge,
    });
    await this.emit('payment_intent.succeeded', intentId);
  }

  /** The bank refuses a direct debit, days later. */
  async bounce(intentId: string, code = 'insufficient_funds'): Promise<void> {
    this.decline(this.get(intentId), code);
    await this.emit('payment_intent.payment_failed', intentId);
  }

  /** Made by the company in its Stripe dashboard. */
  async refundInDashboard(intentId: string, amount: number): Promise<Item> {
    const refund = this.createRefund(this.ownerOf(intentId), {
      payment_intent: intentId,
      amount,
    });
    await this.emit('refund.created', refund.id);
    return refund;
  }

  async updateRefund(refundId: string, status: string): Promise<void> {
    this.get(refundId).status = status;
    await this.emit(
      status === 'failed' ? 'refund.failed' : 'refund.updated',
      refundId,
    );
  }

  async dispute(intentId: string): Promise<Item> {
    const intent = this.get(intentId);
    const dispute = this.add('dispute', this.ownerOf(intentId), {
      id: newId('dp'),
      object: 'dispute',
      amount: intent.amount,
      currency: intent.currency,
      created: now(),
      payment_intent: intentId,
      reason: 'fraudulent',
      status: 'needs_response',
      evidence_details: { due_by: now() + 7 * 86_400 },
    });
    await this.emit('charge.dispute.created', dispute.id);
    return dispute;
  }

  async updateDispute(disputeId: string, status: string): Promise<void> {
    this.get(disputeId).status = status;
    await this.emit(
      status === 'won' || status === 'lost'
        ? 'charge.dispute.closed'
        : 'charge.dispute.updated',
      disputeId,
    );
  }

  async emit(type: string, itemId: string): Promise<Record<string, any>> {
    const item = this.get(itemId);
    const isAccount = this.items.get(itemId)!.kind === 'account';
    const event = {
      id: newId('evt'),
      object: 'event',
      // Without an account, it is about RevenueOps itself.
      account: isAccount ? itemId : this.ownerOf(itemId),
      created: now(),
      livemode: false,
      type,
      // What Stripe sends is the state when the event happened.
      data: { object: structuredClone(item) },
    };
    this.events.push(event);

    if (this.webhookUrl) {
      const { body, signature } = this.signFor(event);
      const path = event.account ? 'webhook' : 'platform-webhook';
      await fetch(this.webhookUrl.replace(/webhook$/, path), {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'stripe-signature': signature,
        },
        body,
      }).catch(() => undefined);
    }

    return event;
  }

  /** With the secret of the endpoint that Stripe would choose. */
  signFor(event: { account?: string }) {
    return this.sign(
      event,
      event.account ? this.webhookSecret : this.platformWebhookSecret,
    );
  }

  sign(
    event: object,
    secret = this.webhookSecret,
  ): { body: string; signature: string } {
    const body = JSON.stringify(event);
    return {
      body,
      signature: Stripe.webhooks.generateTestHeaderString({
        payload: body,
        secret,
      }),
    };
  }

  private async serve(
    request: IncomingMessage,
    response: ServerResponse,
  ): Promise<void> {
    const url = new URL(request.url ?? '/', 'http://simulator');

    if (url.pathname.startsWith('/page/')) {
      await this.servePage(url, response);
      return;
    }

    // What a browser asks by itself, such as an icon.
    if (!url.pathname.startsWith('/v1/')) {
      send(response, 404, {});
      return;
    }

    const chunks: Buffer[] = [];

    for await (const chunk of request) {
      chunks.push(chunk as Buffer);
    }

    const call: Call = {
      method: request.method ?? 'GET',
      path: url.pathname.replace('/v1/', ''),
      account: request.headers['stripe-account'] as string | undefined,
      idempotencyKey: request.headers['idempotency-key'] as string | undefined,
      body: parse(Buffer.concat(chunks).toString() || url.search.slice(1), {
        depth: 10,
      }),
    };
    this.calls.push(call);
    const operation = `${call.method} ${call.path}`;
    const failure = this.failures.get(operation);

    if (failure === 'refuse') {
      send(response, 400, errorBody('invalid_request_error', 'refused'));
      return;
    }

    const key =
      call.idempotencyKey &&
      `${call.account} ${operation} ${call.idempotencyKey}`;
    let status = 200;
    let reply = key ? this.replies.get(key) : undefined;

    if (!reply) {
      try {
        reply = structuredClone(this.answer(call));
      } catch (error: unknown) {
        if (!(error instanceof Refusal)) {
          throw error;
        }

        ({ body: reply, status } = error);
      }

      if (key && status === 200) {
        this.replies.set(key, reply);
      }
    }

    await this.beforeAnswer?.(call);

    if (failure === 'lose_answer') {
      request.socket.destroy();
      return;
    }

    send(response, status, reply);
  }

  private answer({ account, body, method, path }: Call): unknown {
    const [resource, id, action] = path.replace('checkout/', '').split('/');

    switch (
      `${method} ${resource}${id ? '/:id' : ''}${action ? `/${action}` : ''}`
    ) {
      case 'POST accounts':
        return this.add('account', undefined, {
          id: newId('acct'),
          object: 'account',
          charges_enabled: false,
          payouts_enabled: false,
          details_submitted: false,
          ...body,
        });
      case 'POST account_links':
        return {
          object: 'account_link',
          url: `${this.url}/page/onboarding/${body.account}?return=${encodeURIComponent(body.return_url)}`,
        };
      case 'POST customers':
        return this.add('customer', account, {
          id: newId('cus'),
          object: 'customer',
          ...body,
        });
      case 'DELETE customers/:id': {
        const customer = this.find(id, account);
        this.items.delete(id);
        return { id: customer.id, object: 'customer', deleted: true };
      }
      case 'POST sessions': {
        const sessionId = newId('cs_test');
        return this.add('session', account, {
          id: sessionId,
          object: 'checkout.session',
          mode: body.mode,
          client_reference_id: body.client_reference_id,
          customer: body.customer,
          status: 'open',
          payment_status: 'unpaid',
          payment_intent: null,
          success_url: body.success_url,
          cancel_url: body.cancel_url,
          url: `${this.url}/page/checkout/${sessionId}`,
          request: body,
        });
      }
      case 'POST sessions/:id/expire': {
        const session = this.find(id, account);

        if (session.status !== 'open') {
          throw refuse(`This session is ${session.status}`);
        }

        session.status = 'expired';
        return session;
      }
      case 'GET prices/:id':
        return this.find(id, undefined);
      case 'GET subscriptions':
        return list(this.subscriptionsOf(body.customer).reverse());
      case 'DELETE subscriptions/:id': {
        const subscription = this.find(id, account);
        subscription.status = 'canceled';
        return subscription;
      }
      case 'POST billing_portal/:id':
        return {
          object: 'billing_portal.session',
          url: `${this.url}/page/portal/${body.customer}?return=${encodeURIComponent(body.return_url)}`,
        };
      case 'POST payment_intents':
        return this.charge(account, body);
      case 'GET payment_intents':
        return list(
          [...this.items.values()]
            .filter(
              ({ item, owner }) =>
                owner === account && item.customer === body.customer,
            )
            .filter(({ item }) => item.object === 'payment_intent')
            .map(({ item }) => item),
        );
      case 'POST payment_intents/:id/cancel': {
        const intent = this.find(id, account);

        if (['succeeded', 'processing', 'canceled'].includes(intent.status)) {
          throw refuse(`This payment is ${intent.status}`);
        }

        intent.status = 'canceled';
        return intent;
      }
      case 'POST refunds':
        return this.createRefund(account, body);
      case 'GET refunds':
        return list(
          [...this.items.values()]
            .filter(
              ({ item, kind }) =>
                kind === 'refund' &&
                item.payment_intent === body.payment_intent,
            )
            .map(({ item }) => item),
        );
      case 'GET accounts/:id':
        return this.find(id, undefined);
      case 'GET payment_intents/:id':
      case 'GET sessions/:id':
      case 'GET disputes/:id':
        return this.find(id, account);
      default:
        throw new Error(`The simulator does not know ${method} ${path}`);
    }
  }

  /** An automatic charge, without the customer. */
  private charge(account: string | undefined, body: Record<string, any>): Item {
    const result = this.nextCharge;
    this.nextCharge = undefined;
    const intent = this.createIntent(account, {
      amount: Number(body.amount),
      currency: body.currency,
      customer: body.customer,
      metadata: body.metadata,
      payment_method: this.find(body.payment_method, account),
    });

    if (result === 'processing') {
      intent.status = 'processing';
      return intent;
    }

    if (result) {
      this.decline(intent, result);
      throw new Refusal(402, {
        error: {
          ...intent.last_payment_error,
          type: 'card_error',
          payment_intent: intent,
        },
      });
    }

    void this.succeed(intent.id);
    return intent;
  }

  /** Nothing is paid: the method is only kept for later. */
  private async giveMethod(session: Item, method: PayMethod): Promise<Item> {
    const owner = this.ownerOf(session.id);
    const intent = this.add('setup_intent', owner, {
      id: newId('seti'),
      object: 'setup_intent',
      status: 'succeeded',
      customer: session.customer,
      metadata: session.request.setup_intent_data.metadata,
      payment_method: null,
    });
    this.setMethod(intent, method);
    session.status = 'complete';
    session.setup_intent = intent;
    await this.emit('setup_intent.succeeded', intent.id);
    await this.emit('checkout.session.completed', session.id);
    return intent;
  }

  private async subscribe(session: Item): Promise<Item> {
    const [{ price }] = Object.values<any>(session.request.line_items);
    const { metadata, trial_end } = session.request.subscription_data;
    const subscription = this.add('subscription', undefined, {
      id: newId('sub'),
      object: 'subscription',
      created: now(),
      customer: session.customer,
      status: trial_end ? 'trialing' : 'active',
      trial_end: trial_end ? Number(trial_end) : null,
      cancel_at: null,
      cancel_at_period_end: false,
      metadata,
      items: list([
        {
          id: newId('si'),
          current_period_end: Number(trial_end ?? now() + 30 * 86_400),
          price: this.find(price, undefined),
        },
      ]),
    });
    session.status = 'complete';
    session.subscription = subscription.id;
    await this.emit('customer.subscription.created', subscription.id);
    await this.emit('checkout.session.completed', session.id);
    return subscription;
  }

  private itemsOf(kind: Kind): Item[] {
    return [...this.items.values()]
      .filter((each) => each.kind === kind)
      .map(({ item }) => item);
  }

  private createRefund(
    account: string | undefined,
    body: Record<string, any>,
  ): Item {
    const intent = this.find(body.payment_intent, account);
    const amount = Number(body.amount);
    const refunded = [...this.items.values()]
      .filter(
        ({ item, kind }) =>
          kind === 'refund' && item.payment_intent === intent.id,
      )
      .reduce(
        (sum, { item }) => sum + (item.status === 'failed' ? 0 : item.amount),
        0,
      );

    if (amount > intent.amount_received - refunded) {
      throw refuse(
        'This refund exceeds the payment',
        'charge_already_refunded',
      );
    }

    const status = this.nextRefund ?? 'succeeded';
    this.nextRefund = undefined;

    return this.add('refund', account, {
      id: newId('re'),
      object: 'refund',
      status,
      created: now(),
      metadata: {},
      ...body,
      amount,
    });
  }

  private intentOf(session: Item): Item {
    if (session.payment_intent) {
      return this.get(session.payment_intent);
    }

    const [{ price_data }] = Object.values<any>(session.request.line_items);
    const intent = this.createIntent(this.ownerOf(session.id), {
      amount: Number(price_data.unit_amount),
      currency: price_data.currency,
      customer: session.customer,
      metadata: session.request.payment_intent_data.metadata,
    });
    session.payment_intent = intent.id;
    return intent;
  }

  private createIntent(
    account: string | undefined,
    data: Record<string, any>,
  ): Item {
    return this.add('payment_intent', account, {
      id: newId('pi'),
      object: 'payment_intent',
      status: 'requires_payment_method',
      amount_received: 0,
      created: now(),
      last_payment_error: null,
      latest_charge: null,
      payment_method: null,
      ...data,
    });
  }

  private setMethod(intent: Item, type: PayMethod): void {
    intent.payment_method = this.add('customer', this.ownerOf(intent.id), {
      id: newId('pm'),
      object: 'payment_method',
      type,
      ...(type === 'card' && { card: { brand: 'visa', last4: '4242' } }),
      ...(type === 'sepa_debit' && { sepa_debit: { last4: '3000' } }),
    });
  }

  private decline(intent: Item, code: string): void {
    intent.status = 'requires_payment_method';
    intent.last_payment_error = {
      code: 'card_declined',
      decline_code: code,
      message: `Refused: ${code}`,
      type: 'card_error',
    };
  }

  private add(kind: Kind, owner: string | undefined, item: Item): Item {
    this.items.set(item.id, { kind, owner, item });
    return item;
  }

  private ownerOf(id: string): string | undefined {
    return this.items.get(id)?.owner;
  }

  /** As with Stripe, an account never sees the objects of another one. */
  private find(id: string, account: string | undefined): Item {
    const found = this.items.get(id);

    if (!found || found.owner !== account) {
      throw refuse(`No such object: ${id}`, 'resource_missing', 404);
    }

    return found.item;
  }

  /** The pages of Stripe, reduced to buttons, for the browser tests. */
  private async servePage(url: URL, response: ServerResponse): Promise<void> {
    const [, , page, id] = url.pathname.split('/');
    const action = url.searchParams.get('action');
    let target: string | undefined;

    if (page === 'onboarding' && action) {
      await this.activateAccount(id);
      target = url.searchParams.get('return') ?? '/';
    } else if (page === 'portal' && action) {
      const [subscription] = this.subscriptionsOf(id).reverse();
      const end = subscription?.items.data[0].current_period_end;
      const changes: Record<string, object> = {
        stop: { cancel_at_period_end: true, cancel_at: end },
        fail: { status: 'past_due' },
        end: { status: 'canceled' },
      };

      if (changes[action]) {
        await this.updateSubscription(subscription.id, changes[action]);
      }

      target = url.searchParams.get('return') ?? '/';
    } else if (page === 'checkout' && action === 'cancel') {
      target = this.get(id).cancel_url;
    } else if (page === 'checkout' && action === 'refuse') {
      await this.refuse(id);
    } else if (page === 'checkout' && action) {
      await this.pay(id, action as PayMethod);
      target = this.get(id).success_url;
    }

    if (target) {
      response.writeHead(303, { location: target }).end();
      return;
    }

    const actions: [string, string][] =
      page === 'onboarding'
        ? [['complete', 'Complete the account']]
        : page === 'portal'
          ? [
              ['stop', 'Cancel at the end of the period'],
              ['fail', 'Fail the next payment'],
              ['end', 'End now'],
              ['back', 'Go back'],
            ]
          : this.get(id).mode === 'setup'
            ? [
                ['card', 'Give a card'],
                ['cancel', 'Go back'],
              ]
            : [
                ['card', 'Pay by card'],
                ['sepa_debit', 'Pay by SEPA debit'],
                ['refuse', 'Pay with a refused card'],
                ['cancel', 'Go back'],
              ];
    const returnUrl = url.searchParams.get('return');
    const suffix = returnUrl ? `&return=${encodeURIComponent(returnUrl)}` : '';
    response
      .writeHead(200, { 'content-type': 'text/html' })
      .end(
        `<!doctype html><title>Stripe simulator</title><h1>Simulator, not Stripe</h1>${actions
          .map(
            ([name, label]) =>
              `<p><a href="?action=${name}${suffix}">${label}</a></p>`,
          )
          .join('')}`,
      );
  }
}

class Refusal extends Error {
  constructor(
    readonly status: number,
    readonly body: unknown,
  ) {
    super('refused');
  }
}

function refuse(message: string, code?: string, status = 400): Refusal {
  return new Refusal(status, errorBody('invalid_request_error', message, code));
}

function errorBody(type: string, message: string, code?: string) {
  return { error: { type, message, code } };
}

function list(data: Item[]) {
  return { object: 'list', data, has_more: false, url: '/' };
}

function send(response: ServerResponse, status: number, body: unknown): void {
  response
    .writeHead(status, { 'content-type': 'application/json' })
    .end(JSON.stringify(body));
}

function newId(prefix: string): string {
  return `${prefix}_${randomUUID().replaceAll('-', '')}`;
}

function now(): number {
  return Math.floor(Date.now() / 1000);
}
