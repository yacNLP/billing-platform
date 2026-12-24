import type { OutstandingDebt } from "@/features/subscriptions/types";
import { formatMoney } from "@/lib/formatters";

export function formatDebts(debts: OutstandingDebt[]): string {
  if (debts.length === 0) {
    return "Nothing left to pay";
  }

  return debts
    .map(({ amount, currency, invoices, overdueAmount }) => {
      const total = `${formatMoney(amount, currency)} on ${invoices} invoice${invoices > 1 ? "s" : ""}`;

      return overdueAmount > 0
        ? `${total}, including ${formatMoney(overdueAmount, currency)} overdue`
        : total;
    })
    .join(" · ");
}
