import { validateCronExpression } from 'cron';

type EmailMode = 'noop' | 'resend';

const DEV_JWT_SECRET = 'dev-secret';
const DEFAULT_BILLING_JOBS_CRON = '0 2 * * *';
const TRUE_VALUES = ['1', 'true', 'yes', 'on'];

export function validateRuntimeEnv(): void {
  const emailMode = getEmailMode();
  getBillingJobsCron();
  getTrustedProxyHops();

  if (process.env.NODE_ENV !== 'production') {
    return;
  }

  requireEnv('DATABASE_URL');
  requireEnv('CORS_ORIGIN');
  validateProductionJwtSecret();

  if (emailMode === 'resend') {
    requireEnv('RESEND_API_KEY');
    requireEnv('EMAIL_FROM');
  }
}

export function getEmailMode(): EmailMode {
  const mode = process.env.EMAIL_MODE?.trim().toLowerCase() || 'noop';

  if (mode !== 'noop' && mode !== 'resend') {
    throw new Error('EMAIL_MODE must be either "noop" or "resend".');
  }

  return mode;
}

/** Cron expression of the billing jobs, or null when scheduling is disabled. */
export function getBillingJobsCron(): string | null {
  const enabled = process.env.BILLING_JOBS_ENABLED?.trim().toLowerCase() ?? '';

  if (!TRUE_VALUES.includes(enabled)) {
    return null;
  }

  const expression =
    process.env.BILLING_JOBS_CRON?.trim() || DEFAULT_BILLING_JOBS_CRON;

  if (!validateCronExpression(expression).valid) {
    throw new Error('BILLING_JOBS_CRON must be a valid cron expression.');
  }

  return expression;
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
