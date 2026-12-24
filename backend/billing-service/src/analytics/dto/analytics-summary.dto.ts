export class SubscriptionsByPlanDto {
  planId!: number;
  planCode!: string;
  planName!: string;
  activeSubscriptions!: number;
}

export class AnalyticsSummaryDto {
  totalCustomers!: number;
  activeSubscriptions!: number;
  pastDueSubscriptions!: number;
  suspendedSubscriptions!: number;
  issuedInvoices!: number;
  paidInvoices!: number;
  overdueInvoices!: number;
  totalRevenuePaid!: number;
  revenueThisMonth!: number;
  totalAmountDue!: number;
  overdueAmount!: number;
  failedPayments!: number;
  successfulPayments!: number;
  paymentSuccessRate!: number;
  /** Active and past due subscriptions, whose service is maintained. */
  estimatedMrr!: number;
  activeMrr!: number;
  pastDueMrr!: number;
  /** Not part of the estimated MRR. */
  suspendedMrr!: number;
  subscriptionsByPlan!: SubscriptionsByPlanDto[];
}
