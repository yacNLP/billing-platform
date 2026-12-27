import type { CookieOptions, Request, Response } from 'express';

const isProduction = () => process.env.NODE_ENV === 'production';

// With this prefix, browsers refuse the cookie unless it is Secure and limited
// to this host.
const cookieName = () =>
  isProduction() ? '__Host-revenueops-session' : 'revenueops-session';

function cookieOptions(): CookieOptions {
  return {
    httpOnly: true,
    path: '/',
    // Never sent by a request that comes from another site.
    sameSite: 'strict',
    secure: isProduction(),
  };
}

export function setSessionCookie(
  res: Response,
  token: string,
  expiresAt: Date,
): void {
  res.cookie(cookieName(), token, { ...cookieOptions(), expires: expiresAt });
}

export function clearSessionCookie(res: Response): void {
  res.clearCookie(cookieName(), cookieOptions());
}

export function readSessionCookie(req: Request): string | null {
  const prefix = `${cookieName()}=`;
  const cookie = (req.headers.cookie ?? '')
    .split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith(prefix));

  return cookie?.slice(prefix.length) || null;
}
