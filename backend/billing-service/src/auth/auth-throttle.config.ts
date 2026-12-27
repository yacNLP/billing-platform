/** Requests allowed in a number of seconds, unless the environment says otherwise. */
const THROTTLES = {
  LOGIN: { limit: 5, ttlSeconds: 60 },
  SIGNUP: { limit: 3, ttlSeconds: 300 },
  PASSWORD_RESET: { limit: 5, ttlSeconds: 300 },
  // The people of one office share an address, and each tab refreshes.
  REFRESH: { limit: 120, ttlSeconds: 60 },
  LINK: { limit: 20, ttlSeconds: 300 },
  // The public page of an invoice, which waits for the payment to arrive.
  INVOICE_PAGE: { limit: 60, ttlSeconds: 60 },
  // Each page of the customer portal makes a few requests.
  PORTAL: { limit: 240, ttlSeconds: 60 },
  OFFERS: { limit: 60, ttlSeconds: 60 },
  // All the requests of a signed in user.
  USER: { limit: 600, ttlSeconds: 60 },
} as const;

export type ThrottleName = keyof typeof THROTTLES;

export function authThrottleSkipIf(): boolean {
  const value = process.env.AUTH_THROTTLE_DISABLED?.trim().toLowerCase() ?? '';

  return ['1', 'true', 'yes', 'on'].includes(value);
}

export function resolveThrottleLimit(name: ThrottleName): number {
  return positiveInteger(`AUTH_${name}_LIMIT`, THROTTLES[name].limit);
}

export function resolveThrottleTtlMilliseconds(name: ThrottleName): number {
  return (
    positiveInteger(`AUTH_${name}_TTL_SECONDS`, THROTTLES[name].ttlSeconds) *
    1000
  );
}

function positiveInteger(variable: string, fallback: number): number {
  const parsed = Number(process.env[variable]);

  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}
