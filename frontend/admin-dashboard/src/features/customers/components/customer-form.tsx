"use client";

import { useState } from "react";

import type { MessageKey } from "@/i18n/create-i18n";
import { useI18n } from "@/i18n/i18n";
import { CountrySelect } from "@/components/admin/country-select";
import {
  CheckboxField,
  FormError,
  FormField,
  SelectField,
  SubmitButton,
} from "@/components/admin/form-field";
import { useFormSubmit } from "@/components/admin/use-form-submit";
import {
  useCreateCustomerMutation,
  useUpdateCustomerMutation,
} from "@/features/customers/customers-api";
import { vatTreatmentLabels } from "@/features/customers/legal-identity";
import type {
  Customer,
  CustomerInput,
  VatTreatment,
} from "@/features/customers/types";

type CustomerFormProps = {
  /** The one to change. A new one is created when absent. */
  customer?: Customer;
  onSaved: (message: string) => void;
};

export function CustomerForm({ customer, onSaved }: CustomerFormProps) {
  const { t } = useI18n();
  const [values, setValues] = useState({
    name: customer?.name ?? "",
    email: customer?.email ?? "",
    siren: customer?.siren ?? "",
    vatNumber: customer?.vatNumber ?? "",
    addressLine1: customer?.addressLine1 ?? "",
    addressLine2: customer?.addressLine2 ?? "",
    postalCode: customer?.postalCode ?? "",
    city: customer?.city ?? "",
    country: customer ? (customer.country ?? "") : "FR",
    electronicAddress: customer?.electronicAddress ?? "",
  });
  const [vatTreatment, setVatTreatment] = useState<VatTreatment>(
    customer?.vatTreatment ?? "DOMESTIC",
  );
  const [locale, setLocale] = useState(customer?.locale ?? "fr");
  const [areRemindersEnabled, setAreRemindersEnabled] = useState(
    customer?.areRemindersEnabled ?? true,
  );
  const [createCustomer, creation] = useCreateCustomerMutation();
  const [updateCustomer, update] = useUpdateCustomerMutation();
  const { errorMessage, handleSubmit } = useFormSubmit(async () => {
    const input: CustomerInput = {
      name: values.name.trim(),
      email: values.email.trim(),
      siren: values.siren.trim() || null,
      vatNumber: values.vatNumber.trim() || null,
      addressLine1: values.addressLine1.trim() || null,
      addressLine2: values.addressLine2.trim() || null,
      postalCode: values.postalCode.trim() || null,
      city: values.city.trim() || null,
      country: values.country.trim().toUpperCase() || null,
      vatTreatment,
      electronicAddress: values.electronicAddress.trim() || null,
      locale,
      areRemindersEnabled,
    };

    if (customer) {
      await updateCustomer({ id: customer.id, ...input }).unwrap();
      return t("Customer updated.");
    }

    await createCustomer(input).unwrap();
    return t("Customer created.");
  }, onSaved);

  const bind = (field: keyof typeof values) => ({
    onChange: (value: string) =>
      setValues((current) => ({ ...current, [field]: value })),
    value: values[field],
  });

  return (
    <form className="space-y-5" onSubmit={handleSubmit}>
      <FormField label={t("Name")} maxLength={120} required {...bind("name")} />
      <FormField
        label={t("Email")}
        maxLength={190}
        required
        type="email"
        {...bind("email")}
      />
      <SelectField
        label={t("Language of their invoices and emails")}
        onChange={setLocale}
        options={[
          { label: t("Français"), value: "fr" },
          { label: t("English"), value: "en" },
        ]}
        value={locale}
      />
      <CheckboxField
        checked={areRemindersEnabled}
        hint={t("On the days chosen in the settings, if there are any.")}
        label={t("Send them the automatic payment reminders")}
        onChange={setAreRemindersEnabled}
      />

      <h3 className="border-t border-[var(--color-border)] pt-5 text-lg font-semibold text-slate-950">
        {t("Address")}
      </h3>
      <FormField
        label={t("Address")}
        maxLength={200}
        {...bind("addressLine1")}
      />
      <FormField
        label={t("Address, second line")}
        maxLength={200}
        {...bind("addressLine2")}
      />
      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
        <FormField
          label={t("Postal code")}
          maxLength={20}
          {...bind("postalCode")}
        />
        <FormField label={t("City")} maxLength={100} {...bind("city")} />
      </div>
      <label className="block space-y-2 text-sm font-medium text-slate-700">
        <span>{t("Country")}</span>
        <CountrySelect
          className="w-full rounded-xl border border-[var(--color-border)] bg-white px-4 py-3 text-sm font-normal text-slate-950 outline-none transition focus:border-[var(--color-accent)]"
          {...bind("country")}
        />
      </label>

      <h3 className="border-t border-[var(--color-border)] pt-5 text-lg font-semibold text-slate-950">
        {t("Company and VAT")}
      </h3>
      <FormField
        hint={t("9 digits, for a French company.")}
        inputMode="numeric"
        label="SIREN"
        {...bind("siren")}
      />
      <FormField
        hint={t("Required for the reverse charge.")}
        label={t("VAT number")}
        placeholder="FR40303265045"
        {...bind("vatNumber")}
      />
      <SelectField
        label={t("VAT on their invoices")}
        onChange={setVatTreatment}
        options={(
          Object.entries(vatTreatmentLabels) as [VatTreatment, MessageKey][]
        ).map(([value, label]) => ({ label: t(label), value }))}
        value={vatTreatment}
      />
      <FormField
        hint={t(
          "Where their electronic invoices go. Their SIREN when empty, which is right for most companies.",
        )}
        label={t("Electronic invoicing address")}
        maxLength={125}
        {...bind("electronicAddress")}
      />

      <FormError message={errorMessage} />
      <SubmitButton isLoading={creation.isLoading || update.isLoading}>
        {customer ? t("Save changes") : t("Create customer")}
      </SubmitButton>
    </form>
  );
}
