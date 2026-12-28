"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { useState } from "react";
import { useRouter } from "next/navigation";

import { useI18n } from "@/i18n/i18n";
import { AdminDrawer } from "@/components/admin/admin-drawer";
import { useToast } from "@/components/admin/toast-provider";
import { useCan } from "@/features/auth/use-can";
import { CustomerForm } from "@/features/customers/components/customer-form";
import { CustomerPortalAccess } from "@/features/customers/components/customer-portal-access";
import { CustomerPrivacy } from "@/features/customers/components/customer-privacy";
import {
  useDeleteCustomerMutation,
  useGetCustomerActivityQuery,
  useGetCustomerByIdQuery,
} from "@/features/customers/customers-api";
import {
  getMissingMentions,
  vatTreatmentLabels,
} from "@/features/customers/legal-identity";
import type { CustomerBalance } from "@/features/customers/types";
import { CustomerEmails } from "@/features/invoices/components/invoice-emails";
import { CustomerAutoPay } from "@/features/online-payments/components/customer-auto-pay";
import { formatSubscriptionPricing } from "@/features/subscriptions/pricing";
import { useGetTenantSettingsQuery } from "@/features/tenant-settings/tenant-settings-api";

type CustomerDetailsProps = {
  id: number;
};

export function CustomerDetails({ id }: CustomerDetailsProps) {
  const i18n = useI18n();
  const { countryName, formatDate, formatMoney, t } = i18n;
  const router = useRouter();
  const can = useCan();
  const canManage = can("customers.manage");
  const canErase = can("privacy.manage");
  const { showToast } = useToast();
  const { data, error, isLoading } = useGetCustomerByIdQuery(id);
  const { data: activity, isError: isActivityError } =
    useGetCustomerActivityQuery(id);
  const { data: settings } = useGetTenantSettingsQuery();
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isEditDrawerOpen, setIsEditDrawerOpen] = useState(false);
  const [isDeleteConfirmationOpen, setIsDeleteConfirmationOpen] =
    useState(false);
  const [deleteCustomer, { isLoading: isDeleting }] =
    useDeleteCustomerMutation();

  async function handleDeleteCustomer() {
    setErrorMessage(null);

    try {
      await deleteCustomer(id).unwrap();
      showToast(t("Customer deleted."));
      router.push("/customers");
    } catch (error) {
      setErrorMessage(
        i18n.getErrorMessage(error, t("Unable to delete customer.")),
      );
    }
  }

  if (isLoading) {
    return (
      <StatePanel
        title={t("Customer details")}
        message={t("Loading customer...")}
      />
    );
  }

  if (error) {
    return (
      <StatePanel
        title={t("Customer details")}
        message={t("Unable to load customer.")}
      />
    );
  }

  if (!data) {
    return (
      <StatePanel
        title={t("Customer details")}
        message={t("Customer not found.")}
      />
    );
  }

  const missing = settings?.vatRegime ? getMissingMentions(data) : [];
  const createdAtLabel = formatDate(data.createdAt);
  const activityFallback = isActivityError ? t("Unavailable") : t("Loading...");
  const hasSubscription = Boolean(activity?.liveSubscriptions.length);
  const businessStatusClassName = hasSubscription
    ? "inline-flex rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-sm font-medium text-emerald-700"
    : "inline-flex rounded-full border border-slate-200 bg-slate-100 px-3 py-1 text-sm font-medium text-slate-600";

  function total(field: Exclude<keyof CustomerBalance, "currency">): string {
    if (!activity) {
      return activityFallback;
    }

    // Never added up across currencies.
    return (
      activity.balances
        .map((balance) => formatMoney(balance[field], balance.currency))
        .join(" + ") || t("Nothing billed yet")
    );
  }

  return (
    <main className="pb-8 pt-2">
      <section className="w-full rounded-[2rem] border border-[var(--color-border)] bg-white/90 p-5 sm:p-8 shadow-[0_24px_80px_rgba(15,23,42,0.08)] backdrop-blur">
        <div className="flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
          <div className="space-y-3">
            <p className="text-sm font-medium uppercase tracking-[0.24em] text-[var(--color-accent)]">
              {t("Customers")}
            </p>
            <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight text-slate-950">
              {data.name}
            </h2>
            <div className="flex flex-wrap items-center gap-3">
              <p className="text-base leading-7 text-slate-600">
                {t("Customer ID #{id}", { id: data.id })}
              </p>
              {activity ? (
                <span className={businessStatusClassName}>
                  {hasSubscription
                    ? t("Active customer")
                    : t("No current subscription")}
                </span>
              ) : null}
            </div>
          </div>
        </div>

        <div className="mt-8 grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1.45fr)_minmax(320px,0.75fr)]">
          <div className="space-y-6">
            <DetailSection
              description={t("The contact details of the customer.")}
              title={t("Customer overview")}
            >
              <DetailItem label={t("Name")} value={data.name} />
              <DetailItem label={t("Email")} value={data.email} />
              <DetailItem label={t("Created")} value={createdAtLabel} />
            </DetailSection>

            <DetailSection
              description={t("Printed on the invoices of this customer.")}
              title={t("Legal identity")}
            >
              <DetailItem
                label={t("Address")}
                value={
                  [
                    data.addressLine1,
                    data.addressLine2,
                    [data.postalCode, data.city].filter(Boolean).join(" "),
                    data.country ? countryName(data.country) : null,
                  ]
                    .filter(Boolean)
                    .join(", ") || t("Missing")
                }
              />
              <DetailItem
                label="SIREN"
                value={data.siren ?? t("Not provided")}
              />
              <DetailItem
                label={t("VAT number")}
                value={data.vatNumber ?? t("Not provided")}
              />
              <DetailItem
                label={t("VAT")}
                value={t(vatTreatmentLabels[data.vatTreatment])}
              />
              <DetailItem
                label={t("Automatic reminders")}
                value={data.areRemindersEnabled ? t("Yes") : t("No")}
              />
              <DetailItem
                label={t("Language")}
                value={data.locale === "fr" ? "Français" : "English"}
              />
            </DetailSection>
            {missing.length > 0 ? (
              <p className="rounded-[1.25rem] border border-amber-200 bg-amber-50 px-4 py-3 text-sm leading-6 text-amber-900">
                {t("To complete before the next invoice: {mentions}.", {
                  mentions: missing.map((mention) => t(mention)).join(", "),
                })}
              </p>
            ) : null}

            <DetailSection
              description={t("Aggregated billing signals for this customer.")}
              title={t("Billing activity")}
            >
              <DetailItem
                label={t("Subscriptions, ended ones included")}
                value={activity?.subscriptions ?? activityFallback}
              />
              <DetailItem
                label={t("Unpaid invoices")}
                value={
                  activity
                    ? activity.invoices.ISSUED + activity.invoices.OVERDUE
                    : activityFallback
                }
              />
              <DetailItem
                label={t("Paid invoices")}
                value={activity?.invoices.PAID ?? activityFallback}
              />
              <DetailItem label={t("Amount due")} value={total("due")} />
              <DetailItem
                label={t("Of which overdue")}
                value={total("overdue")}
              />
              <DetailItem label={t("Total paid")} value={total("paid")} />
              {activity?.balances.some(({ toRefund }) => toRefund > 0) ? (
                <DetailItem
                  label={t("To give back")}
                  value={total("toRefund")}
                />
              ) : null}
            </DetailSection>
          </div>

          <aside className="space-y-6">
            <DetailSection
              description={t(
                "What this customer is subscribed to, suspended subscriptions included.",
              )}
              title={t("Current subscriptions")}
            >
              {activity?.liveSubscriptions.map((subscription) => (
                <DetailItem
                  key={subscription.id}
                  label={
                    <Link
                      className="font-semibold text-[var(--color-accent)] hover:underline"
                      href={`/subscriptions/${subscription.id}`}
                    >
                      {subscription.plan.name} · #{subscription.id}
                    </Link>
                  }
                  value={`${formatSubscriptionPricing(subscription, i18n)} · ${t(subscription.status)}`}
                />
              ))}
              {hasSubscription ? null : (
                <DetailItem
                  label={t("Subscriptions")}
                  value={activity ? t("None") : activityFallback}
                />
              )}
            </DetailSection>

            <CustomerAutoPay customerId={id} />
            {can("customers.contact") && settings?.isPortalEnabled ? (
              <CustomerPortalAccess customer={data} />
            ) : null}

            {canManage || canErase ? (
              <section className="rounded-[1.5rem] border border-[var(--color-border)] bg-[var(--color-surface)] p-4 sm:p-6">
                <div className="space-y-2">
                  <h3 className="text-xl font-semibold tracking-tight text-slate-950">
                    {t("Customer actions")}
                  </h3>
                  <p className="text-sm leading-6 text-slate-600">
                    {t(
                      "Manage this customer profile and destructive account actions.",
                    )}
                  </p>
                </div>

                {errorMessage ? (
                  <p className="mt-5 text-sm text-red-600" role="alert">
                    {errorMessage}
                  </p>
                ) : null}

                <div className="mt-5 flex flex-wrap gap-3">
                  {data.anonymizedAt || !canManage ? null : (
                    <button
                      className="rounded-xl bg-slate-950 px-4 py-3 text-sm font-medium text-white transition hover:bg-slate-800"
                      onClick={() => setIsEditDrawerOpen(true)}
                      type="button"
                    >
                      {t("Edit customer")}
                    </button>
                  )}

                  {canErase && !isDeleteConfirmationOpen ? (
                    <button
                      className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-700 transition hover:bg-red-100 disabled:cursor-not-allowed disabled:opacity-60"
                      disabled={isDeleting}
                      onClick={() => setIsDeleteConfirmationOpen(true)}
                      type="button"
                    >
                      {t("Delete customer")}
                    </button>
                  ) : null}
                </div>

                {isDeleteConfirmationOpen ? (
                  <div className="mt-5 rounded-[1.25rem] border border-red-200 bg-red-50 p-4">
                    <div className="space-y-2">
                      <h4 className="text-base font-semibold tracking-tight text-red-900">
                        {t("Delete customer")}
                      </h4>
                      <p className="text-sm leading-6 text-red-800">
                        {t(
                          "This action will permanently delete this customer. This cannot be undone.",
                        )}
                      </p>
                    </div>

                    <div className="mt-4 flex flex-wrap gap-3">
                      <button
                        className="rounded-xl bg-red-700 px-4 py-3 text-sm font-medium text-white transition hover:bg-red-800 disabled:cursor-not-allowed disabled:opacity-60"
                        disabled={isDeleting}
                        onClick={handleDeleteCustomer}
                        type="button"
                      >
                        {isDeleting ? t("Deleting...") : t("Confirm delete")}
                      </button>

                      <button
                        className="rounded-xl border border-[var(--color-border)] bg-white px-4 py-3 text-sm font-medium text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
                        disabled={isDeleting}
                        onClick={() => setIsDeleteConfirmationOpen(false)}
                        type="button"
                      >
                        {t("Cancel")}
                      </button>
                    </div>
                  </div>
                ) : null}
              </section>
            ) : null}
            {can("customers.contact") ? (
              <CustomerEmails customerId={id} />
            ) : null}
            {canErase ? <CustomerPrivacy customer={data} /> : null}
          </aside>
        </div>
      </section>

      {canManage ? (
        <AdminDrawer
          description={t(
            "The invoices already issued keep the information of their day.",
          )}
          isOpen={isEditDrawerOpen}
          onClose={() => setIsEditDrawerOpen(false)}
          title={t("Edit customer")}
        >
          <CustomerForm
            customer={data}
            onSaved={(message) => {
              setIsEditDrawerOpen(false);
              showToast(message);
            }}
          />
        </AdminDrawer>
      ) : null}
    </main>
  );
}

type DetailSectionProps = {
  children: ReactNode;
  description: string;
  title: string;
};

function DetailSection({ children, description, title }: DetailSectionProps) {
  return (
    <section className="rounded-[1.5rem] border border-[var(--color-border)] bg-[var(--color-surface)] p-4 sm:p-6">
      <div className="space-y-2">
        <h3 className="text-xl font-semibold tracking-tight text-slate-950">
          {title}
        </h3>
        <p className="text-sm leading-6 text-slate-600">{description}</p>
      </div>

      <dl className="mt-5 divide-y divide-[var(--color-border)] rounded-[1.25rem] border border-[var(--color-border)] bg-white">
        {children}
      </dl>
    </section>
  );
}

type DetailItemProps = {
  label: ReactNode;
  value: ReactNode;
};

function DetailItem({ label, value }: DetailItemProps) {
  return (
    <div className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
      <dt className="text-sm font-medium text-slate-600">{label}</dt>
      <dd className="break-words text-sm font-semibold text-slate-950 sm:text-right">
        {value}
      </dd>
    </div>
  );
}

type StatePanelProps = {
  title: string;
  message: string;
};

function StatePanel({ title, message }: StatePanelProps) {
  const { t } = useI18n();
  return (
    <main className="pb-8 pt-2">
      <section className="w-full rounded-[2rem] border border-[var(--color-border)] bg-white/90 p-5 sm:p-8 shadow-[0_24px_80px_rgba(15,23,42,0.08)] backdrop-blur">
        <div className="space-y-3">
          <p className="text-sm font-medium uppercase tracking-[0.24em] text-[var(--color-accent)]">
            {t("Customers")}
          </p>
          <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight text-slate-950">
            {title}
          </h2>
          <p className="text-base leading-7 text-slate-600">{message}</p>
        </div>
      </section>
    </main>
  );
}
