"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { useState } from "react";
import { useRouter } from "next/navigation";

import { AdminDrawer } from "@/components/admin/admin-drawer";
import { useToast } from "@/components/admin/toast-provider";
import { selectCanMutateBilling } from "@/features/auth/selectors";
import {
  countryName,
  CustomerForm,
} from "@/features/customers/components/customer-form";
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
import { formatSubscriptionPricing } from "@/features/subscriptions/pricing";
import { useGetTenantSettingsQuery } from "@/features/tenant-settings/tenant-settings-api";
import { useAppSelector } from "@/store/hooks";
import { formatMoney } from "@/lib/money";

const dateFormatter = new Intl.DateTimeFormat("en-US", {
  year: "numeric",
  month: "short",
  day: "numeric",
});

type CustomerDetailsProps = {
  id: number;
};

export function CustomerDetails({ id }: CustomerDetailsProps) {
  const router = useRouter();
  const canMutateBilling = useAppSelector(selectCanMutateBilling);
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
      showToast("Customer deleted.");
      router.push("/customers");
    } catch {
      setErrorMessage("Unable to delete customer.");
    }
  }

  if (isLoading) {
    return (
      <StatePanel title="Customer details" message="Loading customer..." />
    );
  }

  if (error) {
    return (
      <StatePanel title="Customer details" message="Unable to load customer." />
    );
  }

  if (!data) {
    return (
      <StatePanel title="Customer details" message="Customer not found." />
    );
  }

  const missing = settings?.vatRegime ? getMissingMentions(data) : [];
  const createdAtLabel = dateFormatter.format(new Date(data.createdAt));
  const activityFallback = isActivityError ? "Unavailable" : "Loading...";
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
        .join(" + ") || "Nothing billed yet"
    );
  }

  return (
    <main className="pb-8 pt-2">
      <section className="w-full rounded-[2rem] border border-[var(--color-border)] bg-white/90 p-5 sm:p-8 shadow-[0_24px_80px_rgba(15,23,42,0.08)] backdrop-blur">
        <div className="flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
          <div className="space-y-3">
            <p className="text-sm font-medium uppercase tracking-[0.24em] text-[var(--color-accent)]">
              Customers
            </p>
            <h2 className="text-2xl sm:text-4xl font-semibold tracking-tight text-slate-950">
              {data.name}
            </h2>
            <div className="flex flex-wrap items-center gap-3">
              <p className="text-base leading-7 text-slate-600">
                Customer ID #{data.id}
              </p>
              {activity ? (
                <span className={businessStatusClassName}>
                  {hasSubscription ? "Active customer" : "No current subscription"}
                </span>
              ) : null}
            </div>
          </div>
        </div>

        <div className="mt-8 grid gap-6 xl:grid-cols-[minmax(0,1.45fr)_minmax(320px,0.75fr)]">
          <div className="space-y-6">
            <DetailSection
              description="Primary customer identity used across billing operations."
              title="Customer overview"
            >
              <DetailItem label="Name" value={data.name} />
              <DetailItem label="Email" value={data.email} />
              <DetailItem label="Created" value={createdAtLabel} />
            </DetailSection>

            <DetailSection
              description="Printed on the invoices of this customer."
              title="Legal identity"
            >
              <DetailItem
                label="Address"
                value={
                  [
                    data.addressLine1,
                    data.addressLine2,
                    [data.postalCode, data.city].filter(Boolean).join(" "),
                    data.country ? countryName(data.country) : null,
                  ]
                    .filter(Boolean)
                    .join(", ") || "Missing"
                }
              />
              <DetailItem label="SIREN" value={data.siren ?? "Not provided"} />
              <DetailItem
                label="VAT number"
                value={data.vatNumber ?? "Not provided"}
              />
              <DetailItem
                label="VAT"
                value={vatTreatmentLabels[data.vatTreatment]}
              />
              <DetailItem
                label="Automatic reminders"
                value={data.areRemindersEnabled ? "Yes" : "No"}
              />
              <DetailItem
                label="Language"
                value={data.locale === "fr" ? "Français" : "English"}
              />
            </DetailSection>
            {missing.length > 0 ? (
              <p className="rounded-[1.25rem] border border-amber-200 bg-amber-50 px-4 py-3 text-sm leading-6 text-amber-900">
                To complete before the next invoice: {missing.join(", ")}.
              </p>
            ) : null}

            <DetailSection
              description="Aggregated billing signals for this customer."
              title="Billing activity"
            >
              <DetailItem
                label="Subscriptions, ended ones included"
                value={activity?.subscriptions ?? activityFallback}
              />
              <DetailItem
                label="Unpaid invoices"
                value={
                  activity
                    ? activity.invoices.ISSUED + activity.invoices.OVERDUE
                    : activityFallback
                }
              />
              <DetailItem
                label="Paid invoices"
                value={activity?.invoices.PAID ?? activityFallback}
              />
              <DetailItem label="Amount due" value={total("due")} />
              <DetailItem label="Of which overdue" value={total("overdue")} />
              <DetailItem label="Total paid" value={total("paid")} />
              {activity?.balances.some(({ toRefund }) => toRefund > 0) ? (
                <DetailItem label="To give back" value={total("toRefund")} />
              ) : null}
            </DetailSection>
          </div>

          <aside className="space-y-6">
            <DetailSection
              description="What this customer is subscribed to, suspended subscriptions included."
              title="Current subscriptions"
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
                  value={`${formatSubscriptionPricing(subscription)} · ${subscription.status}`}
                />
              ))}
              {hasSubscription ? null : (
                <DetailItem
                  label="Subscriptions"
                  value={activity ? "None" : activityFallback}
                />
              )}
            </DetailSection>

            {canMutateBilling ? (
              <section className="rounded-[1.5rem] border border-[var(--color-border)] bg-[var(--color-surface)] p-4 sm:p-6">
                <div className="space-y-2">
                  <h3 className="text-xl font-semibold tracking-tight text-slate-950">
                    Customer actions
                  </h3>
                  <p className="text-sm leading-6 text-slate-600">
                    Manage this customer profile and destructive account
                    actions.
                  </p>
                </div>

                {errorMessage ? (
                  <p className="mt-5 text-sm text-red-600" role="alert">
                    {errorMessage}
                  </p>
                ) : null}

                <div className="mt-5 flex flex-wrap gap-3">
                  {data.anonymizedAt ? null : (
                    <button
                      className="rounded-xl bg-slate-950 px-4 py-3 text-sm font-medium text-white transition hover:bg-slate-800"
                      onClick={() => setIsEditDrawerOpen(true)}
                      type="button"
                    >
                      Edit customer
                    </button>
                  )}

                  {!isDeleteConfirmationOpen ? (
                    <button
                      className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-700 transition hover:bg-red-100 disabled:cursor-not-allowed disabled:opacity-60"
                      disabled={isDeleting}
                      onClick={() => setIsDeleteConfirmationOpen(true)}
                      type="button"
                    >
                      Delete customer
                    </button>
                  ) : null}
                </div>

                {isDeleteConfirmationOpen ? (
                  <div className="mt-5 rounded-[1.25rem] border border-red-200 bg-red-50 p-4">
                    <div className="space-y-2">
                      <h4 className="text-base font-semibold tracking-tight text-red-900">
                        Delete customer
                      </h4>
                      <p className="text-sm leading-6 text-red-800">
                        This action will permanently delete this customer. This
                        cannot be undone.
                      </p>
                    </div>

                    <div className="mt-4 flex flex-wrap gap-3">
                      <button
                        className="rounded-xl bg-red-700 px-4 py-3 text-sm font-medium text-white transition hover:bg-red-800 disabled:cursor-not-allowed disabled:opacity-60"
                        disabled={isDeleting}
                        onClick={handleDeleteCustomer}
                        type="button"
                      >
                        {isDeleting ? "Deleting..." : "Confirm delete"}
                      </button>

                      <button
                        className="rounded-xl border border-[var(--color-border)] bg-white px-4 py-3 text-sm font-medium text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
                        disabled={isDeleting}
                        onClick={() => setIsDeleteConfirmationOpen(false)}
                        type="button"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : null}
              </section>
            ) : null}
            {canMutateBilling ? <CustomerPrivacy customer={data} /> : null}
          </aside>
        </div>
      </section>

      {canMutateBilling ? (
        <AdminDrawer
          description="The invoices already issued keep the information of their day."
          isOpen={isEditDrawerOpen}
          onClose={() => setIsEditDrawerOpen(false)}
          title="Edit customer"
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
      <dt className="text-sm font-medium text-slate-500">{label}</dt>
      <dd className="text-sm font-semibold text-slate-950 sm:text-right">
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
  return (
    <main className="pb-8 pt-2">
      <section className="w-full rounded-[2rem] border border-[var(--color-border)] bg-white/90 p-5 sm:p-8 shadow-[0_24px_80px_rgba(15,23,42,0.08)] backdrop-blur">
        <div className="space-y-3">
          <p className="text-sm font-medium uppercase tracking-[0.24em] text-[var(--color-accent)]">
            Customers
          </p>
          <h2 className="text-2xl sm:text-4xl font-semibold tracking-tight text-slate-950">
            {title}
          </h2>
          <p className="text-base leading-7 text-slate-600">{message}</p>
        </div>
      </section>
    </main>
  );
}
