import type { Prisma } from '@prisma/client';
import { customerMatches } from '../common/linked-entities';
import type { PaymentsQueryDto } from './dto/payments-query.dto';

/** Shared by the list and its export, which must show the same payments. */
export function paymentFilter(
  tenantId: number,
  query: Omit<PaymentsQueryDto, 'page' | 'pageSize'>,
): Prisma.PaymentWhereInput {
  return {
    tenantId,
    ...(query.status ? { status: query.status } : {}),
    ...(query.invoiceId ? { invoiceId: query.invoiceId } : {}),
    ...(query.customerId
      ? {
          invoice: {
            customerId: query.customerId,
          },
        }
      : {}),
    ...(query.search
      ? {
          OR: [
            {
              providerReference: {
                contains: query.search,
                mode: 'insensitive',
              },
            },
            {
              invoice: {
                invoiceNumber: {
                  contains: query.search,
                  mode: 'insensitive',
                },
              },
            },
            { invoice: { customer: customerMatches(query.search) } },
          ],
        }
      : {}),
  };
}
