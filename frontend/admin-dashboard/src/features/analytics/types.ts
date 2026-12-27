export type SubscriptionsByPlan = {
  planId: number;
  planCode: string;
  planName: string;
  activeSubscriptions: number;
};

export type ReportCurrency = {
  /** The one of the amounts: they are never converted nor added up. */
  currency: string;
  /** All those that the company used. */
  currencies: string[];
};

export type AnalyticsSummary = ReportCurrency & {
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

export type ReportQuery = { from: string; currency?: string };

/** What made the MRR move. The first amount plus the others gives the last. */
export type MrrMonth = {
  /** Such as "2027-01". */
  month: string;
  /** Not over: its end is now. */
  isCurrent: boolean;
  startMrr: number;
  newMrr: number;
  resumedMrr: number;
  expansionMrr: number;
  contractionMrr: number;
  suspendedMrr: number;
  churnedMrr: number;
  endMrr: number;
  startCustomers: number;
  newCustomers: number;
  resumedCustomers: number;
  suspendedCustomers: number;
  lostCustomers: number;
  endCustomers: number;
};

export type MrrReport = ReportCurrency & {
  months: MrrMonth[];
  /** Older ones whose dates are not known. */
  undatedSubscriptions: number;
};

export type RevenueMonth = {
  month: string;
  invoices: number;
  creditNotes: number;
  invoiced: number;
  credited: number;
  revenue: number;
  tax: number;
  received: number;
  refunded: number;
  collected: number;
};

export type RevenueReport = ReportCurrency & { months: RevenueMonth[] };

export type AgingAmounts = {
  notDue: number;
  days1To30: number;
  days31To60: number;
  days61To90: number;
  over90: number;
  total: number;
};

export type AgingReport = ReportCurrency & {
  asOf: string;
  invoices: number;
  totals: AgingAmounts;
  customers: (AgingAmounts & {
    id: number;
    name: string;
    email: string;
    invoices: number;
  })[];
  totalCustomers: number;
  page: number;
  pageSize: number;
};
