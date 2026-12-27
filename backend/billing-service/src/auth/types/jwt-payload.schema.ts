import { z } from 'zod';

/** The role and the permissions of the token are for the dashboard: see TenantGuard. */
export const JwtPayloadSchema = z.object({
  sub: z.number(),
  sid: z.number().int(),
  tenantId: z.number(),
  tokenVersion: z.number().int(),
});

export type JwtPayloadParsed = z.infer<typeof JwtPayloadSchema>;
