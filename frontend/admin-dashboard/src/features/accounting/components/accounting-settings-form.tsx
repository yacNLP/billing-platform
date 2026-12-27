"use client";

import { useState } from "react";

import type { MessageKey } from "@/i18n/create-i18n";
import { useI18n } from "@/i18n/i18n";
import {
  FormError,
  FormField,
  SubmitButton,
} from "@/components/admin/form-field";
import { useFormSubmit } from "@/components/admin/use-form-submit";
import { useUpdateAccountingSettingsMutation } from "@/features/accounting/accounting-api";
import type { AccountingSettings } from "@/features/accounting/types";

type Field = {
  hint?: MessageKey;
  label: MessageKey;
  name: keyof AccountingSettings;
};

const ACCOUNTS: Field[] = [
  { name: "customersAccount", label: "Customers account" },
  { name: "salesAccount", label: "Sales account" },
  {
    name: "salesAbroadAccount",
    label: "Sales abroad account",
    hint: "For the customers billed without VAT because they are abroad.",
  },
  { name: "taxAccount", label: "Collected VAT account" },
  { name: "bankAccount", label: "Bank account in the books" },
  {
    name: "onlinePaymentsAccount",
    label: "Online payments account",
    hint: "What Stripe holds before it reaches your bank. The transfers to the bank are not in the export.",
  },
  { name: "feesAccount", label: "Online payment fees account" },
];
const JOURNALS: Field[] = [
  { name: "salesJournal", label: "Sales journal" },
  { name: "bankJournal", label: "Bank journal" },
];

export function AccountingSettingsForm({
  onSaved,
  settings,
}: {
  onSaved: (message: string) => void;
  settings: AccountingSettings;
}) {
  const { t } = useI18n();
  const [values, setValues] = useState(settings);
  const [update, { isLoading }] = useUpdateAccountingSettingsMutation();
  const { errorMessage, handleSubmit } = useFormSubmit(async () => {
    await update(values).unwrap();
    return t("Accounts saved. The next exports use them.");
  }, onSaved);
  const renderField = ({ hint, label, name }: Field, maxLength: number) => (
    <FormField
      hint={hint ? t(hint) : undefined}
      key={name}
      label={t(label)}
      maxLength={maxLength}
      onChange={(value) => setValues({ ...values, [name]: value })}
      required
      value={values[name]}
    />
  );

  return (
    <form className="space-y-5" onSubmit={handleSubmit}>
      <p className="text-sm leading-6 text-slate-600">
        {t(
          "Ask your accountant for these numbers: they must exist in the accounting software.",
        )}
      </p>
      {ACCOUNTS.map((field) => renderField(field, 20))}
      <div className="grid gap-5 sm:grid-cols-2">
        {JOURNALS.map((field) => renderField(field, 6))}
      </div>
      <FormError message={errorMessage} />
      <SubmitButton isLoading={isLoading}>
        {t("Save the accounts")}
      </SubmitButton>
    </form>
  );
}
