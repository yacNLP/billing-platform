import type { OutstandingDebt } from "@/features/subscriptions/types";
import type { I18n } from "@/i18n/create-i18n";

export function formatDebts(
  debts: OutstandingDebt[],
  { formatMoney, t }: I18n,
): string {
  if (debts.length === 0) {
    return t("Nothing left to pay");
  }

  return debts
    .map(({ amount, currency, invoices, overdueAmount }) => {
      const total = t(
        "{amount} on {count} invoice|{amount} on {count} invoices",
        { amount: formatMoney(amount, currency), count: invoices },
      );

      return overdueAmount > 0
        ? t("{total}, including {overdue} overdue", {
            overdue: formatMoney(overdueAmount, currency),
            total,
          })
        : total;
    })
    .join(" · ");
}
