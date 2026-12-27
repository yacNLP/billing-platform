import type { CookieOptions, Request, Response } from 'express';

const isProduction = () => process.env.NODE_ENV === 'production';

/** A cookie that no script reads, and that no other site can send. */
export function createCookie(name: string) {
  // With this prefix, browsers refuse the cookie unless it is Secure and limited
  // to this host.
  const fullName = () => (isProduction() ? `__Host-${name}` : name);
  const options = (): CookieOptions => ({
    httpOnly: true,
    path: '/',
    // Never sent by a request that comes from another site.
    sameSite: 'strict',
    secure: isProduction(),
  });

  return {
    set: (res: Response, value: string, expiresAt: Date): void => {
      res.cookie(fullName(), value, { ...options(), expires: expiresAt });
    },
    clear: (res: Response): void => {
      res.clearCookie(fullName(), options());
    },
    read: (req: Request): string | null => {
      const prefix = `${fullName()}=`;
      const cookie = (req.headers.cookie ?? '')
        .split(';')
        .map((part) => part.trim())
        .find((part) => part.startsWith(prefix));

      return cookie?.slice(prefix.length) || null;
    },
  };
}
