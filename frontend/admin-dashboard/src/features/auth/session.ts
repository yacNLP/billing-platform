import { decodeJwtPayload } from "@/features/auth/jwt";
import type { AuthSession } from "@/features/auth/types";

export function buildSessionFromToken(accessToken: string): AuthSession | null {
  const payload = decodeJwtPayload(accessToken);

  return payload
    ? {
        accessToken,
        userId: payload.sub,
        tenantId: payload.tenantId,
        role: payload.role,
        permissions: payload.permissions,
      }
    : null;
}
