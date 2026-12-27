"use client";

import { useState } from "react";

import { useI18n } from "@/i18n/i18n";
import { AdminDrawer } from "@/components/admin/admin-drawer";
import { useToast } from "@/components/admin/toast-provider";
import { selectCanMutateBilling } from "@/features/auth/selectors";
import { CustomerForm } from "@/features/customers/components/customer-form";
import { CustomersList } from "@/features/customers/components/customers-list";
import { ImportCustomers } from "@/features/customers/components/import-customers";
import { useExport } from "@/features/data-export/use-export";
import { useAppSelector } from "@/store/hooks";

const secondaryClassName =
  "rounded-xl border border-[var(--color-border)] bg-white px-4 py-3 text-sm font-medium text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60";

export default function CustomersPage() {
  const { t } = useI18n();
  const [isCreateDrawerOpen, setIsCreateDrawerOpen] = useState(false);
  const [isImportDrawerOpen, setIsImportDrawerOpen] = useState(false);
  const { isLoading, save } = useExport();
  const canMutateBilling = useAppSelector(selectCanMutateBilling);
  const { showToast } = useToast();

  return (
    <>
      <CustomersList
        action={
          canMutateBilling ? (
            <div className="flex flex-wrap gap-3">
              <button
                className={secondaryClassName}
                onClick={() => setIsImportDrawerOpen(true)}
                type="button"
              >
                {t("Import")}
              </button>
              <button
                className={secondaryClassName}
                disabled={isLoading}
                onClick={() =>
                  save({ path: "/exports/customers" }, "customers.csv")
                }
                type="button"
              >
                {t("Export")}
              </button>
              <button
                className="rounded-xl bg-slate-950 px-4 py-3 text-sm font-medium text-white transition hover:bg-slate-800"
                onClick={() => setIsCreateDrawerOpen(true)}
                type="button"
              >
                {t("Create customer")}
              </button>
            </div>
          ) : undefined
        }
      />

      {canMutateBilling ? (
        <AdminDrawer
          description={t(
            "Only the name and email are required now. An invoice also needs the address.",
          )}
          isOpen={isCreateDrawerOpen}
          onClose={() => setIsCreateDrawerOpen(false)}
          title={t("Create customer")}
        >
          <CustomerForm
            onSaved={(message) => {
              setIsCreateDrawerOpen(false);
              showToast(message);
            }}
          />
        </AdminDrawer>
      ) : null}

      {canMutateBilling ? (
        <AdminDrawer
          description={t(
            "Add customers from a spreadsheet saved as a CSV file.",
          )}
          isOpen={isImportDrawerOpen}
          onClose={() => setIsImportDrawerOpen(false)}
          title={t("Import customers")}
        >
          <ImportCustomers
            onImported={(message) => {
              setIsImportDrawerOpen(false);
              showToast(message);
            }}
          />
        </AdminDrawer>
      ) : null}
    </>
  );
}
