"use client";

import Link from "next/link";

import { InvoicesTable } from "@/features/portal/components/portal-invoices";
import {
  PortalMessage,
  PortalSection,
  portalLinkClassName,
  usePortal,
} from "@/features/portal/components/portal-ui";
import {
  useGetInvoicesQuery,
  useGetSubscriptionsQuery,
} from "@/features/portal/portal-api";
import { useI18n } from "@/i18n/i18n";

const LATEST = 5;

export function PortalOverviewPage() {
  const { formatDate, formatMoney, t } = useI18n();
  const { balances, path, payment } = usePortal();
  const { data: invoices, isError } = useGetInvoicesQuery(1);
  const { data: subscriptions = [] } = useGetSubscriptionsQuery();
  const running = subscriptions.filter(
    ({ status }) => status !== "CANCELED" && status !== "EXPIRED",
  );

  return (
    <>
      <PortalSection title={t("What remains to pay")}>
        {balances.length === 0 ? (
          <p className="text-sm leading-6 text-slate-700">
            {t("Everything is paid. Thank you.")}
          </p>
        ) : (
          <ul className="space-y-4">
            {balances.map(({ amount, currency, invoices, overdueAmount }) => (
              <li key={currency}>
                <p className="text-3xl font-semibold tracking-tight text-slate-950">
                  {formatMoney(amount, currency)}
                </p>
                <p className="mt-1 text-sm leading-6 text-slate-600">
                  {t("On {count} invoice|On {count} invoices", {
                    count: invoices,
                  })}
                  {overdueAmount > 0 ? (
                    <span className="font-medium text-red-700">
                      {" · "}
                      {t("{amount} is late", {
                        amount: formatMoney(overdueAmount, currency),
                      })}
                    </span>
                  ) : null}
                </p>
              </li>
            ))}
          </ul>
        )}
        {payment.autoPay.isEnabled ? (
          <p className="text-sm leading-6 text-slate-600">
            {t("Your invoices are paid automatically with {method}.", {
              method: payment.autoPay.method ?? t("a saved method"),
            })}
          </p>
        ) : null}
      </PortalSection>

      <PortalSection
        action={
          <Link className={portalLinkClassName} href={`${path}/invoices`}>
            {t("All my invoices")}
          </Link>
        }
        title={t("Latest invoices")}
      >
        {invoices && invoices.data.length > 0 ? (
          <InvoicesTable invoices={invoices.data.slice(0, LATEST)} />
        ) : (
          <PortalMessage>
            {invoices
              ? t("You have no invoice yet.")
              : isError
                ? t("Try again in a moment.")
                : t("Loading...")}
          </PortalMessage>
        )}
      </PortalSection>

      {running.length > 0 ? (
        <PortalSection
          action={
            <Link
              className={portalLinkClassName}
              href={`${path}/subscriptions`}
            >
              {t("Details")}
            </Link>
          }
          title={t("Current subscriptions")}
        >
          <ul className="divide-y divide-[var(--color-border)]">
            {running.map((subscription) => (
              <li
                className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm"
                key={subscription.id}
              >
                <span className="font-medium text-slate-950">
                  {subscription.productName} · {subscription.planName}
                </span>
                <span className="text-slate-600">
                  {subscription.nextPrice
                    ? t("Renews on {date}", {
                        date: formatDate(subscription.currentPeriodEnd),
                      })
                    : subscription.cancelAtPeriodEnd
                      ? t("Ends on {date}", {
                          date: formatDate(subscription.currentPeriodEnd),
                        })
                      : null}
                </span>
              </li>
            ))}
          </ul>
        </PortalSection>
      ) : null}
    </>
  );
}
