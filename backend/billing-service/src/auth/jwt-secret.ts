import { createHmac } from 'crypto';

const DEV_JWT_SECRET = 'dev-secret';

/**
 * Derived from JWT_SECRET, which the versions before the memberships use as it
 * is: they trust the role written in a token, and know neither the revoked
 * sessions nor the second factor. So they accept none of the tokens given here.
 * Change the label when a later version must refuse those of this one.
 */
export function getJwtSecret(): string {
  const secret = process.env.JWT_SECRET?.trim();

  if (process.env.NODE_ENV === 'production') {
    if (!secret || secret === DEV_JWT_SECRET) {
      throw new Error(
        'JWT_SECRET must be configured with a strong non-dev value in production.',
      );
    }
  }

  return createHmac('sha256', secret || DEV_JWT_SECRET)
    .update('memberships')
    .digest('hex');
}
