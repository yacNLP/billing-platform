import { ConflictException } from '@nestjs/common';
import { createHash } from 'crypto';

/**
 * Identifies the consequences shown by a preview. Sending it back proves that
 * exactly these consequences were reviewed.
 */
export function confirmationOf(consequences: unknown): string {
  return createHash('sha256')
    .update(JSON.stringify(consequences))
    .digest('hex');
}

export function assertConfirmed(expected: string, received: string): void {
  if (received !== expected) {
    throw new ConflictException(
      'The consequences changed since the preview. Review them again before confirming.',
    );
  }
}
