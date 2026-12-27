import { z } from 'zod';

export const JwtPayloadSchema = z.object({
  sub: z.number(),
  sid: z.number().int(),
  tenantId: z.number(),
  role: z.enum(['ADMIN', 'USER']),
  tokenVersion: z.number().int(),
});

export type JwtPayloadParsed = z.infer<typeof JwtPayloadSchema>;
