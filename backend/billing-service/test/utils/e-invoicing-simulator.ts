import { createHash, randomUUID } from 'node:crypto';
import {
  createServer,
  IncomingMessage,
  Server,
  ServerResponse,
} from 'node:http';
import type { AddressInfo } from 'node:net';

type FlowType = 'CustomerInvoice' | 'CustomerInvoiceLC';

export type SimulatedFlow = {
  flowId: string;
  clientId: string;
  trackingId?: string;
  name: string;
  flowType: FlowType;
  flowDirection: 'In' | 'Out';
  processingRule: string;
  content: string;
  updatedAt: Date;
  acknowledgement: {
    status: 'Pending' | 'Ok' | 'Error';
    details?: { level: string; reasonCode: string; reasonMessage?: string }[];
  };
};

/** How the next sending goes wrong. */
type Fault = 'down' | 'lost-answer' | 'refused' | 'unauthorized';

type Search = {
  cursor?: string;
  where: { updatedAfter?: string; trackingId?: string; flowType?: string[] };
};

/** Small, so that the tests read several pages. */
const PAGE_SIZE = 2;

/**
 * NOT a real platform. It answers like the "Flow Service" of AFNOR XP Z12-013
 * for the tests, and proves nothing about any approved platform.
 */
export class EInvoicingSimulator {
  readonly flows: SimulatedFlow[] = [];
  /** Accepts everything at once, like the test environment of a platform. */
  isGenerous = true;
  readonly clients = new Map([['client-id', 'client-secret']]);
  searches = 0;
  private faults: Fault[] = [];
  private server?: Server;
  private readonly tokens = new Map<string, string>();

  get url(): string {
    const { port } = this.server!.address() as AddressInfo;
    return `http://127.0.0.1:${port}`;
  }

  async start(port = 0): Promise<this> {
    this.server = createServer((request, response) => {
      this.handle(request, response).catch((error: unknown) => {
        reply(response, 500, { errorCode: 'BUG', errorMessage: String(error) });
      });
    });
    await new Promise<void>((resolve) =>
      this.server!.listen(port, '127.0.0.1', resolve),
    );

    return this;
  }

  async stop(): Promise<void> {
    this.server?.closeAllConnections();
    await new Promise((resolve) => this.server?.close(resolve));
  }

  failNext(...faults: Fault[]): void {
    this.faults.push(...faults);
  }

  /** The files that a company sent, without the statuses it received. */
  sentBy(clientId: string, type: FlowType = 'CustomerInvoice') {
    return this.flows.filter(
      (flow) =>
        flow.clientId === clientId &&
        flow.flowDirection === 'Out' &&
        flow.flowType === type,
    );
  }

  acknowledge(
    flow: SimulatedFlow,
    acknowledgement: SimulatedFlow['acknowledgement'],
  ): void {
    flow.acknowledgement = acknowledgement;
    flow.updatedAt = new Date();
  }

  /** Says what became of an invoice, as the platform of the customer would. */
  report(
    clientId: string,
    number: string,
    code: number,
    {
      reason,
      typeCode = '380',
      siren = '303265045',
      at = new Date(),
      content,
    }: {
      reason?: { code: string; text: string };
      typeCode?: string;
      siren?: string;
      at?: Date;
      content?: string;
    } = {},
  ): SimulatedFlow {
    const flow: SimulatedFlow = {
      flowId: randomUUID(),
      clientId,
      name: `${number}-${code}.xml`,
      flowType: 'CustomerInvoiceLC',
      flowDirection: 'In',
      processingRule: 'B2B',
      content:
        content ?? statusMessage(number, code, typeCode, siren, at, reason),
      updatedAt: new Date(),
      acknowledgement: { status: 'Ok' },
    };
    this.flows.push(flow);

    return flow;
  }

  private async handle(
    request: IncomingMessage,
    response: ServerResponse,
  ): Promise<void> {
    const url = new URL(request.url ?? '/', this.url);
    const body = await readBody(request);

    if (url.pathname === '/token') {
      return this.giveToken(new URLSearchParams(body.toString()), response);
    }

    // Not in the standard: to play the customer by hand.
    if (request.method === 'POST' && url.pathname === '/report') {
      const reason = url.searchParams.get('reason');
      this.report(
        url.searchParams.get('client') ?? 'client-id',
        url.searchParams.get('number') ?? '',
        Number(url.searchParams.get('code')),
        reason ? { reason: { code: reason, text: reason } } : {},
      );
      return reply(response, 200, {});
    }

    const clientId = this.tokens.get(
      (request.headers.authorization ?? '').replace('Bearer ', ''),
    );

    if (!clientId) {
      return reply(response, 401, { errorCode: 'UNAUTHORIZED' });
    }

    if (request.method === 'POST' && url.pathname === '/flow/v1/flows') {
      return this.receive(clientId, request, body, response);
    }

    if (request.method === 'POST' && url.pathname === '/flow/v1/flows/search') {
      return this.search(
        clientId,
        JSON.parse(body.toString()) as Search,
        response,
      );
    }

    const flow = this.flows.find(
      ({ flowId, clientId: owner }) =>
        url.pathname === `/flow/v1/flows/${flowId}` && owner === clientId,
    );

    if (!flow) {
      return reply(response, 404, { errorCode: 'NOT_FOUND' });
    }

    response.writeHead(200, { 'content-type': 'application/xml' });
    response.end(flow.content);
  }

  private giveToken(body: URLSearchParams, response: ServerResponse): void {
    const clientId = body.get('client_id') ?? '';

    if (
      body.get('grant_type') !== 'client_credentials' ||
      !clientId ||
      this.clients.get(clientId) !== body.get('client_secret')
    ) {
      return reply(response, 400, { errorCode: 'invalid_client' });
    }

    const token = randomUUID();
    this.tokens.set(token, clientId);
    reply(response, 200, { access_token: token, expires_in: 3600 });
  }

  private async receive(
    clientId: string,
    request: IncomingMessage,
    body: Buffer,
    response: ServerResponse,
  ): Promise<void> {
    const fault = this.faults.shift();

    if (fault === 'down') {
      return reply(response, 503, { errorCode: 'UNAVAILABLE' });
    }

    if (fault === 'unauthorized') {
      return reply(response, 401, { errorCode: 'UNAUTHORIZED' });
    }

    const form = await new Response(new Uint8Array(body), {
      headers: { 'content-type': request.headers['content-type'] ?? '' },
    }).formData();
    const info = JSON.parse(await textOf(form.get('flowInfo'))) as {
      trackingId: string;
      name: string;
      flowSyntax: 'CII' | 'CDAR';
      processingRule: string;
      sha256: string;
    };
    const content = await textOf(form.get('file'));

    if (
      fault === 'refused' ||
      createHash('sha256').update(content).digest('hex') !== info.sha256
    ) {
      return reply(response, 400, {
        errorCode: 'INVALID_FLOW',
        errorMessage: 'This file is not accepted',
      });
    }

    const flow: SimulatedFlow = {
      flowId: randomUUID(),
      clientId,
      trackingId: info.trackingId,
      name: info.name,
      flowType:
        info.flowSyntax === 'CII' ? 'CustomerInvoice' : 'CustomerInvoiceLC',
      flowDirection: 'Out',
      processingRule: info.processingRule,
      content,
      updatedAt: new Date(),
      acknowledgement: { status: this.isGenerous ? 'Ok' : 'Pending' },
    };
    this.flows.push(flow);

    if (this.isGenerous && info.flowSyntax === 'CII') {
      this.report(clientId, valueOf(content, 'ExchangedDocument', 'ID'), 200, {
        typeCode: valueOf(content, 'ExchangedDocument', 'TypeCode'),
      });
    }

    if (fault === 'lost-answer') {
      response.destroy();
      return;
    }

    reply(response, 202, { flowId: flow.flowId, submittedAt: flow.updatedAt });
  }

  private search(
    clientId: string,
    { cursor, where }: Search,
    response: ServerResponse,
  ): void {
    this.searches += 1;
    const found = this.flows.filter(
      (flow) =>
        flow.clientId === clientId &&
        (!where.trackingId || flow.trackingId === where.trackingId) &&
        (!where.flowType || where.flowType.includes(flow.flowType)) &&
        (!where.updatedAfter || flow.updatedAt > new Date(where.updatedAfter)),
    );
    const start = Number(cursor ?? 0);
    const end = start + PAGE_SIZE;

    reply(response, 200, {
      results: found.slice(start, end).map((flow) => ({
        flowId: flow.flowId,
        trackingId: flow.trackingId,
        name: flow.name,
        flowType: flow.flowType,
        flowDirection: flow.flowDirection,
        processingRule: flow.processingRule,
        updatedAt: flow.updatedAt,
        acknowledgement: flow.acknowledgement,
      })),
      ...(end < found.length && { nextCursor: String(end) }),
    });
  }
}

function statusMessage(
  number: string,
  code: number,
  typeCode: string,
  siren: string,
  at: Date,
  reason?: { code: string; text: string },
): string {
  const time = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Europe/Paris',
    dateStyle: 'short',
    timeStyle: 'medium',
  })
    .format(at)
    .replace(/\D/g, '');
  const status = reason
    ? `<ram:SpecifiedDocumentStatus><ram:ReasonCode>${reason.code}</ram:ReasonCode><ram:Reason>${reason.text}</ram:Reason></ram:SpecifiedDocumentStatus>`
    : '';

  return `<?xml version="1.0" encoding="UTF-8"?>
<rsm:CrossDomainAcknowledgementAndResponse xmlns:rsm="urn:un:unece:uncefact:data:standard:CrossDomainAcknowledgementAndResponse:100" xmlns:ram="urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:100" xmlns:udt="urn:un:unece:uncefact:data:standard:UnqualifiedDataType:100"><rsm:AcknowledgementDocument><ram:TypeCode>23</ram:TypeCode><ram:IssueDateTime><udt:DateTimeString format="204">${time}</udt:DateTimeString></ram:IssueDateTime><ram:ReferenceReferencedDocument><ram:IssuerAssignedID>${number}</ram:IssuerAssignedID><ram:TypeCode>${typeCode}</ram:TypeCode><ram:ProcessConditionCode>${code}</ram:ProcessConditionCode><ram:IssuerTradeParty><ram:GlobalID schemeID="0002">${siren}</ram:GlobalID></ram:IssuerTradeParty>${status}</ram:ReferenceReferencedDocument></rsm:AcknowledgementDocument></rsm:CrossDomainAcknowledgementAndResponse>`;
}

function valueOf(xml: string, parent: string, name: string): string {
  const inside = xml.slice(xml.indexOf(`<rsm:${parent}>`));
  return new RegExp(`<ram:${name}>([^<]*)`).exec(inside)?.[1] ?? '';
}

async function textOf(part: FormDataEntryValue | null): Promise<string> {
  return typeof part === 'string' ? part : ((await part?.text()) ?? '');
}

async function readBody(request: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = [];

  for await (const chunk of request) {
    chunks.push(chunk as Buffer);
  }

  return Buffer.concat(chunks);
}

function reply(response: ServerResponse, status: number, body: object): void {
  response.writeHead(status, { 'content-type': 'application/json' });
  response.end(JSON.stringify(body));
}
