"use client";

import { useState } from "react";

import {
  CheckboxField,
  FormError,
  FormField,
  SubmitButton,
} from "@/components/admin/form-field";
import { useFormSubmit } from "@/components/admin/use-form-submit";
import { useSaveEInvoicingAccountMutation } from "@/features/e-invoicing/e-invoicing-api";
import type { EInvoicingAccount } from "@/features/e-invoicing/types";
import { useI18n } from "@/i18n/i18n";

type EInvoicingAccountFormProps = {
  account: EInvoicingAccount | null;
  onSaved: (message: string) => void;
  platformName: string;
};

export function EInvoicingAccountForm({
  account,
  onSaved,
  platformName,
}: EInvoicingAccountFormProps) {
  const { t } = useI18n();
  const [clientId, setClientId] = useState(account?.clientId ?? "");
  const [clientSecret, setClientSecret] = useState("");
  const [organizationId, setOrganizationId] = useState(
    account?.organizationId ?? "",
  );
  const [electronicAddress, setElectronicAddress] = useState(
    account?.electronicAddress ?? "",
  );
  const [isAutomatic, setIsAutomatic] = useState(account?.isAutomatic ?? false);
  const [save, { isLoading }] = useSaveEInvoicingAccountMutation();
  const needsSecret = clientId.trim() !== account?.clientId;
  const { errorMessage, handleSubmit } = useFormSubmit(async () => {
    await save({
      clientId: clientId.trim(),
      ...(clientSecret && { clientSecret }),
      organizationId: organizationId.trim() || null,
      electronicAddress: electronicAddress.trim() || null,
      isAutomatic,
    }).unwrap();

    return account
      ? t("Electronic invoicing updated.")
      : t("Electronic invoicing connected.");
  }, onSaved);

  return (
    <form autoComplete="off" className="space-y-5" onSubmit={handleSubmit}>
      <p className="text-sm leading-6 text-slate-600">
        {t(
          "Open an account at {platformName}, then create an API access there: it gives the identifier and the secret asked for here.",
          { platformName },
        )}
      </p>
      <FormField
        label={t("API identifier (client ID)")}
        maxLength={200}
        onChange={setClientId}
        required
        value={clientId}
      />
      <FormField
        autoComplete="new-password"
        hint={
          needsSecret
            ? t("Stored encrypted. Nobody can read it afterwards.")
            : t("Leave empty to keep the current one.")
        }
        label={t("API secret (client secret)")}
        maxLength={500}
        onChange={setClientSecret}
        required={needsSecret}
        type="password"
        value={clientSecret}
      />
      <FormField
        hint={t("Only if the platform gave you one for this company.")}
        label={t("Organization identifier")}
        maxLength={100}
        onChange={setOrganizationId}
        value={organizationId}
      />
      <FormField
        hint={t("Your SIREN when empty.")}
        label={t("Electronic address of your company")}
        maxLength={125}
        onChange={setElectronicAddress}
        value={electronicAddress}
      />
      <CheckboxField
        checked={isAutomatic}
        hint={t(
          "From now on. The documents already issued are sent one by one, from their page.",
        )}
        label={t("Send every new invoice and credit note automatically")}
        onChange={setIsAutomatic}
      />
      <FormError message={errorMessage} />
      <SubmitButton isLoading={isLoading} loadingLabel={t("Checking...")}>
        {account ? t("Save changes") : t("Connect")}
      </SubmitButton>
    </form>
  );
}
