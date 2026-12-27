import { createHash } from 'node:crypto';
import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { z } from 'zod';
import { errorMessage } from '../common/error.util';
import { EInvoicingConfig, getEInvoicingConfig } from '../config/env';
import type { Processing } from './cii';

export type PlatformCredentials = {
  clientId: string;
  clientSecret: string;
  organizationId: string | null;
};

export type OutgoingFlow = {
  trackingId: string;
  name: string;
  syntax: 'CII' | 'CDAR';
  processing: Processing;
  content: Uint8Array;
};

const FlowSchema = z.object({
  flowId: z.string().min(1).max(64),
  trackingId: z.string().nullish(),
  flowType: z.string(),
  updatedAt: z.coerce.date(),
  acknowledgement: z.object({
    status: z.enum(['Pending', 'Ok', 'Error']),
    details: z
      .array(
        z.object({
          level: z.string(),
          reasonCode: z.string(),
          reasonMessage: z.string().nullish(),
        }),
      )
      .nullish(),
  }),
});
const SearchSchema = z.object({
  results: z.array(FlowSchema),
  nextCursor: z.string().nullish(),
});
const SubmittedSchema = z.object({ flowId: z.string().min(1).max(64) });
const TokenSchema = z.object({
  access_token: z.string().min(1),
  expires_in: z.coerce.number().positive().default(300),
});
const ErrorSchema = z.object({
  errorCode: z.string(),
  errorMessage: z.string().nullish(),
});

/** What a file of the platform is about. */
export const FLOW_TYPES = {
  DOCUMENT: 'CustomerInvoice',
  LIFECYCLE: 'CustomerInvoiceLC',
} as const;

export type PlatformFlow = z.infer<typeof FlowSchema>;
export type FlowPage = z.infer<typeof SearchSchema>;

/**
 * - `refused`: the platform does not want this file, and never will
 * - `unauthorized`: the credentials of the company are not accepted
 * - `unavailable`: nobody knows, so it is asked again later
 */
export class PlatformError extends Error {
  constructor(
    readonly kind: 'refused' | 'unauthorized' | 'unavailable',
    message: string,
  ) {
    super(message);
  }
}

const TIMEOUT_MS = 20_000;
const MAX_ANSWER_BYTES = 5 * 1024 * 1024;
const PAGE_SIZE = 100;
/** A token is renewed a little before its end. */
const TOKEN_MARGIN_MS = 30_000;

/**
 * An approved platform, through the standard API of the French reform (AFNOR
 * XP Z12-013, "Flow Service" 1.4). Changing platform changes the settings, not
 * the code. Only a platform with this API can be connected.
 */
@Injectable()
export class PlatformClient {
  private readonly logger = new Logger(PlatformClient.name);
  private readonly config = getEInvoicingConfig();
  private readonly tokens = new Map<
    string,
    { value: string; expiresAt: number }
  >();

  get settings(): EInvoicingConfig | null {
    return this.config;
  }

  get connection(): EInvoicingConfig {
    if (!this.config) {
      throw new NotFoundException('Electronic invoicing is not available');
    }

    return this.config;
  }

  /** Throws unless the platform accepts these credentials. */
  async check(credentials: PlatformCredentials): Promise<void> {
    this.tokens.delete(tokenKey(credentials));
    await this.search(credentials, { updatedAfter: new Date() });
  }

  async submit(
    credentials: PlatformCredentials,
    flow: OutgoingFlow,
  ): Promise<string> {
    const form = new FormData();
    form.append(
      'flowInfo',
      new Blob(
        [
          JSON.stringify({
            trackingId: flow.trackingId,
            name: flow.name,
            flowSyntax: flow.syntax,
            // The profile of an invoice, which a status message has not.
            ...(flow.syntax === 'CII' && { flowProfile: 'CIUS' }),
            processingRule: flow.processing === 'B2B' ? 'B2B' : 'B2BInt',
            sha256: createHash('sha256').update(flow.content).digest('hex'),
          }),
        ],
        { type: 'application/json' },
      ),
    );
    form.append(
      'file',
      new Blob([new Uint8Array(flow.content)], { type: 'application/xml' }),
      flow.name,
    );
    const { flowId } = await this.request(credentials, SubmittedSchema, {
      method: 'POST',
      path: '/v1/flows',
      body: form,
    });

    return flowId;
  }

  /** A file whose sending got no answer. */
  async findByTrackingId(
    credentials: PlatformCredentials,
    {
      trackingId,
      flowType,
    }: Pick<PlatformFlow, 'flowType'> & { trackingId: string },
  ): Promise<PlatformFlow | null> {
    const { results } = await this.search(credentials, { trackingId });

    return (
      results.find(
        (flow) => flow.trackingId === trackingId && flow.flowType === flowType,
      ) ?? null
    );
  }

  async search(
    credentials: PlatformCredentials,
    where: { updatedAfter?: Date; trackingId?: string },
    cursor?: string,
  ): Promise<FlowPage> {
    return this.request(credentials, SearchSchema, {
      method: 'POST',
      path: '/v1/flows/search',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        limit: PAGE_SIZE,
        ...(cursor && { cursor }),
        where: {
          ...(where.trackingId && { trackingId: where.trackingId }),
          ...(where.updatedAfter && {
            updatedAfter: where.updatedAfter.toISOString(),
          }),
          flowType: Object.values(FLOW_TYPES),
        },
      }),
    });
  }

  async download(
    credentials: PlatformCredentials,
    flowId: string,
  ): Promise<string> {
    return this.request(credentials, null, {
      method: 'GET',
      path: `/v1/flows/${encodeURIComponent(flowId)}?docType=Original`,
    });
  }

  private async request<T>(
    credentials: PlatformCredentials,
    schema: z.ZodType<T>,
    options: RequestOptions,
  ): Promise<T>;
  private async request(
    credentials: PlatformCredentials,
    schema: null,
    options: RequestOptions,
  ): Promise<string>;
  private async request<T>(
    credentials: PlatformCredentials,
    schema: z.ZodType<T> | null,
    { path, headers, ...init }: RequestOptions,
  ): Promise<T | string> {
    const token = await this.getToken(credentials);
    const text = await this.fetch(
      init.method + ' ' + path.split('?')[0],
      `${this.connection.apiUrl}${path}`,
      {
        ...init,
        headers: {
          ...headers,
          authorization: `Bearer ${token}`,
          ...(credentials.organizationId && {
            'organization-id': credentials.organizationId,
          }),
        },
      },
    ).catch((error: unknown) => {
      if (error instanceof PlatformError && error.kind === 'unauthorized') {
        this.tokens.delete(tokenKey(credentials));
      }

      throw error;
    });

    return schema ? parse(schema, text) : text;
  }

  private async getToken(credentials: PlatformCredentials): Promise<string> {
    const key = tokenKey(credentials);
    const known = this.tokens.get(key);

    if (known && known.expiresAt > Date.now()) {
      return known.value;
    }

    const text = await this.fetch('token', this.connection.tokenUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'client_credentials',
        client_id: credentials.clientId,
        client_secret: credentials.clientSecret,
      }).toString(),
    }).catch((error: unknown) => {
      // Servers answer 400 as well as 401 to a wrong secret.
      throw error instanceof PlatformError && error.kind === 'refused'
        ? new PlatformError('unauthorized', error.message)
        : error;
    });
    const { access_token, expires_in } = parse(TokenSchema, text);
    this.tokens.set(key, {
      value: access_token,
      expiresAt: Date.now() + expires_in * 1000 - TOKEN_MARGIN_MS,
    });

    return access_token;
  }

  private async fetch(
    operation: string,
    url: string,
    init: RequestInit,
  ): Promise<string> {
    let response: Response;
    let text: string;

    try {
      response = await fetch(url, {
        ...init,
        redirect: 'error',
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      text = await readText(response);
    } catch (error: unknown) {
      this.logger.warn(`${operation} failed: ${errorMessage(error)}`);
      throw new PlatformError('unavailable', 'The platform does not answer');
    }

    if (response.ok) {
      return text;
    }

    const reason = describeError(response.status, text);
    this.logger.warn(`${operation} answered ${reason}`);
    throw new PlatformError(kindOf(response.status), reason);
  }
}

type RequestOptions = {
  method: 'GET' | 'POST';
  path: string;
  headers?: Record<string, string>;
  body?: string | FormData;
};

function kindOf(status: number): PlatformError['kind'] {
  if (status === 401 || status === 403) {
    return 'unauthorized';
  }

  return status >= 500 || status === 408 || status === 429
    ? 'unavailable'
    : 'refused';
}

function describeError(status: number, text: string): string {
  try {
    const { errorCode, errorMessage } = ErrorSchema.parse(JSON.parse(text));
    return `${errorCode}${errorMessage ? `: ${errorMessage}` : ''}`.slice(
      0,
      500,
    );
  } catch {
    return `HTTP ${status}`;
  }
}

function parse<T>(schema: z.ZodType<T>, text: string): T {
  try {
    return schema.parse(JSON.parse(text));
  } catch {
    // Not what the standard says: maybe a page of a proxy.
    throw new PlatformError('unavailable', 'The platform answered nonsense');
  }
}

async function readText(response: Response): Promise<string> {
  const chunks: Uint8Array[] = [];
  let size = 0;

  for await (const chunk of response.body ?? []) {
    const bytes = chunk as Uint8Array;
    size += bytes.length;

    if (size > MAX_ANSWER_BYTES) {
      throw new Error('The answer is too large');
    }

    chunks.push(bytes);
  }

  return Buffer.concat(chunks).toString('utf8');
}

function tokenKey({ clientId, clientSecret }: PlatformCredentials): string {
  return createHash('sha256')
    .update(JSON.stringify([clientId, clientSecret]))
    .digest('hex');
}
