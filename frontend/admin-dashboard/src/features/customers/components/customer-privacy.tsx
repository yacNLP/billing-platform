"use client";

import { useState } from "react";

import { useI18n } from "@/i18n/i18n";
import { AdminDrawer } from "@/components/admin/admin-drawer";
import {
  FormError,
  FormField,
  SubmitButton,
} from "@/components/admin/form-field";
import { useToast } from "@/components/admin/toast-provider";
import { useFormSubmit } from "@/components/admin/use-form-submit";
import { useAnonymizeCustomerMutation } from "@/features/customers/customers-api";
import type { Customer } from "@/features/customers/types";
import { useExport } from "@/features/data-export/use-export";

/** To answer a customer about their personal data. */
export function CustomerPrivacy({ customer }: { customer: Customer }) {
  const { t } = useI18n();
  const [isOpen, setIsOpen] = useState(false);
  const { showToast } = useToast();
  const { isLoading, save } = useExport();

  return (
    <section className="rounded-[1.5rem] border border-[var(--color-border)] bg-[var(--color-surface)] p-4 sm:p-6">
      <h3 className="text-xl font-semibold tracking-tight text-slate-950">
        {t("Personal data")}
      </h3>
      <p className="mt-2 text-sm leading-6 text-slate-600">
        {t(
          "To answer a customer who asks for their data, or for their erasure.",
        )}
      </p>
      <div className="mt-5 flex flex-wrap gap-3">
        <button
          className="rounded-xl border border-[var(--color-border)] bg-white px-4 py-3 text-sm font-medium text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
          disabled={isLoading}
          onClick={() =>
            save(
              { path: `/customers/${customer.id}/personal-data` },
              `customer-${customer.id}.json`,
            )
          }
          type="button"
        >
          {isLoading ? t("Exporting...") : t("Download their data")}
        </button>
        {customer.anonymizedAt ? null : (
          <button
            className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-700 transition hover:bg-red-100"
            onClick={() => setIsOpen(true)}
            type="button"
          >
            {t("Anonymize")}
          </button>
        )}
      </div>

      <AdminDrawer
        description={t(
          "Their name, email, address and identifiers are erased for good. The invoices already issued keep them, since a company has to store its invoices unchanged.",
        )}
        isOpen={isOpen}
        onClose={() => setIsOpen(false)}
        title={t("Anonymize this customer")}
      >
        <AnonymizeForm
          customer={customer}
          onSaved={(message) => {
            setIsOpen(false);
            showToast(message);
          }}
        />
      </AdminDrawer>
    </section>
  );
}

function AnonymizeForm({
  customer,
  onSaved,
}: {
  customer: Customer;
  onSaved: (message: string) => void;
}) {
  const { t } = useI18n();
  const [email, setEmail] = useState("");
  const [anonymize, { isLoading }] = useAnonymizeCustomerMutation();
  const { errorMessage, handleSubmit } = useFormSubmit(async () => {
    await anonymize({ id: customer.id, email: email.trim() }).unwrap();
    return t("Customer anonymized.");
  }, onSaved);

  return (
    <form className="space-y-5" onSubmit={handleSubmit}>
      <FormField
        autoComplete="off"
        hint={t("This cannot be undone. Type {email} to confirm.", {
          email: customer.email,
        })}
        label={t("Email of the customer")}
        onChange={setEmail}
        required
        value={email}
      />
      <FormError message={errorMessage} />
      <SubmitButton isLoading={isLoading}>
        {t("Anonymize for good")}
      </SubmitButton>
    </form>
  );
}
