import type { Prisma } from '@prisma/client';
import type Stripe from 'stripe';
import { AuditLogAction } from '../audit-logs/audit-log-action';
import { AuditLogEntityType } from '../audit-logs/audit-log-entity-type';
import type { AuditLogsService } from '../audit-logs/audit-logs.service';

/** The methods that can be charged again without the customer. */
export function isReusable({ type }: Stripe.PaymentMethod): boolean {
  return type === 'card' || type === 'sepa_debit' || type === 'link';
}

/** What the customer recognizes, such as "visa 4242". */
export function describeMethod(method: Stripe.PaymentMethod): string {
  if (method.card) {
    return `${method.card.brand} ${method.card.last4}`;
  }

  return method.sepa_debit?.last4
    ? `SEPA ${method.sepa_debit.last4}`
    : method.type;
}

/** The customer agreed: this method is charged automatically from now on. */
export async function rememberMethod(
  tx: Prisma.TransactionClient,
  auditLogs: AuditLogsService,
  {
    customerId,
    method,
    stripeAccountId,
    tenantId,
  }: {
    customerId: number;
    method: Stripe.PaymentMethod;
    stripeAccountId: string;
    tenantId: number;
  },
): Promise<void> {
  const { count } = await tx.stripeCustomer.updateMany({
    where: { customerId, stripeAccountId, tenantId },
    data: {
      paymentMethodId: method.id,
      paymentMethodType: method.type,
      paymentMethodLabel: describeMethod(method),
      autoPaySince: new Date(),
    },
  });

  // Given on an account that the company does not use any more.
  if (count === 0) {
    return;
  }

  await auditLogs.recordIn(tx, [
    {
      action: AuditLogAction.AutoPayAccepted,
      entityType: AuditLogEntityType.Customer,
      entityId: customerId,
      metadata: { method: method.type },
    },
  ]);
}
