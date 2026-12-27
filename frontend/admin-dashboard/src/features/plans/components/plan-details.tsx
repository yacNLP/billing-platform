"use client";

import type { ReactNode } from "react";
import { useState } from "react";
import { useRouter } from "next/navigation";

import { useI18n } from "@/i18n/i18n";
import { AdminDrawer } from "@/components/admin/admin-drawer";
import { useToast } from "@/components/admin/toast-provider";
import { selectCanMutateBilling } from "@/features/auth/selectors";
import { EditPlanForm } from "@/features/plans/components/edit-plan-form";
import {
  useDeletePlanMutation,
  useGetPlanByIdQuery,
} from "@/features/plans/plans-api";
import { formatInterval, formatPricing } from "@/features/plans/pricing";
import { useGetSubscriptionsQuery } from "@/features/subscriptions/subscriptions-api";
import { useAppSelector } from "@/store/hooks";

type PlanDetailsProps = {
  id: number;
};

export function PlanDetails({ id }: PlanDetailsProps) {
  const i18n = useI18n();
  const { formatDate, t } = i18n;
  const router = useRouter();
  const canMutateBilling = useAppSelector(selectCanMutateBilling);
  const { showToast } = useToast();
  const { data, error, isLoading } = useGetPlanByIdQuery(id);
  const { data: activeSubscriptions } = useGetSubscriptionsQuery({
    page: 1,
    pageSize: 1,
    planId: id,
    status: "ACTIVE",
  });
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isEditDrawerOpen, setIsEditDrawerOpen] = useState(false);
  const [isDeleteConfirmationOpen, setIsDeleteConfirmationOpen] =
    useState(false);
  const [deletePlan, { isLoading: isDeleting }] = useDeletePlanMutation();

  async function handleDeletePlan() {
    setErrorMessage(null);

    try {
      await deletePlan(id).unwrap();
      showToast(t("Plan deleted."));
      router.push("/plans");
    } catch (error) {
      setErrorMessage(i18n.getErrorMessage(error, t("Unable to delete plan.")));
    }
  }

  if (isLoading) {
    return (
      <StatePanel title={t("Plan details")} message={t("Loading plan...")} />
    );
  }

  if (error) {
    return (
      <StatePanel
        title={t("Plan details")}
        message={t("Unable to load plan.")}
      />
    );
  }

  if (!data) {
    return (
      <StatePanel title={t("Plan details")} message={t("Plan not found.")} />
    );
  }

  const descriptionLabel = data.description || t("No description provided.");
  const pricingLabel = formatPricing(data, i18n);
  const billingCadenceLabel = t("Every {interval}", {
    interval: formatInterval(data.interval, data.intervalCount, i18n),
  });
  const trialLabel =
    data.trialDays > 0
      ? t("{count} day|{count} days", { count: data.trialDays })
      : t("No trial");
  const statusClassName = data.active
    ? "inline-flex rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-sm font-medium text-emerald-700"
    : "inline-flex rounded-full border border-slate-200 bg-slate-100 px-3 py-1 text-sm font-medium text-slate-600";

  return (
    <main className="pb-8 pt-2">
      <section className="w-full rounded-[2rem] border border-[var(--color-border)] bg-white/90 p-5 sm:p-8 shadow-[0_24px_80px_rgba(15,23,42,0.08)] backdrop-blur">
        <div className="flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
          <div className="space-y-3">
            <p className="text-sm font-medium uppercase tracking-[0.24em] text-[var(--color-accent)]">
              {t("Plans")}
            </p>
            <h2 className="text-2xl sm:text-4xl font-semibold tracking-tight text-slate-950">
              {data.name}
            </h2>
            <div className="flex flex-wrap items-center gap-3">
              <p className="text-base leading-7 text-slate-600">
                {data.code} · {pricingLabel}
              </p>
              <span className={statusClassName}>
                {data.active ? t("Active plan") : t("Inactive plan")}
              </span>
            </div>
          </div>
        </div>

        <div className="mt-8 grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1.45fr)_minmax(320px,0.75fr)]">
          <div className="space-y-6">
            <DetailSection
              description={t("Catalog plan identity and commercial pricing.")}
              title={t("Plan overview")}
            >
              <DetailItem label={t("Code")} value={data.code} />
              <DetailItem label={t("Description")} value={descriptionLabel} />
              <DetailItem label={t("Product")} value={data.product.name} />
            </DetailSection>

            <DetailSection
              description={t(
                "Current catalog pricing used for new subscriptions.",
              )}
              title={t("Pricing")}
              footer={
                <div className="mt-5 rounded-[1.25rem] border border-amber-200 bg-amber-50 p-4">
                  <p className="text-sm font-semibold text-amber-900">
                    {t(
                      "Existing subscriptions keep their original price and billing interval.",
                    )}
                  </p>
                  <p className="mt-2 text-sm leading-6 text-amber-800">
                    {t(
                      "Changes affect future subscriptions only, not existing subscription snapshots.",
                    )}
                  </p>
                </div>
              }
            >
              <DetailItem label={t("Price")} value={pricingLabel} />
              <DetailItem
                label={t("Billing cadence")}
                value={billingCadenceLabel}
              />
              <DetailItem label={t("Trial")} value={trialLabel} />
            </DetailSection>
          </div>

          <aside className="space-y-6">
            <DetailSection
              description={t("Plan status and usage signals.")}
              title={t("Catalog status")}
            >
              <DetailItem
                label={t("Status")}
                value={
                  <span className={statusClassName}>
                    {data.active ? t("Active") : t("Inactive")}
                  </span>
                }
              />
              <DetailItem
                label={t("Active subscriptions")}
                value={activeSubscriptions?.total ?? t("Loading...")}
              />
              <DetailItem
                label={t("Created")}
                value={formatDate(data.createdAt)}
              />
              <DetailItem
                label={t("Updated")}
                value={formatDate(data.updatedAt)}
              />
            </DetailSection>

            {canMutateBilling ? (
              <section className="rounded-[1.5rem] border border-[var(--color-border)] bg-[var(--color-surface)] p-4 sm:p-6">
                <div className="space-y-2">
                  <h3 className="text-xl font-semibold tracking-tight text-slate-950">
                    {t("Plan actions")}
                  </h3>
                  <p className="text-sm leading-6 text-slate-600">
                    {t(
                      "Manage this plan catalog entry and destructive actions.",
                    )}
                  </p>
                </div>

                {errorMessage ? (
                  <p className="mt-5 text-sm text-red-600" role="alert">
                    {errorMessage}
                  </p>
                ) : null}

                <div className="mt-5 flex flex-wrap gap-3">
                  <button
                    className="rounded-xl bg-slate-950 px-4 py-3 text-sm font-medium text-white transition hover:bg-slate-800"
                    onClick={() => setIsEditDrawerOpen(true)}
                    type="button"
                  >
                    {t("Edit plan")}
                  </button>

                  {!isDeleteConfirmationOpen ? (
                    <button
                      className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-700 transition hover:bg-red-100 disabled:cursor-not-allowed disabled:opacity-60"
                      disabled={isDeleting}
                      onClick={() => setIsDeleteConfirmationOpen(true)}
                      type="button"
                    >
                      {t("Delete plan")}
                    </button>
                  ) : null}
                </div>

                {isDeleteConfirmationOpen ? (
                  <div className="mt-5 rounded-[1.25rem] border border-red-200 bg-red-50 p-4">
                    <div className="space-y-2">
                      <h4 className="text-base font-semibold tracking-tight text-red-900">
                        {t("Delete plan")}
                      </h4>
                      <p className="text-sm leading-6 text-red-800">
                        {t(
                          "This action will deactivate and remove this plan from active listings. This cannot be undone from the UI.",
                        )}
                      </p>
                    </div>

                    <div className="mt-4 flex flex-wrap gap-3">
                      <button
                        className="rounded-xl bg-red-700 px-4 py-3 text-sm font-medium text-white transition hover:bg-red-800 disabled:cursor-not-allowed disabled:opacity-60"
                        disabled={isDeleting}
                        onClick={handleDeletePlan}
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
          </aside>
        </div>
      </section>

      {canMutateBilling ? (
        <AdminDrawer
          description={t(
            "Update the current plan pricing, billing interval, and metadata.",
          )}
          isOpen={isEditDrawerOpen}
          onClose={() => setIsEditDrawerOpen(false)}
          title={t("Edit plan")}
        >
          <EditPlanForm
            isEmbedded
            onUpdated={() => {
              setIsEditDrawerOpen(false);
              showToast(t("Plan updated."));
            }}
            plan={data}
          />
        </AdminDrawer>
      ) : null}
    </main>
  );
}

type DetailSectionProps = {
  children: ReactNode;
  description: string;
  footer?: ReactNode;
  title: string;
};

function DetailSection({
  children,
  description,
  footer,
  title,
}: DetailSectionProps) {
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

      {footer}
    </section>
  );
}

type DetailItemProps = {
  label: string;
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
            {t("Plans")}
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
