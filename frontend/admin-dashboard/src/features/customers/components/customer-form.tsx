"use client";

import { useState } from "react";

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

const countryNames = new Intl.DisplayNames("en", { type: "region" });

export function countryName(code: string): string {
  return countryNames.of(code) ?? code;
}

type CustomerFormProps = {
  /** The one to change. A new one is created when absent. */
  customer?: Customer;
  onSaved: (message: string) => void;
};

export function CustomerForm({ customer, onSaved }: CustomerFormProps) {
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
      locale,
      areRemindersEnabled,
    };

    if (customer) {
      await updateCustomer({ id: customer.id, ...input }).unwrap();
      return "Customer updated.";
    }

    await createCustomer(input).unwrap();
    return "Customer created.";
  }, onSaved);

  const bind = (field: keyof typeof values) => ({
    onChange: (value: string) =>
      setValues((current) => ({ ...current, [field]: value })),
    value: values[field],
  });

  return (
    <form className="space-y-5" onSubmit={handleSubmit}>
      <FormField label="Name" maxLength={120} required {...bind("name")} />
      <FormField
        label="Email"
        maxLength={190}
        required
        type="email"
        {...bind("email")}
      />
      <SelectField
        label="Language of their invoices and emails"
        onChange={setLocale}
        options={[
          { label: "Français", value: "fr" },
          { label: "English", value: "en" },
        ]}
        value={locale}
      />
      <CheckboxField
        checked={areRemindersEnabled}
        hint="On the days chosen in the settings, if there are any."
        label="Send them the automatic payment reminders"
        onChange={setAreRemindersEnabled}
      />

      <h3 className="border-t border-[var(--color-border)] pt-5 text-lg font-semibold text-slate-950">
        Address
      </h3>
      <FormField label="Address" maxLength={200} {...bind("addressLine1")} />
      <FormField
        label="Address, second line"
        maxLength={200}
        {...bind("addressLine2")}
      />
      <div className="grid gap-5 sm:grid-cols-2">
        <FormField
          label="Postal code"
          maxLength={20}
          {...bind("postalCode")}
        />
        <FormField label="City" maxLength={100} {...bind("city")} />
      </div>
      <FormField
        hint="Two letters: FR for France, BE for Belgium."
        label="Country code"
        maxLength={2}
        {...bind("country")}
      />

      <h3 className="border-t border-[var(--color-border)] pt-5 text-lg font-semibold text-slate-950">
        Company and VAT
      </h3>
      <FormField
        hint="9 digits, for a French company."
        inputMode="numeric"
        label="SIREN"
        {...bind("siren")}
      />
      <FormField
        hint="Required for the reverse charge."
        label="VAT number"
        placeholder="FR40303265045"
        {...bind("vatNumber")}
      />
      <SelectField
        label="VAT on their invoices"
        onChange={setVatTreatment}
        options={(
          Object.entries(vatTreatmentLabels) as [VatTreatment, string][]
        ).map(([value, label]) => ({ label, value }))}
        value={vatTreatment}
      />

      <FormError message={errorMessage} />
      <SubmitButton isLoading={creation.isLoading || update.isLoading}>
        {customer ? "Save changes" : "Create customer"}
      </SubmitButton>
    </form>
  );
}
