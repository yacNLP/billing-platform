/** The access that a company gave to the support, while it lasts. */
export function activeGrant<
  T extends { expiresAt: Date; revokedAt: Date | null },
>(grant: T | null | undefined): T | null {
  return grant && !grant.revokedAt && grant.expiresAt > new Date()
    ? grant
    : null;
}
