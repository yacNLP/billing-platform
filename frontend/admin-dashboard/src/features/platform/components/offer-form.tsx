"use client";

import { useState } from "react";

import {
  CheckboxField,
  FormError,
  FormField,
  SelectField,
  SubmitButton,
} from "@/components/admin/form-field";
import { useToast } from "@/components/admin/toast-provider";
import { useFormSubmit } from "@/components/admin/use-form-submit";
import { useSaveOfferMutation } from "@/features/platform/platform-api";
import type { PlatformOffer } from "@/features/platform/types";
import type { Offer } from "@/features/workspace-plan/types";
import { useI18n } from "@/i18n/i18n";
import { toAmountInput, toMinorUnits } from "@/lib/money";

const text = (value: number | null | undefined) =>
  value == null ? "" : String(value);
const limit = (value: string) => (value ? Number(value) : null);

export function OfferForm({
  offer,
  onSaved,
}: {
  offer?: PlatformOffer;
  onSaved: () => void;
}) {
  const { t } = useI18n();
  const { showToast } = useToast();
  const [save, { isLoading }] = useSaveOfferMutation();
  const [values, setValues] = useState({
    code: offer?.code ?? "",
    name: offer?.name ?? "",
    description: offer?.description ?? "",
    descriptionEn: offer?.descriptionEn ?? "",
    stripePriceId: offer?.stripePriceId ?? "",
    amount:
      offer?.amount == null ? "" : toAmountInput(offer.amount, offer.currency),
    currency: offer?.currency ?? "EUR",
    trialDays: text(offer?.trialDays ?? 14),
    maxCustomers: text(offer?.maxCustomers),
    maxMembers: text(offer?.maxMembers),
    position: text(offer?.position ?? 0),
  });
  const [interval, setInterval] = useState<Offer["interval"]>(
    offer?.interval ?? "MONTH",
  );
  const [isPublic, setIsPublic] = useState(offer?.isPublic ?? false);
  const field = (name: keyof typeof values) => ({
    onChange: (value: string) =>
      setValues((current) => ({ ...current, [name]: value })),
    value: values[name],
  });
  const { errorMessage, handleSubmit } = useFormSubmit(
    async () => {
      const currency = values.currency.trim().toUpperCase();
      const amount = values.amount
        ? toMinorUnits(values.amount, currency)
        : null;

      if (values.amount && amount === null) {
        throw new Error(t("Enter a valid amount."));
      }

      await save({
        id: offer?.id,
        body: {
          code: values.code.trim(),
          name: values.name.trim(),
          description: values.description.trim(),
          descriptionEn: values.descriptionEn.trim(),
          stripePriceId: values.stripePriceId.trim() || null,
          amount,
          currency,
          interval,
          trialDays: Number(values.trialDays),
          maxCustomers: limit(values.maxCustomers),
          maxMembers: limit(values.maxMembers),
          position: Number(values.position),
          isPublic,
        },
      }).unwrap();
      return t("Offer saved.");
    },
    (message) => {
      showToast(message);
      onSaved();
    },
  );

  return (
    <form className="space-y-5" onSubmit={handleSubmit}>
      <FormField
        label={t("Name")}
        maxLength={100}
        required
        {...field("name")}
      />
      <FormField
        hint={t(
          "In the link of the sign up. Lowercase letters, digits, hyphens.",
        )}
        label={t("Code")}
        maxLength={40}
        pattern="[a-z0-9\-]{2,40}"
        required
        {...field("code")}
      />
      <FormField
        label={t("Description in French")}
        maxLength={500}
        {...field("description")}
      />
      <FormField
        label={t("Description in English")}
        maxLength={500}
        {...field("descriptionEn")}
      />
      <FormField
        hint={t(
          "Created in the Stripe dashboard. The price, the currency and the period then come from Stripe. Without it, the offer is shown but cannot be bought.",
        )}
        label={t("Stripe price")}
        placeholder="price_..."
        {...field("stripePriceId")}
      />
      {values.stripePriceId ? null : (
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
          <FormField
            hint={t("Empty: on request.")}
            inputMode="decimal"
            label={t("Price, excluding VAT")}
            {...field("amount")}
          />
          <FormField
            label={t("Currency")}
            maxLength={3}
            minLength={3}
            required
            {...field("currency")}
          />
          <SelectField
            label={t("Billing period")}
            onChange={setInterval}
            options={[
              { label: t("Monthly"), value: "MONTH" },
              { label: t("Yearly"), value: "YEAR" },
            ]}
            value={interval}
          />
        </div>
      )}
      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
        <FormField
          hint={t("Empty: no limit.")}
          label={t("Customers at most")}
          min={1}
          type="number"
          {...field("maxCustomers")}
        />
        <FormField
          hint={t("Empty: no limit.")}
          label={t("Members at most")}
          min={1}
          type="number"
          {...field("maxMembers")}
        />
        <FormField
          label={t("Days of free trial")}
          max={90}
          min={1}
          required
          type="number"
          {...field("trialDays")}
        />
        <FormField
          hint={t("The smallest is shown first.")}
          label={t("Position")}
          max={1000}
          min={0}
          required
          type="number"
          {...field("position")}
        />
      </div>
      <CheckboxField
        checked={isPublic}
        hint={t(
          "Shown on the pricing page. From the first published offer, each new company starts with a free trial.",
        )}
        label={t("Published")}
        onChange={setIsPublic}
      />
      <FormError message={errorMessage} />
      <SubmitButton isLoading={isLoading}>{t("Save")}</SubmitButton>
    </form>
  );
}
