"use client";

import { useState } from "react";

import { ConfirmActionPanel } from "@/components/admin/confirm-action-panel";
import { useToast } from "@/components/admin/toast-provider";
import { formatPricing } from "@/features/plans/pricing";
import {
  Badge,
  DetailRow,
  DetailRows,
  portalButtonClassName,
  PortalMessage,
  PortalSection,
  usePortal,
  type Tone,
} from "@/features/portal/components/portal-ui";
import {
  useCancelSubscriptionMutation,
  useGetSubscriptionsQuery,
  useUndoCancellationMutation,
} from "@/features/portal/portal-api";
import type { PortalSubscription } from "@/features/portal/types";
import type { MessageKey } from "@/i18n/create-i18n";
import { useI18n } from "@/i18n/i18n";

export function PortalSubscriptions() {
  const { t } = useI18n();
  const { data, isError } = useGetSubscriptionsQuery();

  if (!data || data.length === 0) {
    return (
      <PortalSection title={t("Subscriptions")}>
        <PortalMessage>
          {data
            ? t("You have no subscription.")
            : isError
              ? t("Try again in a moment.")
              : t("Loading...")}
        </PortalMessage>
      </PortalSection>
    );
  }

  return data.map((subscription) => (
    <Subscription key={subscription.id} subscription={subscription} />
  ));
}

function Subscription({ subscription }: { subscription: PortalSubscription }) {
  const i18n = useI18n();
  const { formatDate, getErrorMessage, t } = i18n;
  const { company } = usePortal();
  const { showToast } = useToast();
  const [isConfirming, setIsConfirming] = useState(false);
  const [cancel, { isLoading: isCanceling }] = useCancelSubscriptionMutation();
  const [undo, { isLoading: isUndoing }] = useUndoCancellationMutation();
  const {
    currency,
    currentPeriodEnd,
    currentPeriodStart,
    id,
    interval,
    intervalCount,
    nextPrice,
    price,
  } = subscription;
  const isEnded = ["CANCELED", "EXPIRED"].includes(subscription.status);
  const [status, tone] = describe(subscription);
  const pricing = ({ amount }: { amount: number }) =>
    formatPricing({ amount, currency, interval, intervalCount }, i18n);

  async function run(action: () => Promise<void>, message: MessageKey) {
    try {
      await action();
      setIsConfirming(false);
      showToast(t(message));
    } catch (error) {
      showToast(getErrorMessage(error, t("Try again in a moment.")), "error");
    }
  }

  return (
    <PortalSection
      action={<Badge tone={tone}>{t(status)}</Badge>}
      title={`${subscription.productName} · ${subscription.planName}`}
    >
      <DetailRows>
        {subscription.quantity > 1 ? (
          <DetailRow label={t("Quantity")} value={subscription.quantity} />
        ) : null}
        <DetailRow label={t("Price excl. VAT")} value={pricing(price)} />
        {nextPrice && nextPrice.amount !== price.amount ? (
          <DetailRow
            label={t("Price of the next period, excl. VAT")}
            value={pricing(nextPrice)}
          />
        ) : null}
        <DetailRow
          label={t("Since")}
          value={formatDate(subscription.startDate)}
        />
        {isEnded ? (
          subscription.endedAt ? (
            <DetailRow
              label={t("Ended on")}
              value={formatDate(subscription.endedAt)}
            />
          ) : null
        ) : (
          <>
            <DetailRow
              label={t("Current period")}
              value={`${formatDate(currentPeriodStart)} – ${formatDate(currentPeriodEnd)}`}
            />
            {nextPrice ? (
              <DetailRow
                label={t("Next renewal")}
                value={formatDate(currentPeriodEnd)}
              />
            ) : null}
          </>
        )}
      </DetailRows>

      {subscription.cancelAtPeriodEnd && !isEnded ? (
        <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm leading-6 text-amber-900">
          {t("This subscription ends on {date} and will not renew.", {
            date: formatDate(currentPeriodEnd),
          })}
        </p>
      ) : null}

      {subscription.canUndoCancellation ? (
        <button
          className={portalButtonClassName}
          disabled={isUndoing}
          onClick={() =>
            run(() => undo(id).unwrap(), "Your subscription goes on.")
          }
          type="button"
        >
          {t("Keep my subscription")}
        </button>
      ) : null}

      {subscription.canCancel ? (
        isConfirming ? (
          <ConfirmActionPanel
            cancelLabel={t("Keep my subscription")}
            confirmLabel={t("End my subscription")}
            isLoading={isCanceling}
            message={t(
              "It goes on until {date}, then stops. {company} is told. The invoices already issued remain due.",
              { company: company.name, date: formatDate(currentPeriodEnd) },
            )}
            onCancel={() => setIsConfirming(false)}
            onConfirm={() =>
              run(() => cancel(id).unwrap(), "Your request is recorded.")
            }
            title={t("End this subscription?")}
          />
        ) : (
          <button
            className={portalButtonClassName}
            onClick={() => setIsConfirming(true)}
            type="button"
          >
            {t("End my subscription")}
          </button>
        )
      ) : null}
    </PortalSection>
  );
}

function describe({
  isUpcoming,
  status,
}: PortalSubscription): [MessageKey, Tone] {
  switch (status) {
    case "CANCELED":
    case "EXPIRED":
      return ["Ended", "neutral"];
    case "SUSPENDED":
      return ["Service suspended", "bad"];
    case "PAST_DUE":
      return ["Payment late", "warning"];
    default:
      return isUpcoming ? ["Starts later", "neutral"] : ["Running", "good"];
  }
}
