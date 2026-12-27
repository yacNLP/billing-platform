"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useRef } from "react";

import { PageHeader } from "@/components/admin/page-header";
import { StatePanel } from "@/components/admin/state-panel";
import { useToast } from "@/components/admin/toast-provider";
import { useGetAccountQuery } from "@/features/account/account-api";
import { OfferCards } from "@/features/workspace-plan/components/offer-cards";
import {
  planStatusClassNames,
  planStatusLabels,
} from "@/features/workspace-plan/labels";
import type { WorkspacePlan } from "@/features/workspace-plan/types";
import {
  useGetWorkspacePlanQuery,
  useOpenPlanPortalMutation,
  useRefreshWorkspacePlanMutation,
  useStartPlanCheckoutMutation,
} from "@/features/workspace-plan/workspace-plan-api";
import { useI18n } from "@/i18n/i18n";

const primaryClassName =
  "rounded-xl bg-slate-950 px-4 py-3 text-sm font-medium text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60";

/** What the company pays for RevenueOps. Not what its customers pay. */
export function WorkspacePlanPage() {
  const { formatDate, formatMoney, getErrorMessage, t } = useI18n();
  const { showToast } = useToast();
  const isBack = useSearchParams().get("checkout") === "done";
  const { data: account } = useGetAccountQuery();
  const { data: plan, isError } = useGetWorkspacePlanQuery(undefined, {
    // The customers and the members have changed since.
    refetchOnMountOrArgChange: true,
  });
  const [checkout, { isLoading: isOpeningCheckout }] =
    useStartPlanCheckoutMutation();
  const [openPortal, { isLoading: isOpeningPortal }] =
    useOpenPlanPortalMutation();
  const [refresh] = useRefreshWorkspacePlanMutation();
  const hasRefreshed = useRef(false);

  useEffect(() => {
    // Back from Stripe, which may tell the server later.
    if (isBack && account?.isOwner && !hasRefreshed.current) {
      hasRefreshed.current = true;
      void refresh();
    }
  }, [account?.isOwner, isBack, refresh]);

  if (!plan || !account) {
    return (
      <StatePanel
        eyebrow={t("Settings")}
        message={isError ? t("Unable to load the subscription.") : ""}
        title={t("RevenueOps subscription")}
      />
    );
  }

  async function goToStripe(open: () => Promise<{ url: string }>) {
    try {
      window.location.assign((await open()).url);
    } catch (error) {
      showToast(getErrorMessage(error, t("Stripe does not answer.")), "error");
    }
  }

  const { offer } = plan;

  return (
    <main className="space-y-6 pb-8 pt-2">
      <section className="w-full rounded-[2rem] border border-[var(--color-border)] bg-white/90 p-5 shadow-[0_24px_80px_rgba(15,23,42,0.08)] sm:p-8">
        <PageHeader
          action={
            plan.canManage ? (
              <button
                className={primaryClassName}
                disabled={isOpeningPortal}
                onClick={() => goToStripe(() => openPortal().unwrap())}
                type="button"
              >
                {isOpeningPortal
                  ? t("Opening Stripe...")
                  : t("Manage the subscription")}
              </button>
            ) : null
          }
          description={t(
            "What your company pays to use RevenueOps. It has nothing to do with what your customers pay you.",
          )}
          eyebrow={t("Settings")}
          title={t("RevenueOps subscription")}
        />

        <div className="mt-8 flex flex-wrap items-center gap-3">
          <p className="text-xl font-semibold text-slate-950">
            {offer?.name ??
              (plan.status === "PILOT" ? t("Pilot program") : t("No offer"))}
          </p>
          <span
            className={`rounded-full border px-3 py-1 text-sm font-medium ${planStatusClassNames[plan.status]}`}
          >
            {t(planStatusLabels[plan.status])}
          </span>
        </div>
        <p className="mt-2 text-sm leading-6 text-slate-600">
          <PlanSentence plan={plan} />
        </p>

        <dl className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <Figure
            label={t("Customers")}
            limit={offer?.maxCustomers}
            value={plan.usage.customers}
          />
          <Figure
            label={t("Members and invitations")}
            limit={offer?.maxMembers}
            value={plan.usage.members}
          />
          {offer?.amount != null ? (
            <Detail
              label={
                offer.interval === "MONTH"
                  ? t("Price a month, excluding VAT")
                  : t("Price a year, excluding VAT")
              }
              value={formatMoney(offer.amount, offer.currency)}
            />
          ) : null}
          {plan.currentPeriodEnd && !plan.endsAt ? (
            <Detail
              label={t("Next payment")}
              value={formatDate(plan.currentPeriodEnd)}
            />
          ) : null}
        </dl>
        {plan.canManage ? (
          <p className="mt-6 text-sm leading-6 text-slate-600">
            {t(
              "The payment method, the invoices of RevenueOps, a change of offer and the cancellation are on a secure page of Stripe.",
            )}
          </p>
        ) : null}
        {!account.isOwner ? (
          <p className="mt-6 text-sm leading-6 text-slate-600">
            {t("Only the owner of the workspace can change the subscription.")}
          </p>
        ) : null}
      </section>

      {!plan.hasSubscription && plan.offers.length > 0 ? (
        <section aria-labelledby="offers" className="space-y-4">
          <h3 className="px-2 text-xl font-semibold text-slate-950" id="offers">
            {t("Offers")}
          </h3>
          <OfferCards
            offers={plan.offers}
            renderAction={({ amount, id, name }) =>
              plan.canSubscribe && amount !== null ? (
                <button
                  aria-label={t("Subscribe to {name}", { name })}
                  className={`w-full ${primaryClassName}`}
                  disabled={isOpeningCheckout}
                  onClick={() => goToStripe(() => checkout(id).unwrap())}
                  type="button"
                >
                  {t("Subscribe")}
                </button>
              ) : null
            }
          />
        </section>
      ) : null}
    </main>
  );
}

function PlanSentence({ plan }: { plan: WorkspacePlan }) {
  const { formatDate, t } = useI18n();
  const date = (value: string | null) => ({
    date: value ? formatDate(value) : "",
  });

  switch (plan.status) {
    case "PILOT":
      return t("Your company is a pilot: everything is open, without a limit.");
    case "TRIALING":
      return plan.hasSubscription
        ? t("The first payment is on {date}, at the end of the free trial.", {
            ...date(plan.trialEndsAt),
          })
        : t(
            "Free trial until {date}. Then, without a subscription, the workspace is read-only and nothing is deleted.",
            date(plan.trialEndsAt),
          );
    case "PAST_DUE":
      return t(
        "The last payment failed. Correct the payment method before {date} to keep the workspace open.",
        date(plan.readOnlyFrom),
      );
    case "ENDED":
      return t(
        "The workspace is read-only. Your data is still there: you can read it, export it, or subscribe again.",
      );
    default:
      return plan.endsAt
        ? t("Canceled: the subscription stops on {date}.", date(plan.endsAt))
        : t("The subscription renews by itself.");
  }
}

function Figure({
  label,
  limit,
  value,
}: {
  label: string;
  limit?: number | null;
  value: number;
}) {
  const { formatNumber, t } = useI18n();

  return (
    <Detail
      label={label}
      value={
        limit == null
          ? formatNumber(value)
          : t("{value} of {limit}", {
              value: formatNumber(value),
              limit: formatNumber(limit),
            })
      }
    />
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl border border-[var(--color-border)] bg-white p-4">
      <dt className="text-sm text-slate-600">{label}</dt>
      <dd className="mt-1 text-lg font-semibold text-slate-950">{value}</dd>
    </div>
  );
}
