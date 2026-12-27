"use client";

import { FormEvent, useState } from "react";

import { useI18n } from "@/i18n/i18n";
import { CountrySelect } from "@/components/admin/country-select";
import { CopyField } from "@/components/admin/copy-field";
import { CheckboxField } from "@/components/admin/form-field";
import { PageHeader } from "@/components/admin/page-header";
import { StatePanel } from "@/components/admin/state-panel";
import { useToast } from "@/components/admin/toast-provider";
import { MissingDetailsNotice } from "@/features/invoices/components/missing-details-notice";
import { selectAuthSession } from "@/features/auth/selectors";
import {
  useGetTenantSettingsQuery,
  useUpdateTenantSettingsMutation,
} from "@/features/tenant-settings/tenant-settings-api";
import {
  AutomationWarning,
  ReminderDays,
} from "@/features/tenant-settings/components/automation-fields";
import { WorkspaceData } from "@/features/workspace/components/workspace-data";
import type {
  OperationCategory,
  TenantSettings,
  VatRegime,
  UpdateTenantSettingsRequest,
} from "@/features/tenant-settings/types";
import { useAppSelector } from "@/store/hooks";

function optionalValue(value: string): string | undefined {
  const trimmed = value.trim();
  return trimmed || undefined;
}

function toFormState(settings: TenantSettings): UpdateTenantSettingsRequest {
  return {
    companyName: settings.companyName,
    billingEmail: settings.billingEmail,
    phone: settings.phone ?? "",
    addressLine1: settings.addressLine1,
    addressLine2: settings.addressLine2 ?? "",
    city: settings.city,
    postalCode: settings.postalCode,
    // Most companies here are French, and an older name is not a code.
    country: settings.country.length === 2 ? settings.country : "FR",
    iban: settings.iban ?? "",
    bic: settings.bic ?? "",
    taxId: settings.taxId ?? "",
    vatNumber: settings.vatNumber ?? "",
    defaultCurrency: settings.defaultCurrency,
    paymentTerms: settings.paymentTerms,
    suspensionDecisionDays: settings.suspensionDecisionDays,
    invoiceFooter: settings.invoiceFooter ?? "",
    siren: settings.siren ?? "",
    legalForm: settings.legalForm ?? "",
    shareCapital: settings.shareCapital ?? "",
    registerCity: settings.registerCity ?? "",
    vatRegime: settings.vatRegime ?? undefined,
    vatRate: settings.vatRate,
    isVatOnDebits: settings.isVatOnDebits,
    operationCategory: settings.operationCategory,
    latePaymentTerms: settings.latePaymentTerms ?? "",
    isAutoSendEnabled: settings.isAutoSendEnabled,
    reminderDays: settings.reminderDays,
    isPortalEnabled: settings.isPortalEnabled,
    canCustomersCancel: settings.canCustomersCancel,
  };
}

function toPayload(formState: UpdateTenantSettingsRequest) {
  return {
    companyName: formState.companyName.trim(),
    billingEmail: formState.billingEmail.trim(),
    phone: optionalValue(formState.phone ?? ""),
    addressLine1: formState.addressLine1.trim(),
    addressLine2: optionalValue(formState.addressLine2 ?? ""),
    city: formState.city.trim(),
    postalCode: formState.postalCode.trim(),
    country: formState.country,
    iban: formState.iban?.trim() || null,
    bic: formState.bic?.trim() || null,
    taxId: optionalValue(formState.taxId ?? ""),
    vatNumber: optionalValue(formState.vatNumber ?? ""),
    defaultCurrency: formState.defaultCurrency.trim().toUpperCase(),
    paymentTerms: Number(formState.paymentTerms),
    suspensionDecisionDays: Number(formState.suspensionDecisionDays),
    invoiceFooter: optionalValue(formState.invoiceFooter ?? ""),
    siren: formState.siren?.trim() || null,
    legalForm: formState.legalForm?.trim() || null,
    shareCapital: formState.shareCapital?.trim() || null,
    registerCity: formState.registerCity?.trim() || null,
    vatRegime: formState.vatRegime,
    vatRate: formState.vatRate,
    isVatOnDebits: formState.isVatOnDebits,
    operationCategory: formState.operationCategory,
    latePaymentTerms: formState.latePaymentTerms?.trim() || null,
    isAutoSendEnabled: formState.isAutoSendEnabled,
    reminderDays: formState.reminderDays,
    isPortalEnabled: formState.isPortalEnabled,
    canCustomersCancel: formState.canCustomersCancel,
  } satisfies UpdateTenantSettingsRequest;
}

export function TenantSettingsForm() {
  const { getErrorMessage, t } = useI18n();
  const session = useAppSelector(selectAuthSession);
  const { showToast } = useToast();
  const { data, error, isLoading } = useGetTenantSettingsQuery();
  const [updateTenantSettings, { isLoading: isSaving }] =
    useUpdateTenantSettingsMutation();
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [isEditing, setIsEditing] = useState(false);
  const [formState, setFormState] =
    useState<UpdateTenantSettingsRequest | null>(null);

  const isReadOnly = !session?.permissions.includes("settings.manage");
  const canEdit = !isReadOnly;
  const isFormDisabled = isReadOnly || !isEditing || isSaving;
  const settings = formState ?? (data ? toFormState(data) : null);

  function updateField<K extends keyof UpdateTenantSettingsRequest>(
    field: K,
    value: UpdateTenantSettingsRequest[K],
  ) {
    if (!settings || isFormDisabled) {
      return;
    }

    setFormState({
      ...settings,
      [field]: value,
    });
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!settings || isFormDisabled) {
      return;
    }

    setErrorMessage(null);
    setSuccessMessage(null);

    const payload = toPayload(settings);

    if (!payload.companyName) {
      setErrorMessage(t("Company name is required."));
      return;
    }

    if (!payload.billingEmail) {
      setErrorMessage(t("Billing email is required."));
      return;
    }

    if (!/^[A-Z]{3}$/.test(payload.defaultCurrency)) {
      setErrorMessage(t("Default currency must use exactly 3 letters."));
      return;
    }

    if (
      !Number.isInteger(payload.paymentTerms) ||
      payload.paymentTerms < 0 ||
      payload.paymentTerms > 120
    ) {
      setErrorMessage(t("Payment terms must be between 0 and 120 days."));
      return;
    }

    if (
      !Number.isInteger(payload.suspensionDecisionDays) ||
      payload.suspensionDecisionDays < 1 ||
      payload.suspensionDecisionDays > 365
    ) {
      setErrorMessage(
        t(
          "The delay before a suspension decision must be between 1 and 365 days.",
        ),
      );
      return;
    }

    try {
      const updated = await updateTenantSettings(payload).unwrap();
      setFormState(toFormState(updated));
      setIsEditing(false);
      setSuccessMessage(t("Settings saved."));
      showToast(t("Settings saved."));
    } catch (error) {
      setSuccessMessage(null);
      setErrorMessage(
        getErrorMessage(error, t("Unable to save the settings.")),
      );
      showToast(t("Unable to save the settings."), "error");
    }
  }

  function handleEdit() {
    setErrorMessage(null);
    setSuccessMessage(null);
    setFormState(settings);
    setIsEditing(true);
  }

  function handleCancel() {
    setErrorMessage(null);
    setSuccessMessage(null);
    setFormState(data ? toFormState(data) : null);
    setIsEditing(false);
  }

  if (isLoading) {
    return (
      <StatePanel
        eyebrow={t("Settings")}
        title={t("Settings of the company")}
        message={t("Loading the settings...")}
      />
    );
  }

  if (error) {
    return (
      <StatePanel
        eyebrow={t("Settings")}
        title={t("Settings of the company")}
        message={t("Unable to load the settings.")}
      />
    );
  }

  if (!settings) {
    return (
      <StatePanel
        eyebrow={t("Settings")}
        title={t("Settings of the company")}
        message={t("No settings found.")}
      />
    );
  }

  return (
    <main className="space-y-6 pb-8 pt-2">
      <section className="w-full rounded-[2rem] border border-[var(--color-border)] bg-white/90 p-5 sm:p-8 shadow-[0_24px_80px_rgba(15,23,42,0.08)] backdrop-blur">
        <PageHeader
          eyebrow={t("Settings")}
          title={t("Settings of the company")}
          description={t(
            "Manage the company information used for billing documents and invoice defaults.",
          )}
        />

        {isReadOnly ? (
          <p className="mt-6 rounded-[1.25rem] border border-amber-200 bg-amber-50 px-4 py-3 text-sm leading-6 text-amber-900">
            {t(
              "Your role is read-only. You can review billing settings, but only an admin can save changes.",
            )}
          </p>
        ) : null}

        {canEdit ? (
          <div className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-[1.25rem] border border-[var(--color-border)] bg-[var(--color-surface-muted)] px-4 py-3">
            <p className="text-sm text-slate-600">
              {isEditing
                ? t("You are editing the settings.")
                : t("Settings are read-only until you choose Edit settings.")}
            </p>
            {!isEditing ? (
              <button
                className="rounded-xl border border-[var(--color-border)] bg-white px-4 py-2 text-sm font-medium text-slate-800 transition hover:border-slate-300 hover:bg-slate-50"
                onClick={handleEdit}
                type="button"
              >
                {t("Edit settings")}
              </button>
            ) : null}
          </div>
        ) : null}

        <div className="mt-6">
          <MissingDetailsNotice />
        </div>

        <form className="mt-8 space-y-6" onSubmit={handleSubmit}>
          <SettingsSection
            description={t(
              "Public company identity shown on billing documents.",
            )}
            title={t("Company identity")}
          >
            <Field label={t("Company name")} required>
              <input
                className={inputClassName}
                disabled={isFormDisabled}
                onChange={(event) =>
                  updateField("companyName", event.target.value)
                }
                required
                type="text"
                value={settings.companyName}
              />
            </Field>
            <Field label={t("Legal form")}>
              <input
                className={inputClassName}
                disabled={isFormDisabled}
                maxLength={100}
                onChange={(event) =>
                  updateField("legalForm", event.target.value)
                }
                placeholder={t("SAS, SARL, EI...")}
                type="text"
                value={settings.legalForm ?? ""}
              />
            </Field>
            <Field label={t("Share capital")}>
              <input
                className={inputClassName}
                disabled={isFormDisabled}
                maxLength={50}
                onChange={(event) =>
                  updateField("shareCapital", event.target.value)
                }
                placeholder="10 000 €"
                type="text"
                value={settings.shareCapital ?? ""}
              />
            </Field>
            <Field label="SIREN">
              <input
                className={inputClassName}
                disabled={isFormDisabled}
                inputMode="numeric"
                onChange={(event) => updateField("siren", event.target.value)}
                type="text"
                value={settings.siren ?? ""}
              />
            </Field>
            <Field label={t("Trade register (RCS)")}>
              <input
                className={inputClassName}
                disabled={isFormDisabled}
                maxLength={100}
                onChange={(event) =>
                  updateField("registerCity", event.target.value)
                }
                type="text"
                value={settings.registerCity ?? ""}
              />
            </Field>
          </SettingsSection>

          <SettingsSection
            description={t("Contact details used for billing communication.")}
            title={t("Billing contact")}
          >
            <Field label={t("Billing email")} required>
              <input
                className={inputClassName}
                disabled={isFormDisabled}
                onChange={(event) =>
                  updateField("billingEmail", event.target.value)
                }
                required
                type="email"
                value={settings.billingEmail}
              />
            </Field>
            <Field label={t("Phone")}>
              <input
                className={inputClassName}
                disabled={isFormDisabled}
                onChange={(event) => updateField("phone", event.target.value)}
                type="tel"
                value={settings.phone ?? ""}
              />
            </Field>
          </SettingsSection>

          <SettingsSection
            description={t(
              "Company billing address printed on future invoice PDFs.",
            )}
            title={t("Address")}
          >
            <Field label={t("Address line 1")}>
              <input
                className={inputClassName}
                disabled={isFormDisabled}
                onChange={(event) =>
                  updateField("addressLine1", event.target.value)
                }
                type="text"
                value={settings.addressLine1}
              />
            </Field>
            <Field label={t("Address line 2")}>
              <input
                className={inputClassName}
                disabled={isFormDisabled}
                onChange={(event) =>
                  updateField("addressLine2", event.target.value)
                }
                type="text"
                value={settings.addressLine2 ?? ""}
              />
            </Field>
            <Field label={t("Postal code")}>
              <input
                className={inputClassName}
                disabled={isFormDisabled}
                onChange={(event) =>
                  updateField("postalCode", event.target.value)
                }
                type="text"
                value={settings.postalCode}
              />
            </Field>
            <Field label={t("City")}>
              <input
                className={inputClassName}
                disabled={isFormDisabled}
                onChange={(event) => updateField("city", event.target.value)}
                type="text"
                value={settings.city}
              />
            </Field>
            <Field label={t("Country")}>
              <CountrySelect
                className={inputClassName}
                disabled={isFormDisabled}
                onChange={(value) => updateField("country", value)}
                value={settings.country}
              />
            </Field>
          </SettingsSection>

          <SettingsSection
            description={t(
              "Printed on each new invoice, so that your customers know where to send their transfers.",
            )}
            title={t("Bank details")}
          >
            <Field label="IBAN">
              <input
                className={inputClassName}
                disabled={isFormDisabled}
                maxLength={42}
                onChange={(event) => updateField("iban", event.target.value)}
                placeholder="FR76 3000 6000 0112 3456 7890 189"
                type="text"
                value={settings.iban ?? ""}
              />
            </Field>
            <Field label="BIC">
              <input
                className={inputClassName}
                disabled={isFormDisabled}
                maxLength={11}
                onChange={(event) => updateField("bic", event.target.value)}
                placeholder="AGRIFRPP"
                type="text"
                value={settings.bic ?? ""}
              />
            </Field>
          </SettingsSection>

          <SettingsSection
            description={t(
              "How your invoices mention the VAT. The invoices already issued do not change.",
            )}
            title={t("Tax information")}
          >
            <Field label={t("VAT")}>
              <select
                className={inputClassName}
                disabled={isFormDisabled}
                onChange={(event) =>
                  updateField(
                    "vatRegime",
                    (event.target.value || undefined) as VatRegime | undefined,
                  )
                }
                value={settings.vatRegime ?? ""}
              >
                {data?.vatRegime ? null : (
                  <option value="">{t("Not chosen: not mentioned")}</option>
                )}
                <option value="STANDARD">{t("The company bills VAT")}</option>
                <option value="EXEMPT">
                  {t("Small business exemption (art. 293 B)")}
                </option>
              </select>
              {isEditing && settings.vatRegime !== data?.vatRegime ? (
                <span
                  className="block text-sm leading-6 text-amber-900"
                  role="status"
                >
                  {settings.vatRegime === "STANDARD"
                    ? t(
                        "The prices of your plans become amounts excluding VAT: from the next invoice, the VAT is added to them.",
                      )
                    : settings.vatRegime === "EXEMPT"
                      ? t(
                          "From the next invoice, no VAT is billed, and the exemption is mentioned.",
                        )
                      : null}
                </span>
              ) : null}
            </Field>
            {settings.vatRegime === "STANDARD" ? (
              <>
                <Field label={t("Usual VAT rate (%)")} required>
                  <input
                    className={inputClassName}
                    disabled={isFormDisabled}
                    max={50}
                    min={0.01}
                    onChange={(event) =>
                      updateField(
                        "vatRate",
                        Math.round(Number(event.target.value) * 100),
                      )
                    }
                    required
                    step={0.01}
                    type="number"
                    value={settings.vatRate / 100 || ""}
                  />
                </Field>
                <label className="flex items-center gap-3 text-sm font-medium text-slate-700">
                  <input
                    checked={settings.isVatOnDebits}
                    disabled={isFormDisabled}
                    onChange={(event) =>
                      updateField("isVatOnDebits", event.target.checked)
                    }
                    type="checkbox"
                  />
                  {t("VAT paid on debits")}
                </label>
              </>
            ) : null}
            {settings.vatRegime ? (
              <Field label={t("What the company sells")}>
                <select
                  className={inputClassName}
                  disabled={isFormDisabled}
                  onChange={(event) =>
                    updateField(
                      "operationCategory",
                      event.target.value as OperationCategory,
                    )
                  }
                  value={settings.operationCategory}
                >
                  <option value="SERVICES">{t("Services")}</option>
                  <option value="GOODS">{t("Goods")}</option>
                  <option value="MIXED">{t("Goods and services")}</option>
                </select>
              </Field>
            ) : null}
            <Field label={t("Tax ID / SIRET")}>
              <input
                className={inputClassName}
                disabled={isFormDisabled}
                onChange={(event) => updateField("taxId", event.target.value)}
                type="text"
                value={settings.taxId ?? ""}
              />
            </Field>
            <Field label={t("VAT number")}>
              <input
                className={inputClassName}
                disabled={isFormDisabled}
                onChange={(event) =>
                  updateField("vatNumber", event.target.value)
                }
                type="text"
                value={settings.vatNumber ?? ""}
              />
            </Field>
          </SettingsSection>

          <SettingsSection
            description={t(
              "Default values used when generating billing documents.",
            )}
            title={t("Invoice defaults")}
          >
            <Field label={t("Default currency")} required>
              <input
                className={`${inputClassName} uppercase`}
                disabled={isFormDisabled}
                maxLength={3}
                onChange={(event) =>
                  updateField(
                    "defaultCurrency",
                    event.target.value.toUpperCase(),
                  )
                }
                required
                type="text"
                value={settings.defaultCurrency}
              />
            </Field>
            <Field label={t("Payment terms")} required>
              <input
                className={inputClassName}
                disabled={isFormDisabled}
                max={120}
                min={0}
                onChange={(event) =>
                  updateField("paymentTerms", Number(event.target.value))
                }
                required
                type="number"
                value={settings.paymentTerms}
              />
            </Field>
            <Field label={t("Days late before a suspension decision")} required>
              <input
                className={inputClassName}
                disabled={isFormDisabled}
                max={365}
                min={1}
                onChange={(event) =>
                  updateField(
                    "suspensionDecisionDays",
                    Number(event.target.value),
                  )
                }
                required
                type="number"
                value={settings.suspensionDecisionDays}
              />
              <span className="block text-sm leading-6 text-slate-600">
                {t(
                  "The action center then asks you to decide. Nothing is suspended automatically.",
                )}
              </span>
            </Field>
            <Field label={t("Late payment terms")}>
              <textarea
                className={`${inputClassName} min-h-28`}
                disabled={isFormDisabled}
                maxLength={1000}
                onChange={(event) =>
                  updateField("latePaymentTerms", event.target.value)
                }
                value={settings.latePaymentTerms ?? ""}
              />
              <span className="block text-sm leading-6 text-slate-600">
                {t(
                  "Leave empty for the usual text: late payment interest, and the 40 € recovery fee.",
                )}
              </span>
            </Field>
            <Field label={t("Invoice footer")}>
              <textarea
                className={`${inputClassName} min-h-28`}
                disabled={isFormDisabled}
                onChange={(event) =>
                  updateField("invoiceFooter", event.target.value)
                }
                value={settings.invoiceFooter ?? ""}
              />
            </Field>
          </SettingsSection>

          <SettingsSection
            description={t(
              "What RevenueOps does without a click. Off until you turn it on.",
            )}
            title={t("Automatic emails")}
          >
            {settings.isAutoSendEnabled || settings.reminderDays.length > 0 ? (
              <AutomationWarning
                areEmailsEnabled={data?.areEmailsEnabled ?? true}
                areJobsScheduled={data?.areJobsScheduled ?? true}
              />
            ) : null}
            <CheckboxField
              checked={settings.isAutoSendEnabled}
              disabled={isFormDisabled}
              hint={t(
                "Each invoice created from now on, once. The older ones are not sent.",
              )}
              label={t("Email the new invoices to the customers")}
              onChange={(value) => updateField("isAutoSendEnabled", value)}
            />
            <ReminderDays
              days={settings.reminderDays}
              isDisabled={isFormDisabled}
              onChange={(value) => updateField("reminderDays", value)}
            />
          </SettingsSection>

          <SettingsSection
            description={t(
              "A page where your customers find their invoices, payments and subscriptions. They sign in with a link sent by email.",
            )}
            title={t("Customer portal")}
          >
            <CheckboxField
              checked={settings.isPortalEnabled}
              disabled={isFormDisabled}
              hint={t("Closing it signs all the customers out at once.")}
              label={t("Open the portal to the customers")}
              onChange={(value) => updateField("isPortalEnabled", value)}
            />
            <CheckboxField
              checked={settings.canCustomersCancel}
              disabled={isFormDisabled || !settings.isPortalEnabled}
              hint={t(
                "At the end of the period. The action center tells you each time.",
              )}
              label={t("Let the customers end their subscriptions")}
              onChange={(value) => updateField("canCustomersCancel", value)}
            />
            {data?.isPortalEnabled && data.portalUrl ? (
              <div className="space-y-3 md:col-span-2">
                {data.areEmailsEnabled ? null : (
                  <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm leading-6 text-amber-900">
                    {t(
                      "The emails are off on this server: hand each customer their link from their page.",
                    )}
                  </p>
                )}
                <CopyField
                  label={t("Address of the portal")}
                  value={data.portalUrl}
                />
              </div>
            ) : null}
          </SettingsSection>

          {errorMessage ? (
            <p className="text-sm text-red-600" role="alert">
              {errorMessage}
            </p>
          ) : null}

          {successMessage ? (
            <p className="text-sm font-medium text-emerald-700" role="status">
              {successMessage}
            </p>
          ) : null}

          {isEditing ? (
            <div className="flex flex-wrap gap-3">
              <button
                className="rounded-xl bg-slate-950 px-4 py-3 text-sm font-medium text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60"
                disabled={isSaving}
                type="submit"
              >
                {isSaving ? t("Saving...") : t("Save settings")}
              </button>
              <button
                className="rounded-xl border border-[var(--color-border)] bg-white px-4 py-3 text-sm font-medium text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
                disabled={isSaving}
                onClick={handleCancel}
                type="button"
              >
                {t("Cancel")}
              </button>
            </div>
          ) : null}
        </form>
      </section>
      {canEdit && data ? (
        <WorkspaceData companyName={data.companyName} />
      ) : null}
    </main>
  );
}

const inputClassName =
  "w-full rounded-xl border border-[var(--color-border)] bg-white px-4 py-3 text-sm text-slate-950 outline-none transition focus:border-slate-400 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-500";

type SettingsSectionProps = {
  children: React.ReactNode;
  description: string;
  title: string;
};

function SettingsSection({
  children,
  description,
  title,
}: SettingsSectionProps) {
  return (
    <section className="rounded-[1.5rem] border border-[var(--color-border)] bg-[var(--color-surface)] p-4 sm:p-6">
      <div className="space-y-2">
        <h3 className="text-xl font-semibold tracking-tight text-slate-950">
          {title}
        </h3>
        <p className="text-sm leading-6 text-slate-600">{description}</p>
      </div>
      <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-2">
        {children}
      </div>
    </section>
  );
}

type FieldProps = {
  children: React.ReactNode;
  label: string;
  required?: boolean;
};

function Field({ children, label, required = false }: FieldProps) {
  return (
    <label className="space-y-2">
      <span className="text-sm font-medium text-slate-700">
        {label}
        {required ? <span className="text-red-600"> *</span> : null}
      </span>
      {children}
    </label>
  );
}
