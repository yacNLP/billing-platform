/** The statuses of the French reform that change what RevenueOps does. */
export const DEPOSITED = 200;
export const PARTLY_APPROVED = 206;
export const DISPUTED = 207;
export const SUSPENDED = 208;
export const REFUSED = 210;
export const COLLECTED = 212;
export const REJECTED = 213;
export const UNREADABLE = 501;

/**
 * The document is worth nothing any more. It takes a credit note, which stays
 * inside the company, then a new invoice.
 */
export const CANCELING: readonly number[] = [REFUSED, REJECTED, UNREADABLE];

/** The customer waits for something. */
export const TO_ANSWER: readonly number[] = [
  PARTLY_APPROVED,
  DISPUTED,
  SUSPENDED,
];

/** Whether the platform took the document, and nobody canceled it since. */
export function isInForce(statusCode: number | null): boolean {
  return statusCode !== null && !CANCELING.includes(statusCode);
}
