import { z } from 'zod';

export const JwtPayloadSchema = z.object({
  sub: z.number(),
  tenantId: z.number(),
  role: z.enum(['ADMIN', 'USER']),
  // Absent from tokens issued before versions existed.
  tokenVersion: z.number().int().default(0),
});

export type JwtPayloadParsed = z.infer<typeof JwtPayloadSchema>;
