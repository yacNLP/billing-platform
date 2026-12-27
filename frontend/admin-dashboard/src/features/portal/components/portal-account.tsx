"use client";

import { useSearchParams } from "next/navigation";
import { useState } from "react";

import { AdminDrawer } from "@/components/admin/admin-drawer";
import { ConfirmActionPanel } from "@/components/admin/confirm-action-panel";
import {
  FormError,
  FormField,
  SelectField,
  SubmitButton,
} from "@/components/admin/form-field";
import { useToast } from "@/components/admin/toast-provider";
import { useFormSubmit } from "@/components/admin/use-form-submit";
import {
  DetailRow,
  DetailRows,
  portalButtonClassName,
  PortalMessage,
  PortalSection,
  usePortal,
} from "@/features/portal/components/portal-ui";
import {
  useChangePaymentMethodMutation,
  useCloseSessionMutation,
  useGetOverviewQuery,
  useRemovePaymentMethodMutation,
  useUpdateProfileMutation,
} from "@/features/portal/portal-api";
import { useI18n } from "@/i18n/i18n";
import type { Locale } from "@/i18n/locale";

const CONFIRMATION_REFRESH_MS = 3_000;

export function PortalAccount() {
  return (
    <>
      <Details />
      <PaymentMethod />
      <Devices />
    </>
  );
}

function Details() {
  const { countryName, t } = useI18n();
  const { company, customer } = usePortal();
  const { showToast } = useToast();
  const [isOpen, setIsOpen] = useState(false);
  const address = [
    customer.addressLine1,
    customer.addressLine2,
    [customer.postalCode, customer.city].filter(Boolean).join(" "),
    customer.country ? countryName(customer.country) : null,
  ].filter(Boolean);

  return (
    <PortalSection
      action={
        <button
          className={portalButtonClassName}
          onClick={() => setIsOpen(true)}
          type="button"
        >
          {t("Edit my address")}
        </button>
      }
      title={t("My details")}
    >
      <DetailRows>
        <DetailRow label={t("Name")} value={customer.name} />
        <DetailRow label={t("Email")} value={customer.email} />
        <DetailRow
          label={t("Address")}
          value={address.join(", ") || t("Not provided")}
        />
        <DetailRow label="SIREN" value={customer.siren ?? t("Not provided")} />
        <DetailRow
          label={t("VAT number")}
          value={customer.vatNumber ?? t("Not provided")}
        />
      </DetailRows>
      <p className="text-sm leading-6 text-slate-600">
        {t("Ask {company} to change your name, email, SIREN or VAT number.", {
          company: company.name,
        })}
      </p>
      <AdminDrawer
        description={t("Printed on your next invoices.")}
        isOpen={isOpen}
        onClose={() => setIsOpen(false)}
        title={t("Edit my address")}
      >
        <AddressForm
          onSaved={(message) => {
            setIsOpen(false);
            showToast(message);
          }}
        />
      </AdminDrawer>
    </PortalSection>
  );
}

function AddressForm({ onSaved }: { onSaved: (message: string) => void }) {
  const { t } = useI18n();
  const { customer } = usePortal();
  const [line1, setLine1] = useState(customer.addressLine1 ?? "");
  const [line2, setLine2] = useState(customer.addressLine2 ?? "");
  const [postalCode, setPostalCode] = useState(customer.postalCode ?? "");
  const [city, setCity] = useState(customer.city ?? "");
  const [locale, setLocale] = useState<Locale>(customer.locale);
  const [update, { isLoading }] = useUpdateProfileMutation();
  const { errorMessage, handleSubmit } = useFormSubmit(async () => {
    await update({
      addressLine1: line1.trim() || null,
      addressLine2: line2.trim() || null,
      postalCode: postalCode.trim() || null,
      city: city.trim() || null,
      locale,
    }).unwrap();
    return t("Details saved.");
  }, onSaved);

  return (
    <form className="space-y-5" onSubmit={handleSubmit}>
      <FormField
        autoComplete="address-line1"
        label={t("Address line 1")}
        maxLength={200}
        onChange={setLine1}
        value={line1}
      />
      <FormField
        autoComplete="address-line2"
        label={t("Address line 2")}
        maxLength={200}
        onChange={setLine2}
        value={line2}
      />
      <FormField
        autoComplete="postal-code"
        label={t("Postal code")}
        maxLength={20}
        onChange={setPostalCode}
        value={postalCode}
      />
      <FormField
        autoComplete="address-level2"
        label={t("City")}
        maxLength={100}
        onChange={setCity}
        value={city}
      />
      <SelectField
        label={t("Language of my documents and emails")}
        onChange={setLocale}
        options={[
          { label: "Français", value: "fr" },
          { label: "English", value: "en" },
        ]}
        value={locale}
      />
      <FormError message={errorMessage} />
      <SubmitButton isLoading={isLoading}>{t("Save")}</SubmitButton>
    </form>
  );
}

function PaymentMethod() {
  const { formatDate, getErrorMessage, t } = useI18n();
  const {
    company,
    payment: { autoPay, isAvailable },
  } = usePortal();
  const { showToast } = useToast();
  const result = useSearchParams().get("method");
  const isConfirming = result === "success" && !autoPay.isEnabled;
  // Until Stripe confirms the method that the customer just gave.
  useGetOverviewQuery(undefined, {
    pollingInterval: isConfirming ? CONFIRMATION_REFRESH_MS : 0,
  });
  const [isAccepted, setIsAccepted] = useState(false);
  const [isRemoving, setIsRemoving] = useState(false);
  const [isLeaving, setIsLeaving] = useState(false);
  const [change] = useChangePaymentMethodMutation();
  const [remove, { isLoading }] = useRemovePaymentMethodMutation();

  if (!isAvailable && !autoPay.isEnabled) {
    return null;
  }

  async function openStripe() {
    setIsLeaving(true);

    try {
      const { url } = await change().unwrap();
      window.location.assign(url);
    } catch (error) {
      showToast(getErrorMessage(error, t("Try again in a moment.")), "error");
      setIsLeaving(false);
    }
  }

  async function handleRemove() {
    try {
      await remove().unwrap();
      setIsRemoving(false);
      showToast(t("Automatic payments stopped."));
    } catch (error) {
      showToast(getErrorMessage(error, t("Try again in a moment.")), "error");
    }
  }

  return (
    <PortalSection title={t("Payment method")}>
      {isConfirming ? (
        <PortalMessage>
          {t("Your payment method is being confirmed...")}
        </PortalMessage>
      ) : null}
      {autoPay.isEnabled ? (
        <p className="text-sm leading-6 text-slate-700">
          {t(
            "Your invoices are paid automatically with {method}, as you accepted on {date}. Each one is charged on its due date.",
            {
              date: autoPay.since ? formatDate(autoPay.since) : "",
              method: autoPay.method ?? t("a saved method"),
            },
          )}
        </p>
      ) : (
        <>
          <p className="text-sm leading-6 text-slate-700">
            {t(
              "You pay each invoice yourself. Save a payment method to have nothing more to do.",
            )}
          </p>
          <label className="flex items-start gap-3 text-sm leading-6 text-slate-700">
            <input
              checked={isAccepted}
              className="mt-1 h-4 w-4 shrink-0"
              onChange={(event) => setIsAccepted(event.target.checked)}
              type="checkbox"
            />
            <span>
              {t(
                "I allow {company} to charge this payment method for the amount of each invoice, on its due date, including the invoices that are already due. I can stop it at any time on this page.",
                { company: company.name },
              )}
            </span>
          </label>
        </>
      )}
      {isRemoving ? (
        <ConfirmActionPanel
          confirmLabel={t("Stop the automatic payments")}
          isLoading={isLoading}
          message={t("You will then pay each invoice yourself.")}
          onCancel={() => setIsRemoving(false)}
          onConfirm={handleRemove}
          title={t("Stop the automatic payments?")}
        />
      ) : (
        <div className="flex flex-wrap gap-3">
          {isAvailable ? (
            <button
              className={portalButtonClassName}
              disabled={isLeaving || (!autoPay.isEnabled && !isAccepted)}
              onClick={openStripe}
              type="button"
            >
              {autoPay.isEnabled
                ? t("Change the payment method")
                : t("Save a payment method")}
            </button>
          ) : null}
          {autoPay.isEnabled ? (
            <button
              className={portalButtonClassName}
              onClick={() => setIsRemoving(true)}
              type="button"
            >
              {t("Stop the automatic payments")}
            </button>
          ) : null}
        </div>
      )}
    </PortalSection>
  );
}

function Devices() {
  const { getErrorMessage, t } = useI18n();
  const { showToast } = useToast();
  const [closeSession, { isLoading }] = useCloseSessionMutation();

  return (
    <PortalSection title={t("Security")}>
      <p className="text-sm leading-6 text-slate-700">
        {t(
          "Did you leave your customer area open on another device? Close it everywhere, this browser included.",
        )}
      </p>
      <button
        className={portalButtonClassName}
        disabled={isLoading}
        onClick={async () => {
          try {
            await closeSession({ isEverywhere: true }).unwrap();
          } catch (error) {
            showToast(
              getErrorMessage(error, t("Try again in a moment.")),
              "error",
            );
          }
        }}
        type="button"
      >
        {t("Sign out everywhere")}
      </button>
    </PortalSection>
  );
}
