import type { Invoice } from "@/features/invoices/types";

type Balance = Pick<
  Invoice,
  "status" | "amountDue" | "amountPaid" | "amountCredited"
>;

/** Negative when the customer must be given money back. */
export function getBalance(invoice: Balance): number {
  return invoice.status === "VOID"
    ? 0
    : invoice.amountDue - invoice.amountCredited - invoice.amountPaid;
}

/** What is still to be collected. Nothing is due on a void invoice. */
export function getRemainingAmount(invoice: Balance): number {
  return Math.max(getBalance(invoice), 0);
}
