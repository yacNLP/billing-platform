import { Logger } from '@nestjs/common';
import type { JobSummary } from '../admin-jobs/job-summary.type';
import { reportError } from '../monitoring/error-reporting';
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
      reportError(e, { operation: label });
      logger.error(`${label} failed id=${item.id}: ${errorMessage(e)}`);
    }
  }

  return result;
}

export function summarize(
  job: string,
  scanned: number,
  { updated, failed }: BatchResult,
  logger: Logger,
): JobSummary {
  const summary = {
    scanned,
    updated,
    skipped: scanned - updated - failed,
    failed,
  };

  logger.log(`${job} ${JSON.stringify(summary)}`);

  return summary;
}
