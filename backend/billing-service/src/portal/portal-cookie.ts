import type { Response } from 'express';
import { createCookie } from '../common/secure-cookie';

/** Apart from the one of the dashboard: the two never open the same thing. */
export const portalCookie = createCookie('revenueops-portal');

/** The answers of the portal are personal: nothing keeps them. */
export function forbidStorage(res: Response): void {
  res.setHeader('Cache-Control', 'no-store');
}
