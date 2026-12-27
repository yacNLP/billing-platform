"use client";

import { FormField, SelectField } from "@/components/admin/form-field";
import type { DiscountDraft } from "@/features/subscriptions/discounts";
import { useI18n } from "@/i18n/i18n";

type DiscountFieldsProps = {
  /** Null until a plan is chosen. */
  currency: string | null;
  disabled?: boolean;
  isRequired?: boolean;
  onChange: (discount: DiscountDraft) => void;
  value: DiscountDraft;
};

export function DiscountFields({
  currency,
  disabled,
  isRequired = false,
  onChange,
  value,
}: DiscountFieldsProps) {
  const { t } = useI18n();

  return (
    <>
      <SelectField
        disabled={disabled}
        label={t("Discount")}
        onChange={(kind) => onChange({ ...value, kind, value: "" })}
        options={[
          ...(isRequired
            ? []
            : [{ label: t("No discount"), value: "NONE" as const }]),
          { label: t("Percentage"), value: "RATE" },
          { label: t("Fixed amount for each period"), value: "AMOUNT" },
        ]}
        value={value.kind}
      />
      {value.kind === "NONE" ? null : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <FormField
            disabled={disabled}
            inputMode="decimal"
            label={
              value.kind === "RATE"
                ? t("Percentage (%) *")
                : currency
                  ? t("Amount excl. VAT ({currency}) *", { currency })
                  : t("Amount excl. VAT *")
            }
            onChange={(next) => onChange({ ...value, value: next })}
            required
            value={value.value}
          />
          <FormField
            disabled={disabled}
            hint={t("Until you end it if left empty.")}
            inputMode="numeric"
            label={t("Number of periods")}
            onChange={(periods) => onChange({ ...value, periods })}
            value={value.periods}
          />
        </div>
      )}
    </>
  );
}
