"use client";

import Link from "next/link";

import { useGetPlatformOverviewQuery } from "@/features/platform/platform-api";
import { useI18n } from "@/i18n/i18n";

/** How RevenueOps itself goes. A number leads to its companies. */
export function PlatformOverview() {
  const { formatMoney, t } = useI18n();
  const { data } = useGetPlatformOverviewQuery(undefined, {
    refetchOnMountOrArgChange: true,
  });

  if (!data) {
    return null;
  }

  const revenue =
    data.monthlyRevenue
      .map(({ amount, currency }) => formatMoney(amount, currency))
      .join(" + ") || formatMoney(0, "EUR");

  return (
    <dl className="mt-6 grid grid-cols-2 gap-3 lg:grid-cols-5">
      <Tile
        label={t("Revenue each month")}
        note={t("Paid subscriptions, without VAT, at the price of the offers")}
        value={revenue}
      />
      <Tile
        label={t("Companies")}
        note={t("{count} this month", { count: data.newCompanies })}
        value={data.companies}
      />
      <Tile
        href="/platform/workspaces?status=TRIALING"
        label={t("On trial")}
        note={t("{count} ending within 7 days", { count: data.trialsEnding })}
        value={data.trials}
      />
      <Tile
        href="/platform/workspaces?status=ACTIVE"
        label={t("Paying companies")}
        note={t("{count} leaving at the end of the period", {
          count: data.leaving,
        })}
        value={data.paying}
      />
      <Tile
        href="/platform/workspaces?status=PAST_DUE"
        isAlert={data.pastDue > 0}
        label={t("Late to pay RevenueOps")}
        value={data.pastDue}
      />
    </dl>
  );
}

type TileProps = {
  href?: string;
  isAlert?: boolean;
  label: string;
  note?: string;
  value: number | string;
};

function Tile({ href, isAlert, label, note, value }: TileProps) {
  return (
    <div
      className={`relative rounded-[1.25rem] border bg-white px-4 py-3 ${isAlert ? "border-red-200" : "border-[var(--color-border)]"}`}
    >
      <dt className="text-sm text-slate-600">
        {href ? (
          <Link
            className="underline-offset-4 after:absolute after:inset-0 hover:underline"
            href={href}
          >
            {label}
          </Link>
        ) : (
          label
        )}
      </dt>
      <dd>
        <span
          className={`mt-1 block text-xl font-semibold ${isAlert ? "text-red-700" : "text-slate-950"}`}
        >
          {value}
        </span>
        {note ? (
          <span className="mt-1 block text-xs text-slate-600">{note}</span>
        ) : null}
      </dd>
    </div>
  );
}
