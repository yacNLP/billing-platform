import { validateCronExpression } from 'cron';

type EmailMode = 'noop' | 'file' | 'resend';

const DEV_JWT_SECRET = 'dev-secret';
const DEFAULT_BILLING_JOBS_CRON = '0 2 * * *';
const TRUE_VALUES = ['1', 'true', 'yes', 'on'];

export function validateRuntimeEnv(): void {
  const emailMode = getEmailMode();
  getBillingJobsCron();
  getTrustedProxyHops();
  getStripeConfig();
  getEInvoicingConfig();
  getTwoFactorKey();

  if (process.env.NODE_ENV !== 'production') {
    return;
  }

  requireEnv('DATABASE_URL');
  requireEnv('CORS_ORIGIN');
  validateProductionJwtSecret();

  if (emailMode === 'file') {
    throw new Error('EMAIL_MODE=file is for development only.');
  }

  if (emailMode === 'resend') {
    requireEnv('FRONTEND_URL');
    requireEnv('RESEND_API_KEY');
    requireEnv('EMAIL_FROM');
  }
}

export function getEmailMode(): EmailMode {
  const mode = process.env.EMAIL_MODE?.trim().toLowerCase() || 'noop';

  if (mode !== 'noop' && mode !== 'file' && mode !== 'resend') {
    throw new Error('EMAIL_MODE must be "noop", "file" or "resend".');
  }

  return mode;
}

/** False when nothing is sent: links must reach people another way. */
export function areEmailsEnabled(): boolean {
  return getEmailMode() !== 'noop';
}

/** Where EMAIL_MODE=file writes the emails. */
export function getEmailFileDirectory(): string {
  return process.env.EMAIL_FILE_DIRECTORY?.trim() || 'tmp/emails';
}

/** The dashboard, for the links of the emails. */
export function getFrontendUrl(): string {
  return (process.env.FRONTEND_URL?.trim() || 'http://localhost:3001').replace(
    /\/+$/,
    '',
  );
}

/** Cron expression of the billing jobs, or null when scheduling is disabled. */
export function getBillingJobsCron(): string | null {
  if (!isTrue(process.env.BILLING_JOBS_ENABLED)) {
    return null;
  }

  const expression =
    process.env.BILLING_JOBS_CRON?.trim() || DEFAULT_BILLING_JOBS_CRON;

  if (!validateCronExpression(expression).valid) {
    throw new Error('BILLING_JOBS_CRON must be a valid cron expression.');
  }

  return expression;
}

export type StripeConfig = {
  secretKey: string;
  webhookSecret: string;
  /** Of the events about the sale of RevenueOps itself. Without it, no sale. */
  platformWebhookSecret?: string;
  isLive: boolean;
  /** Another server than Stripe, for the tests only. */
  apiUrl?: URL;
};

/** Null when the online payments are off. */
export function getStripeConfig(): StripeConfig | null {
  const secretKey = process.env.STRIPE_SECRET_KEY?.trim();

  if (!secretKey) {
    return null;
  }

  const mode = /^(?:sk|rk)_(test|live)_/.exec(secretKey)?.[1];

  if (!mode) {
    throw new Error('STRIPE_SECRET_KEY must be a secret key of Stripe.');
  }

  // Real money needs a second, explicit decision.
  if (mode === 'live' && !isTrue(process.env.STRIPE_LIVE_MODE_ENABLED)) {
    throw new Error(
      'A live STRIPE_SECRET_KEY needs STRIPE_LIVE_MODE_ENABLED=true.',
    );
  }

  const apiUrl = process.env.STRIPE_API_URL?.trim();

  if (apiUrl && (process.env.NODE_ENV === 'production' || mode === 'live')) {
    throw new Error('STRIPE_API_URL is for development only.');
  }

  return {
    secretKey,
    webhookSecret: requireEnv('STRIPE_WEBHOOK_SECRET'),
    platformWebhookSecret:
      process.env.STRIPE_PLATFORM_WEBHOOK_SECRET?.trim() || undefined,
    isLive: mode === 'live',
    apiUrl: apiUrl ? new URL(apiUrl) : undefined,
  };
}

export type EInvoicingConfig = {
  /** Shown to the companies. */
  platformName: string;
  /** Of the "Flow Service" of the standard AFNOR XP Z12-013. */
  apiUrl: string;
  tokenUrl: string;
  /** Encrypts the credentials of the companies. */
  secretKey: Buffer;
  /** False with the test environment of the platform. */
  isLive: boolean;
};

/** Null when no approved platform is connected. */
export function getEInvoicingConfig(): EInvoicingConfig | null {
  const apiUrl = process.env.EINVOICING_API_URL?.trim();

  if (!apiUrl) {
    return null;
  }

  const tokenUrl = requireEnv('EINVOICING_TOKEN_URL');
  const secretKey = readSecretKey('EINVOICING_SECRET_KEY');

  for (const url of [apiUrl, tokenUrl]) {
    const { protocol } = new URL(url);

    if (
      protocol !== 'https:' &&
      (protocol !== 'http:' || process.env.NODE_ENV === 'production')
    ) {
      throw new Error('The addresses of EINVOICING must use https.');
    }
  }

  return {
    platformName: requireEnv('EINVOICING_PLATFORM_NAME'),
    apiUrl: apiUrl.replace(/\/+$/, ''),
    tokenUrl,
    secretKey,
    isLive: isTrue(process.env.EINVOICING_LIVE_MODE_ENABLED),
  };
}

/** Null when this server does not offer two-factor authentication. */
export function getTwoFactorKey(): Buffer | null {
  return process.env.TWO_FACTOR_SECRET_KEY?.trim()
    ? readSecretKey('TWO_FACTOR_SECRET_KEY')
    : null;
}

function readSecretKey(name: string): Buffer {
  const key = Buffer.from(requireEnv(name), 'base64');

  if (key.length !== 32) {
    throw new Error(`${name} must be 32 bytes in base64.`);
  }

  return key;
}

/**
 * Number of reverse proxies in front of the API. Rate limiting is per client IP,
 * and without this every client shares the IP of the proxy.
 */
export function getTrustedProxyHops(): number {
  const hops = Number(process.env.TRUST_PROXY_HOPS?.trim() || 0);

  if (!Number.isInteger(hops) || hops < 0) {
    throw new Error('TRUST_PROXY_HOPS must be a non-negative integer.');
  }

  return hops;
}

/** The dashboards allowed to call the API from a browser. */
export function getCorsOrigins(): string[] {
  const configuredOrigins = process.env.CORS_ORIGIN;

  if (!configuredOrigins) {
    return ['http://localhost:3001', 'http://localhost:3000'];
  }

  return configuredOrigins
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
}

function isTrue(value: string | undefined): boolean {
  return TRUE_VALUES.includes(value?.trim().toLowerCase() ?? '');
}

function requireEnv(name: string): string {
  const value = process.env[name]?.trim();

  if (!value) {
    throw new Error(`${name} must be configured.`);
  }

  return value;
}

function validateProductionJwtSecret(): void {
  const secret = requireEnv('JWT_SECRET');

  if (secret === DEV_JWT_SECRET) {
    throw new Error(
      'JWT_SECRET must be configured with a strong non-dev value in production.',
    );
  }
}
