import type { Prisma } from '@prisma/client';
import { customerMatches } from '../common/linked-entities';
import type { InvoicesQueryDto } from './dto/invoices-query.dto';

/** Shared by the list and its export, which must show the same invoices. */
export function invoiceFilter(
  tenantId: number,
  query: Omit<InvoicesQueryDto, 'page' | 'pageSize'>,
): Prisma.InvoiceWhereInput {
  return {
    tenantId,
    ...(query.status ? { status: { in: query.status } } : {}),
    ...(query.customerId ? { customerId: query.customerId } : {}),
    ...(query.subscriptionId ? { subscriptionId: query.subscriptionId } : {}),
    ...(query.search
      ? {
          OR: [
            {
              invoiceNumber: { contains: query.search, mode: 'insensitive' },
            },
            { customer: customerMatches(query.search) },
          ],
        }
      : {}),
  };
}
