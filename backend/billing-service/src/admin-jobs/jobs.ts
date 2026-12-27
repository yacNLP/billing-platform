/**
 * In execution order. The due invoices are charged first, so that one paid
 * today is never late. Debts are evaluated first, so that statuses are up to
 * date. The current periods are billed before a subscription ends or moves to
 * the next one, and ended subscriptions expire before the renewals. A late
 * payment does not stop billing: only a suspension confirmed by an admin does.
 * The documents and the figures of the day come once everything is billed.
 */
export const BILLING_JOBS = [
  'collect-payments',
  'mark-overdue-invoices',
  'update-past-due-subscriptions',
  'generate-due-invoices',
  'expire-ended-subscriptions',
  'renew-due-subscriptions',
  'send-invoices',
  'exchange-e-invoices',
  'send-reminders',
  'record-mrr',
] as const;

/**
 * Those that stop once the plan of the company at RevenueOps has ended. The
 * electronic invoices go on: the law asks for them.
 */
export const JOBS_OF_A_PLAN = [
  'generate-due-invoices',
  'renew-due-subscriptions',
  'send-invoices',
  'send-reminders',
] as const satisfies readonly (typeof BILLING_JOBS)[number][];

export type BillingJob = (typeof BILLING_JOBS)[number];

export type JobOptions = {
  /** Of the renewal preview, for the renewal job only. */
  catchUpConfirmation?: string;
};
