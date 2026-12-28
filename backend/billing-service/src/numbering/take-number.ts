import { ConflictException } from '@nestjs/common';
import { NumberedDocument, Prisma } from '@prisma/client';
import { lockTenant } from '../common/tenant/lock-tenant';
import { formatNumber } from './number-format';

/** The series in use, or null for a company that keeps the default numbers. */
export function findCurrentSeries(
  client: Prisma.TransactionClient,
  tenantId: number,
  kind: NumberedDocument,
) {
  return client.numberingSeries.findFirst({
    where: { tenantId, kind },
    orderBy: { id: 'desc' },
  });
}

/**
 * The next number of the series that the company chose, or null without any.
 *
 * Locks the tenant until the surrounding transaction ends: two documents never
 * get the same number, and one given in a transaction that is canceled is given
 * again. The numbers follow the dates inside a series, across the years too.
 */
export async function takeNumber(
  tx: Prisma.TransactionClient,
  tenantId: number,
  kind: NumberedDocument,
  issuedAt: Date,
): Promise<string | null> {
  await lockTenant(tx, tenantId);
  const series = await findCurrentSeries(tx, tenantId, kind);

  if (!series) {
    return null;
  }

  const issueYear = issuedAt.getUTCFullYear();

  if (
    (series.year !== null && issueYear < series.year) ||
    (series.lastIssuedAt && toDay(issuedAt) < toDay(series.lastIssuedAt))
  ) {
    throw new ConflictException(
      `The numbers follow the dates: this document cannot be older than the last one, nor than the year ${series.year ?? issueYear} of the numbering`,
    );
  }

  const startsAgain = series.year !== null && issueYear > series.year;
  const lastNumber = startsAgain ? 1 : series.lastNumber + 1;
  await tx.numberingSeries.update({
    where: { id: series.id },
    data: {
      lastNumber,
      year: series.hasYear ? issueYear : null,
      lastIssuedAt: issuedAt,
    },
  });

  return formatNumber(series, issueYear, lastNumber);
}

const toDay = (date: Date) => date.toISOString().slice(0, 10);
