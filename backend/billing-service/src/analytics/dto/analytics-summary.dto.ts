export class SubscriptionsByPlanDto {
  planId!: number;
  planCode!: string;
  planName!: string;
  activeSubscriptions!: number;
}

export class AnalyticsSummaryDto {
  /** The one of the amounts. The numbers of records count all of them. */
  currency!: string;
  /** All those that the company used. */
  currencies!: string[];
  totalCustomers!: number;
  activeSubscriptions!: number;
  pastDueSubscriptions!: number;
  suspendedSubscriptions!: number;
  /** Not started yet, so not part of the active ones nor of the MRR. */
  upcomingSubscriptions!: number;
  issuedInvoices!: number;
  paidInvoices!: number;
  overdueInvoices!: number;
  /**
   * Really collected, unlike the MRR. A refund made outside RevenueOps is not
   * deducted.
   */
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
