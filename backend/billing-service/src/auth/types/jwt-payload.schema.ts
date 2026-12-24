import { z } from 'zod';

export const JwtPayloadSchema = z.object({
  sub: z.number(),
  tenantId: z.number(),
  role: z.enum(['ADMIN', 'USER']),
  iat: z.number(),
});

export type JwtPayloadParsed = z.infer<typeof JwtPayloadSchema>;
