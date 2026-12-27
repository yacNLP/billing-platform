export type SubscriptionsByPlan = {
  planId: number;
  planCode: string;
  planName: string;
  activeSubscriptions: number;
};

export type AnalyticsSummary = {
  /** The amounts add up all of these, without any conversion. */
  currencies: string[];
  totalCustomers: number;
  activeSubscriptions: number;
  pastDueSubscriptions: number;
  suspendedSubscriptions: number;
  /** Not started yet, so not part of the active ones. */
  upcomingSubscriptions: number;
  issuedInvoices: number;
  paidInvoices: number;
  overdueInvoices: number;
  totalRevenuePaid: number;
  revenueThisMonth: number;
  totalAmountDue: number;
  overdueAmount: number;
  failedPayments: number;
  successfulPayments: number;
  paymentSuccessRate: number;
  /** Active and past due subscriptions. */
  estimatedMrr: number;
  activeMrr: number;
  pastDueMrr: number;
  /** Not part of the estimated MRR. */
  suspendedMrr: number;
  subscriptionsByPlan: SubscriptionsByPlan[];
};
