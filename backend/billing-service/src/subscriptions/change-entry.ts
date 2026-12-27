import type { Prisma, SubscriptionChange } from '@prisma/client';
import type { AuditLogAction } from '../audit-logs/audit-log-action';
import { AuditLogEntityType } from '../audit-logs/audit-log-entity-type';

/** What the journal keeps of a change of plan or quantity. */
export function changeEntry(
  action: AuditLogAction,
  change: SubscriptionChange,
  metadata: Prisma.InputJsonObject = {},
) {
  return {
    action,
    entityType: AuditLogEntityType.Subscription,
    entityId: change.subscriptionId,
    metadata: {
      changeId: change.id,
      planIdBefore: change.fromPlanId,
      planIdAfter: change.planId,
      quantityBefore: change.fromQuantity,
      quantityAfter: change.quantity,
      unitAmountBefore: change.fromAmount,
      unitAmountAfter: change.amount,
      ...metadata,
    },
  };
}
