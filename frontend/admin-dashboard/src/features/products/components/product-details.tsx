"use client";

import type { ReactNode } from "react";
import { useState } from "react";
import { useRouter } from "next/navigation";

import { useI18n } from "@/i18n/i18n";
import { AdminDrawer } from "@/components/admin/admin-drawer";
import { useToast } from "@/components/admin/toast-provider";
import { selectCanMutateBilling } from "@/features/auth/selectors";
import { useGetPlansQuery } from "@/features/plans/plans-api";
import { EditProductForm } from "@/features/products/components/edit-product-form";
import {
  useDeleteProductMutation,
  useGetProductByIdQuery,
} from "@/features/products/products-api";
import { useAppSelector } from "@/store/hooks";

type ProductDetailsProps = {
  id: number;
};

export function ProductDetails({ id }: ProductDetailsProps) {
  const { formatDate, formatMoney, getErrorMessage, t } = useI18n();
  const router = useRouter();
  const canMutateBilling = useAppSelector(selectCanMutateBilling);
  const { showToast } = useToast();
  const { data, error, isLoading } = useGetProductByIdQuery(id);
  const { data: plans } = useGetPlansQuery({
    page: 1,
    pageSize: 50,
    productId: id,
  });
  const { data: activePlans } = useGetPlansQuery({
    page: 1,
    pageSize: 1,
    productId: id,
    active: "true",
  });
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isEditDrawerOpen, setIsEditDrawerOpen] = useState(false);
  const [isDeleteConfirmationOpen, setIsDeleteConfirmationOpen] =
    useState(false);
  const [deleteProduct, { isLoading: isDeleting }] = useDeleteProductMutation();

  async function handleDeleteProduct() {
    setErrorMessage(null);

    try {
      await deleteProduct(id).unwrap();
      showToast(t("Product deleted."));
      router.push("/products");
    } catch (error) {
      setErrorMessage(getErrorMessage(error, t("Unable to delete product.")));
    }
  }

  if (isLoading) {
    return (
      <StatePanel
        title={t("Product details")}
        message={t("Loading product...")}
      />
    );
  }

  if (error) {
    return (
      <StatePanel
        title={t("Product details")}
        message={t("Unable to load product.")}
      />
    );
  }

  if (!data) {
    return (
      <StatePanel
        title={t("Product details")}
        message={t("Product not found.")}
      />
    );
  }

  const descriptionLabel = data.description || t("No description provided.");
  const linkedPlans = plans?.data;
  const linkedPlansCount = plans?.total;
  const activePlansCount = activePlans?.total;
  const inactivePlansCount =
    linkedPlansCount !== undefined && activePlansCount !== undefined
      ? linkedPlansCount - activePlansCount
      : undefined;
  const statusClassName = data.isActive
    ? "inline-flex rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-sm font-medium text-emerald-700"
    : "inline-flex rounded-full border border-slate-200 bg-slate-100 px-3 py-1 text-sm font-medium text-slate-600";

  return (
    <main className="pb-8 pt-2">
      <section className="w-full rounded-[2rem] border border-[var(--color-border)] bg-white/90 p-5 sm:p-8 shadow-[0_24px_80px_rgba(15,23,42,0.08)] backdrop-blur">
        <div className="flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
          <div className="space-y-3">
            <p className="text-sm font-medium uppercase tracking-[0.24em] text-[var(--color-accent)]">
              {t("Products")}
            </p>
            <h2 className="text-2xl sm:text-4xl font-semibold tracking-tight text-slate-950">
              {data.name}
            </h2>
            <div className="flex flex-wrap items-center gap-3">
              <p className="text-base leading-7 text-slate-600">
                {t("Product ID #{id}", { id: data.id })}
              </p>
              <span className={statusClassName}>
                {data.isActive
                  ? t("Active catalog item")
                  : t("Inactive catalog item")}
              </span>
            </div>
          </div>
        </div>

        <div className="mt-8 grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1.45fr)_minmax(320px,0.75fr)]">
          <div className="space-y-6">
            <DetailSection
              description={t(
                "Catalog identity used to group commercial plans.",
              )}
              title={t("Product overview")}
            >
              <DetailItem label={t("Name")} value={data.name} />
              <DetailItem label={t("Description")} value={descriptionLabel} />
            </DetailSection>

            <DetailSection
              description={t("Plans currently linked to this catalog product.")}
              title={t("Linked plans")}
            >
              <DetailItem
                label={t("Plans linked")}
                value={
                  linkedPlansCount !== undefined
                    ? linkedPlansCount
                    : t("Loading...")
                }
              />
              <DetailItem
                label={t("Active plans")}
                value={
                  activePlansCount !== undefined
                    ? activePlansCount
                    : t("Loading...")
                }
              />
              <DetailItem
                label={t("Inactive plans")}
                value={
                  inactivePlansCount !== undefined
                    ? inactivePlansCount
                    : t("Loading...")
                }
              />
            </DetailSection>

            <section className="rounded-[1.5rem] border border-[var(--color-border)] bg-[var(--color-surface)] p-4 sm:p-6">
              <div className="space-y-2">
                <h3 className="text-xl font-semibold tracking-tight text-slate-950">
                  {t("Plans using this product")}
                </h3>
                <p className="text-sm leading-6 text-slate-600">
                  {t(
                    "Compact view of the catalog plans currently attached to this product.",
                  )}
                </p>
              </div>

              <div className="mt-5 divide-y divide-[var(--color-border)] rounded-[1.25rem] border border-[var(--color-border)] bg-white">
                {!linkedPlans ? (
                  <p className="px-4 py-3 text-sm text-slate-600">
                    {t("Loading plans...")}
                  </p>
                ) : linkedPlans.length === 0 ? (
                  <p className="px-4 py-3 text-sm text-slate-600">
                    {t("No plans are linked to this product yet.")}
                  </p>
                ) : (
                  linkedPlans.map((plan) => (
                    <div
                      className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
                      key={plan.id}
                    >
                      <div>
                        <p className="text-sm font-semibold text-slate-950">
                          {plan.name}
                        </p>
                        <p className="text-xs uppercase tracking-[0.16em] text-slate-600">
                          {plan.code}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 sm:justify-end">
                        <span className="text-sm font-semibold text-slate-950">
                          {formatMoney(plan.amount, plan.currency)} /{" "}
                          {plan.interval.toLowerCase()}
                        </span>
                        <span
                          className={
                            plan.active
                              ? "inline-flex rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-medium text-emerald-700"
                              : "inline-flex rounded-full border border-slate-200 bg-slate-100 px-3 py-1 text-xs font-medium text-slate-600"
                          }
                        >
                          {plan.active ? t("ACTIVE") : t("INACTIVE")}
                        </span>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </section>
          </div>

          <aside className="space-y-6">
            <DetailSection
              description={t("Current catalog state and creation date.")}
              title={t("Catalog status")}
            >
              <DetailItem
                label={t("Status")}
                value={
                  <span className={statusClassName}>
                    {data.isActive ? t("Active") : t("Inactive")}
                  </span>
                }
              />
              <DetailItem
                label={t("Created")}
                value={formatDate(data.createdAt)}
              />
            </DetailSection>

            {canMutateBilling ? (
              <section className="rounded-[1.5rem] border border-[var(--color-border)] bg-[var(--color-surface)] p-4 sm:p-6">
                <div className="space-y-2">
                  <h3 className="text-xl font-semibold tracking-tight text-slate-950">
                    {t("Product actions")}
                  </h3>
                  <p className="text-sm leading-6 text-slate-600">
                    {t(
                      "Manage this product catalog entry and destructive actions.",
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
                    {t("Edit product")}
                  </button>

                  {!isDeleteConfirmationOpen ? (
                    <button
                      className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-700 transition hover:bg-red-100 disabled:cursor-not-allowed disabled:opacity-60"
                      disabled={isDeleting}
                      onClick={() => setIsDeleteConfirmationOpen(true)}
                      type="button"
                    >
                      {t("Delete product")}
                    </button>
                  ) : null}
                </div>

                {isDeleteConfirmationOpen ? (
                  <div className="mt-5 rounded-[1.25rem] border border-red-200 bg-red-50 p-4">
                    <div className="space-y-2">
                      <h4 className="text-base font-semibold tracking-tight text-red-900">
                        {t("Delete product")}
                      </h4>
                      <p className="text-sm leading-6 text-red-800">
                        {t(
                          "This action will permanently delete this product. This cannot be undone.",
                        )}
                      </p>
                    </div>

                    <div className="mt-4 flex flex-wrap gap-3">
                      <button
                        className="rounded-xl bg-red-700 px-4 py-3 text-sm font-medium text-white transition hover:bg-red-800 disabled:cursor-not-allowed disabled:opacity-60"
                        disabled={isDeleting}
                        onClick={handleDeleteProduct}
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
            "Update the current product name, description, and active status.",
          )}
          isOpen={isEditDrawerOpen}
          onClose={() => setIsEditDrawerOpen(false)}
          title={t("Edit product")}
        >
          <EditProductForm
            isEmbedded
            onUpdated={() => {
              setIsEditDrawerOpen(false);
              showToast(t("Product updated."));
            }}
            product={data}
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
            {t("Products")}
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
