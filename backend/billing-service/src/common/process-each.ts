import { Logger } from '@nestjs/common';
import { errorMessage } from './error.util';

export type BatchResult = {
  updated: number;
  failed: number;
};

/**
 * Processes the items one by one. An item that fails is logged and counted, and
 * does not prevent the following ones from being processed.
 */
export async function processEach<T extends { id: number }>(
  items: T[],
  label: string,
  logger: Logger,
  process: (item: T) => Promise<boolean>,
): Promise<BatchResult> {
  const result: BatchResult = { updated: 0, failed: 0 };

  for (const item of items) {
    try {
      if (await process(item)) {
        result.updated += 1;
      }
    } catch (e: unknown) {
      result.failed += 1;
      logger.error(`${label} failed id=${item.id}: ${errorMessage(e)}`);
    }
  }

  return result;
}
