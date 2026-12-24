import type { Invoice } from "@/features/invoices/types";

/** What is still to be collected. Nothing is due on a void invoice. */
export function getRemainingAmount(
  invoice: Pick<Invoice, "status" | "amountDue" | "amountPaid">,
): number {
  return invoice.status === "VOID"
    ? 0
    : Math.max(invoice.amountDue - invoice.amountPaid, 0);
}
