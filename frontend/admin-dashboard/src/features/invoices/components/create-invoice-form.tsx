"use client";

import { useState } from "react";

import { MissingDetailsNotice } from "@/features/invoices/components/missing-details-notice";
import { useI18n } from "@/i18n/i18n";
import {
  FormError,
  FormField,
  SubmitButton,
} from "@/components/admin/form-field";
import { useFormSubmit } from "@/components/admin/use-form-submit";
import { useGetCustomerByIdQuery } from "@/features/customers/customers-api";
import { getMissingMentions } from "@/features/customers/legal-identity";
import {
  InvoiceLinesEditor,
  toInvoiceLine,
  type LineDraft,
  type VatMode,
} from "@/features/invoices/components/invoice-lines-editor";
import { useCreateInvoiceMutation } from "@/features/invoices/invoices-api";
import { SubscriptionSelect } from "@/features/subscriptions/components/subscription-select";
import { isInTrial } from "@/features/subscriptions/trial";
import type { Subscription } from "@/features/subscriptions/types";
import { useGetTenantSettingsQuery } from "@/features/tenant-settings/tenant-settings-api";
import { toAmountInput } from "@/lib/money";

const toDateInput = (value: string | Date) =>
  new Date(value).toISOString().slice(0, 10);
/**
 * The periods of a subscription all change at the same time of the day. Midnight
 * would overlap the previous one.
 */
const atTimeOf = (day: string, period: string) =>
  `${day}T${new Date(period).toISOString().slice(11)}`;
const toIsoDate = (value: string) => `${value}T00:00:00.000Z`;

function addDays(days: number): string {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + days);

  return toDateInput(date);
}

const NO_DATES = { periodStart: "", periodEnd: "", issuedAt: "", dueAt: "" };

type CreateInvoiceFormProps = { onCreated: () => void };

export function CreateInvoiceForm({ onCreated }: CreateInvoiceFormProps) {
  const { formatDate, t } = useI18n();
  const [subscription, setSubscription] = useState<Subscription | null>(null);
  const [lines, setLines] = useState<LineDraft[]>([]);
  const [dates, setDates] = useState(NO_DATES);
  const { data: settings } = useGetTenantSettingsQuery();
  const { data: customer } = useGetCustomerByIdQuery(
    subscription?.customerId ?? 0,
    { skip: !subscription },
  );
  const [createInvoice, { isLoading }] = useCreateInvoiceMutation();
  // An invoice is always in the currency of its subscription.
  const currency = subscription?.currencySnapshot ?? "";
  const vatMode: VatMode = !settings?.vatRegime
    ? "NONE"
    : settings.vatRegime === "STANDARD" && customer?.vatTreatment === "DOMESTIC"
      ? "TYPED"
      : "ZERO";
  // The rest is asked for by the notice of the form.
  const missing = customer
    ? getMissingMentions(customer).filter((mention) => mention === "SIREN")
    : [];
  const { errorMessage, handleSubmit } = useFormSubmit(async () => {
    if (!subscription) {
      throw new Error(t("Please select a subscription."));
    }

    const newLines = lines.map((line) =>
      toInvoiceLine(line, currency, vatMode),
    );
    const validLines = newLines.filter((line) => line !== null);

    if (validLines.length < newLines.length) {
      throw new Error(
        t(
          "Each line needs a description, a whole quantity, a valid price, a discount lower than this price and a VAT rate above 0.",
        ),
      );
    }

    if (dates.periodEnd <= dates.periodStart) {
      throw new Error(t("Period end must be after period start."));
    }

    if (dates.dueAt < dates.issuedAt) {
      throw new Error(t("Due date must be on or after issued date."));
    }

    await createInvoice({
      subscriptionId: subscription.id,
      customerId: subscription.customerId,
      lines: validLines,
      currency,
      periodStart: atTimeOf(dates.periodStart, subscription.currentPeriodStart),
      periodEnd: atTimeOf(dates.periodEnd, subscription.currentPeriodEnd),
      issuedAt: toIsoDate(dates.issuedAt),
      dueAt: toIsoDate(dates.dueAt),
    }).unwrap();

    return "";
  }, onCreated);

  function handleSubscriptionChange(next: Subscription | null) {
    setSubscription(next);

    if (!next) {
      setLines([]);
      setDates(NO_DATES);
      return;
    }

    setLines([
      {
        key: 1,
        description: next.plan.name,
        quantity: String(next.price.quantity),
        unitAmount: toAmountInput(next.price.unitAmount, next.currencySnapshot),
        discount: next.price.discountAmount
          ? toAmountInput(next.price.discountAmount, next.currencySnapshot)
          : "",
        vatRate: String((settings?.vatRate ?? 2000) / 100),
      },
    ]);
    // A free trial cannot be billed: only what follows it can.
    setDates({
      periodStart: toDateInput(
        isInTrial(next) ? next.trialEnd : next.currentPeriodStart,
      ),
      periodEnd: isInTrial(next) ? "" : toDateInput(next.currentPeriodEnd),
      issuedAt: addDays(0),
      dueAt: addDays(settings?.paymentTerms ?? 7),
    });
  }

  const bindDate = (field: keyof typeof NO_DATES) => ({
    disabled: isLoading,
    onChange: (value: string) =>
      setDates((current) => ({ ...current, [field]: value })),
    required: true,
    type: "date",
    value: dates[field],
  });
  const hasOtherPeriod =
    subscription !== null &&
    !isInTrial(subscription) &&
    (dates.periodStart !== toDateInput(subscription.currentPeriodStart) ||
      dates.periodEnd !== toDateInput(subscription.currentPeriodEnd));

  return (
    <form className="space-y-5" onSubmit={handleSubmit}>
      <MissingDetailsNotice customer={subscription?.customer} />
      <SubscriptionSelect
        disabled={isLoading}
        id="invoice-subscription"
        label={t("Subscription *")}
        onChange={handleSubscriptionChange}
        placeholder={t("Search by customer, plan or number")}
        required
        // A past due subscription keeps its service, so it is still billed.
        status="ACTIVE,PAST_DUE"
        value={subscription}
      />

      {subscription ? (
        <>
          {missing.length > 0 ? (
            <Notice>
              {t(
                "{name} has no {mentions}. An issued invoice cannot be changed: complete the customer first.",
                {
                  name: subscription.customer.name,
                  mentions: missing.map((mention) => t(mention)).join(", "),
                },
              )}
            </Notice>
          ) : null}
          <InvoiceLinesEditor
            currency={currency}
            lines={lines}
            onChange={setLines}
            vatMode={vatMode}
          />

          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
            <FormField
              label={t("Period start *")}
              {...bindDate("periodStart")}
            />
            <FormField label={t("Period end *")} {...bindDate("periodEnd")} />
          </div>
          {isInTrial(subscription) ? (
            <Notice>
              {t(
                "This subscription is in a free trial until {trialEnd}. The trial cannot be billed, and the first paid period is invoiced automatically.",
                { trialEnd: formatDate(subscription.trialEnd) },
              )}
            </Notice>
          ) : null}
          {hasOtherPeriod ? (
            <Notice>
              {t(
                "This period differs from the subscription period. Use only for a manual adjustment; overlapping invoices will be rejected.",
              )}
            </Notice>
          ) : null}
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
            <FormField
              label={t("Issued at *")}
              max={vatMode === "NONE" ? undefined : addDays(0)}
              {...bindDate("issuedAt")}
            />
            <FormField label={t("Due at *")} {...bindDate("dueAt")} />
          </div>
        </>
      ) : null}

      <FormError message={errorMessage} />
      <SubmitButton isLoading={isLoading}>{t("Create invoice")}</SubmitButton>
    </form>
  );
}

function Notice({ children }: { children: React.ReactNode }) {
  return (
    <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm leading-6 text-amber-900">
      {children}
    </p>
  );
}
