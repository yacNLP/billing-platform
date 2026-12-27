"use client";

import type { ReactNode } from "react";
import { useState } from "react";

import { ConfirmActionPanel } from "@/components/admin/confirm-action-panel";
import { useToast } from "@/components/admin/toast-provider";
import { selectCanMutateBilling } from "@/features/auth/selectors";
import { formatInterval } from "@/features/plans/pricing";
import { ServiceChangePanel } from "@/features/subscriptions/components/service-change-panel";
import { SubscriptionHistory } from "@/features/subscriptions/components/subscription-history";
import { formatSubscriptionPricing } from "@/features/subscriptions/pricing";
import type {
  Subscription,
  SubscriptionStatus,
} from "@/features/subscriptions/types";
import {
  useCancelSubscriptionMutation,
  useGetSubscriptionByIdQuery,
  useKeepSubscriptionMutation,
  useUndoCancellationMutation,
} from "@/features/subscriptions/subscriptions-api";
import { isInTrial } from "@/features/subscriptions/trial";
import { useAppSelector } from "@/store/hooks";
import { getErrorMessage } from "@/lib/api-error";

const dateFormatter = new Intl.DateTimeFormat("en-US", {
  year: "numeric",
  month: "short",
  day: "numeric",
});

const statusClassNameMap: Record<SubscriptionStatus, string> = {
  ACTIVE:
    "inline-flex rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-sm font-medium text-emerald-700",
  CANCELED:
    "inline-flex rounded-full border border-slate-200 bg-slate-100 px-3 py-1 text-sm font-medium text-slate-600",
  EXPIRED:
    "inline-flex rounded-full border border-amber-200 bg-amber-50 px-3 py-1 text-sm font-medium text-amber-700",
  PAST_DUE:
    "inline-flex rounded-full border border-red-200 bg-red-50 px-3 py-1 text-sm font-medium text-red-700",
  SUSPENDED:
    "inline-flex rounded-full border border-violet-200 bg-violet-50 px-3 py-1 text-sm font-medium text-violet-700",
};

function getRenewalBehavior({
  cancelAtPeriodEnd,
  isReplaced,
  status,
}: Subscription): string {
  if (status === "CANCELED" || status === "EXPIRED") {
    return "Ended, never renews";
  }

  if (isReplaced) {
    return "On hold until you decide";
  }

  if (cancelAtPeriodEnd) {
    return "Do not renew after current period";
  }

  return status === "SUSPENDED"
    ? "Paused until a resumption is confirmed"
    : "Renews automatically";
}

type SubscriptionDetailsProps = {
  id: number;
};

export function SubscriptionDetails({ id }: SubscriptionDetailsProps) {
  const canMutateBilling = useAppSelector(selectCanMutateBilling);
  const { showToast } = useToast();
  const { data, error, isLoading } = useGetSubscriptionByIdQuery(id);
  const [cancelMode, setCancelMode] = useState<
    "period_end" | "immediate" | "undo" | "keep" | null
  >(null);
  const [serviceChange, setServiceChange] = useState<
    "suspend" | "resume" | null
  >(null);
  // Read once: a render must not depend on the clock.
  const [now] = useState(() => new Date().toISOString());
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [cancelSubscription, { isLoading: isCanceling }] =
    useCancelSubscriptionMutation();
  const [undoCancellation, { isLoading: isUndoing }] =
    useUndoCancellationMutation();
  const [keepSubscription, { isLoading: isKeeping }] =
    useKeepSubscriptionMutation();

  async function handleConfirm() {
    setErrorMessage(null);

    try {
      if (cancelMode === "undo") {
        await undoCancellation(id).unwrap();
        showToast("The subscription renews again.");
      } else if (cancelMode === "keep") {
        await keepSubscription(id).unwrap();
        showToast("The subscription is kept.");
      } else {
        const cancelAtPeriodEnd = cancelMode === "period_end";
        await cancelSubscription({ id, cancelAtPeriodEnd }).unwrap();
        showToast(
          cancelAtPeriodEnd
            ? "Subscription cancellation scheduled."
            : "Subscription canceled immediately.",
        );
      }

      setCancelMode(null);
    } catch (error) {
      setErrorMessage(
        getErrorMessage(error, "Unable to update the subscription."),
      );
    }
  }

  if (isLoading) {
    return (
      <StatePanel
        title="Subscription details"
        message="Loading subscription..."
      />
    );
  }

  if (error) {
    return (
      <StatePanel
        title="Subscription details"
        message="Unable to load subscription."
      />
    );
  }

  if (!data) {
    return (
      <StatePanel
        title="Subscription details"
        message="Subscription not found."
      />
    );
  }

  // A late payment does not stop the service, only a suspension does.
  const isServiceMaintained =
    data.status === "ACTIVE" || data.status === "PAST_DUE";
  const isSuspended = data.status === "SUSPENDED";
  const isEnded = data.status === "CANCELED" || data.status === "EXPIRED";
  const canScheduleCancellation =
    isServiceMaintained && !data.cancelAtPeriodEnd && !data.isReplaced;
  const canImmediatelyCancel = isServiceMaintained || isSuspended;
  // Once its last period is over, the subscription ends at the next run.
  const canUndoCancellation =
    canImmediatelyCancel &&
    data.cancelAtPeriodEnd &&
    !data.isReplaced &&
    data.currentPeriodEnd > now;
  const showCancelActions =
    canMutateBilling && (canScheduleCancellation || canImmediatelyCancel);
  const { customer, plan } = data;
  const customerLabel = `${customer.name} · ${customer.email}`;
  const planLabel = `${plan.name} · ${plan.code}`;
  const pricingSnapshotLabel = formatSubscriptionPricing(data);
  const startDateLabel = dateFormatter.format(new Date(data.startDate));
  const currentPeriodStartLabel = dateFormatter.format(
    new Date(data.currentPeriodStart),
  );
  const currentPeriodEndLabel = dateFormatter.format(
    new Date(data.currentPeriodEnd),
  );
  const currentPeriodLabel = `${currentPeriodStartLabel} → ${currentPeriodEndLabel}`;
  // While the trial runs, the current period is the trial itself.
  const isTrial = isInTrial(data) && !data.isUpcoming;
  const willRenew =
    isServiceMaintained && !data.cancelAtPeriodEnd && !data.isReplaced;
  const renewalBehavior = getRenewalBehavior(data);
  const nextRenewalLabel = willRenew
    ? currentPeriodEndLabel
    : "No renewal scheduled";
  const renewalSummary = getRenewalSummary();
  const confirmations = {
    period_end: {
      message: `Cancel at period end keeps access until ${currentPeriodEndLabel}.`,
      title: "Cancel at period end",
      variant: "danger",
    },
    immediate: {
      message: "Cancel immediately ends the subscription now.",
      title: "Cancel subscription immediately",
      variant: "danger",
    },
    undo: {
      message: `The subscription continues after ${currentPeriodEndLabel}, and its next periods are billed.`,
      title: "Undo the scheduled cancellation",
      variant: "warning",
    },
    keep: {
      message:
        "The subscription is billed again, periods already started included. If the other one is to the same product, cancel it first.",
      title: "Keep this subscription",
      variant: "warning",
    },
  } as const;

  function getRenewalSummary(): string {
    if (data?.isReplaced) {
      return "The customer has another subscription. This one is no longer billed until you decide, and its unpaid invoices stay due.";
    }

    if (data?.isUpcoming && !isEnded) {
      return `Starts on ${startDateLabel}. Nothing is billed before.`;
    }

    switch (data?.status) {
      case "SUSPENDED":
        return "The service is suspended: no new period is billed.";
      case "PAST_DUE":
        return "A payment is late. The service is maintained and billing continues.";
      case "CANCELED":
      case "EXPIRED":
        return "This subscription has ended.";
      default:
        if (!willRenew) {
          return `Access remains active until ${currentPeriodEndLabel}.`;
        }

        return isTrial
          ? `Free trial until ${currentPeriodEndLabel}, then the first invoice is issued.`
          : `Next renewal is scheduled for ${currentPeriodEndLabel}.`;
    }
  }

  function getActionsDescription(): string {
    if (isEnded) {
      return "This subscription has ended.";
    }

    if (data?.isReplaced) {
      return "Another subscription of the customer replaced this one. Cancel it, or keep it if the service still runs.";
    }

    return isSuspended
      ? "Confirm the resumption once the service is back, or end the subscription for good."
      : `Cancel at period end keeps access until ${currentPeriodEndLabel}. Cancel immediately ends the subscription now.`;
  }

  return (
    <main className="pb-8 pt-2">
      <section className="w-full rounded-[2rem] border border-[var(--color-border)] bg-white/90 p-5 sm:p-8 shadow-[0_24px_80px_rgba(15,23,42,0.08)] backdrop-blur">
        <div className="space-y-3">
          <p className="text-sm font-medium uppercase tracking-[0.24em] text-[var(--color-accent)]">
            Subscriptions
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="text-2xl sm:text-4xl font-semibold tracking-tight text-slate-950">
              Subscription #{data.id}
            </h2>
            <span className={statusClassNameMap[data.status]}>
              {data.status}
            </span>
            {data.isUpcoming && !isEnded ? (
              <span className="inline-flex rounded-full border border-sky-200 bg-sky-50 px-3 py-1 text-sm font-medium text-sky-700">
                Not started yet
              </span>
            ) : null}
            {isTrial ? (
              <span className="inline-flex rounded-full border border-sky-200 bg-sky-50 px-3 py-1 text-sm font-medium text-sky-700">
                Trial
              </span>
            ) : null}
            {data.isReplaced ? (
              <span className="inline-flex rounded-full border border-slate-200 bg-slate-100 px-3 py-1 text-sm font-medium text-slate-600">
                Replaced
              </span>
            ) : null}
            {data.cancelAtPeriodEnd ? (
              <span className="inline-flex rounded-full border border-amber-200 bg-amber-50 px-3 py-1 text-sm font-medium text-amber-700">
                Scheduled cancellation
              </span>
            ) : null}
          </div>
          <p className="text-base leading-7 text-slate-600">
            {customerLabel} · {planLabel} · {pricingSnapshotLabel}
          </p>
        </div>

        <div className="mt-8 grid gap-6 xl:grid-cols-[minmax(0,1.45fr)_minmax(320px,0.75fr)]">
          <div className="space-y-6">
            <DetailSection
              description="Customer, plan, and pricing snapshot attached to this subscription."
              title="Subscription overview"
            >
              <DetailItem label="Customer" value={customerLabel} />
              <DetailItem label="Plan" value={planLabel} />
              <DetailItem
                label="Pricing snapshot"
                value={pricingSnapshotLabel}
              />
              <DetailItem
                label="Billing cadence"
                value={`Every ${formatInterval(
                  data.intervalSnapshot,
                  data.intervalCountSnapshot,
                )}`}
              />
            </DetailSection>

            <DetailSection
              description="The active billing window and what happens when it ends."
              title="Billing period"
            >
              <DetailItem label="Current period" value={currentPeriodLabel} />
              <DetailItem label="Next renewal" value={nextRenewalLabel} />
              <DetailItem label="Renewal behavior" value={renewalBehavior} />
              <DetailItem label="Start date" value={startDateLabel} />
            </DetailSection>

            <SubscriptionHistory id={data.id} />
          </div>

          <aside className="space-y-6">
            <DetailSection
              description="Current operating state, renewal outcome, and audit dates."
              title="Status & lifecycle"
            >
              <DetailItem
                label="Current status"
                value={
                  <span className={statusClassNameMap[data.status]}>
                    {data.status}
                  </span>
                }
              />
              <DetailItem label="Renewal summary" value={renewalSummary} />
              <DetailItem
                label="Created"
                value={dateFormatter.format(new Date(data.createdAt))}
              />
              <DetailItem
                label="Updated"
                value={dateFormatter.format(new Date(data.updatedAt))}
              />
            </DetailSection>

            {canMutateBilling ? (
              <section className="rounded-[1.5rem] border border-[var(--color-border)] bg-[var(--color-surface)] p-4 sm:p-6">
                <div className="space-y-2">
                  <h3 className="text-xl font-semibold tracking-tight text-slate-950">
                    Subscription actions
                  </h3>
                  <p className="text-sm leading-6 text-slate-600">
                    {getActionsDescription()}
                  </p>
                </div>

                {errorMessage ? (
                  <p className="mt-5 text-sm text-red-600" role="alert">
                    {errorMessage}
                  </p>
                ) : null}

                {serviceChange ? (
                  <div className="mt-5">
                    <ServiceChangePanel
                      change={serviceChange}
                      onClose={() => setServiceChange(null)}
                      subscriptionId={data.id}
                    />
                  </div>
                ) : cancelMode ? (
                  <div className="mt-5">
                    <ConfirmActionPanel
                      {...confirmations[cancelMode]}
                      confirmLabel="Confirm"
                      isLoading={isCanceling || isUndoing || isKeeping}
                      onCancel={() => setCancelMode(null)}
                      onConfirm={handleConfirm}
                    />
                  </div>
                ) : showCancelActions ? (
                  <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
                    {data.isReplaced || data.isUpcoming ? null : (
                      <button
                        className="rounded-xl border border-violet-200 bg-violet-50 px-4 py-3 text-sm font-medium text-violet-800 transition hover:bg-violet-100 disabled:cursor-not-allowed disabled:opacity-60"
                        disabled={isCanceling}
                        onClick={() =>
                          setServiceChange(isSuspended ? "resume" : "suspend")
                        }
                        type="button"
                      >
                        {isSuspended ? "Resume" : "Suspend"}
                      </button>
                    )}

                    {canScheduleCancellation ? (
                      <button
                        className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm font-medium text-amber-800 transition hover:bg-amber-100 disabled:cursor-not-allowed disabled:opacity-60"
                        disabled={isCanceling}
                        onClick={() => setCancelMode("period_end")}
                        type="button"
                      >
                        Cancel at period end
                      </button>
                    ) : null}

                    {canUndoCancellation ? (
                      <button
                        className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-800 transition hover:bg-emerald-100"
                        onClick={() => setCancelMode("undo")}
                        type="button"
                      >
                        Undo cancellation
                      </button>
                    ) : null}

                    {data.isReplaced ? (
                      <button
                        className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-800 transition hover:bg-emerald-100"
                        onClick={() => setCancelMode("keep")}
                        type="button"
                      >
                        Keep
                      </button>
                    ) : null}

                    {canImmediatelyCancel ? (
                      <button
                        className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-700 transition hover:bg-red-100 disabled:cursor-not-allowed disabled:opacity-60"
                        disabled={isCanceling}
                        onClick={() => setCancelMode("immediate")}
                        type="button"
                      >
                        Cancel immediately
                      </button>
                    ) : null}
                  </div>
                ) : (
                  <p className="mt-5 text-sm leading-6 text-slate-600">
                    No subscription actions are currently available for this
                    status.
                  </p>
                )}
              </section>
            ) : null}
          </aside>
        </div>
      </section>
    </main>
  );
}

type DetailSectionProps = {
  children: ReactNode;
  description: string;
  title: string;
};

function DetailSection({ children, description, title }: DetailSectionProps) {
  return (
    <section className="rounded-[1.5rem] border border-[var(--color-border)] bg-[var(--color-surface)] p-4 sm:p-6">
      <div className="space-y-2">
        <h3 className="text-xl font-semibold tracking-tight text-slate-950">
          {title}
        </h3>
        <p className="text-sm leading-6 text-slate-600">{description}</p>
      </div>

      <dl className="mt-5 divide-y divide-[var(--color-border)] rounded-[1.25rem] border border-[var(--color-border)] bg-white">
        {children}
      </dl>
    </section>
  );
}

type DetailItemProps = {
  label: string;
  value: ReactNode;
};

function DetailItem({ label, value }: DetailItemProps) {
  return (
    <div className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
      <dt className="text-sm font-medium text-slate-500">{label}</dt>
      <dd className="text-sm font-semibold text-slate-950 sm:text-right">
        {value}
      </dd>
    </div>
  );
}

type StatePanelProps = {
  title: string;
  message: string;
};

function StatePanel({ title, message }: StatePanelProps) {
  return (
    <main className="pb-8 pt-2">
      <section className="w-full rounded-[2rem] border border-[var(--color-border)] bg-white/90 p-5 sm:p-8 shadow-[0_24px_80px_rgba(15,23,42,0.08)] backdrop-blur">
        <div className="space-y-3">
          <p className="text-sm font-medium uppercase tracking-[0.24em] text-[var(--color-accent)]">
            Subscriptions
          </p>
          <h2 className="text-2xl sm:text-4xl font-semibold tracking-tight text-slate-950">
            {title}
          </h2>
          <p className="text-base leading-7 text-slate-600">{message}</p>
        </div>
      </section>
    </main>
  );
}
