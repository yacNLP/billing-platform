"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { useI18n } from "@/i18n/i18n";
import { AdminDrawer } from "@/components/admin/admin-drawer";
import { useToast } from "@/components/admin/toast-provider";
import { useCan } from "@/features/auth/use-can";
import { CreateInvoiceForm } from "@/features/invoices/components/create-invoice-form";
import { InvoiceDrafts } from "@/features/invoices/components/invoice-drafts";
import { InvoicesList } from "@/features/invoices/components/invoices-list";
import { OneOffInvoiceForm } from "@/features/invoices/components/one-off-invoice-form";
import type { InvoiceDraft } from "@/features/invoices/invoice-drafts-api";
import { useGetTenantSettingsQuery } from "@/features/tenant-settings/tenant-settings-api";
import { ExportDrawer } from "@/features/data-export/components/export-drawer";

export default function InvoicesPage() {
  const { t } = useI18n();
  const [isCreateDrawerOpen, setIsCreateDrawerOpen] = useState(false);
  // Undefined while the form is closed, null for a new invoice.
  const [draft, setDraft] = useState<InvoiceDraft | null | undefined>();
  const { data: settings } = useGetTenantSettingsQuery();
  const router = useRouter();
  const [isExportDrawerOpen, setIsExportDrawerOpen] = useState(false);
  const can = useCan();
  const canCreate = can("invoices.manage");
  const canExport = can("data.export");
  const { showToast } = useToast();

  return (
    <>
      <InvoicesList
        action={
          canCreate || canExport ? (
            <div className="flex flex-wrap gap-3">
              {canExport ? (
                <button
                  className="rounded-xl border border-[var(--color-border)] bg-white px-4 py-3 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
                  onClick={() => setIsExportDrawerOpen(true)}
                  type="button"
                >
                  {t("Export")}
                </button>
              ) : null}
              {canCreate && settings ? (
                <button
                  className="rounded-xl border border-[var(--color-border)] bg-white px-4 py-3 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
                  onClick={() => setDraft(null)}
                  type="button"
                >
                  {t("One-off invoice")}
                </button>
              ) : null}
              {canCreate ? (
                <button
                  className="rounded-xl bg-slate-950 px-4 py-3 text-sm font-medium text-white transition hover:bg-slate-800"
                  onClick={() => setIsCreateDrawerOpen(true)}
                  type="button"
                >
                  {t("Create invoice")}
                </button>
              ) : null}
            </div>
          ) : undefined
        }
        drafts={canCreate ? <InvoiceDrafts onOpen={setDraft} /> : undefined}
      />

      {canCreate && settings ? (
        <AdminDrawer
          description={t(
            "For a website, an installation or any service outside a subscription. It never counts in the recurring revenue.",
          )}
          isOpen={draft !== undefined}
          onClose={() => setDraft(undefined)}
          title={
            draft
              ? t("Draft of {name}", { name: draft.customer.name })
              : t("One-off invoice")
          }
        >
          <OneOffInvoiceForm
            draft={draft ?? null}
            onDone={(message) => {
              setDraft(undefined);
              showToast(message);
            }}
            onIssued={(id) => router.push(`/invoices/${id}`)}
            settings={settings}
          />
        </AdminDrawer>
      ) : null}

      {canExport ? (
        <ExportDrawer
          filters={["status", "search"]}
          isOpen={isExportDrawerOpen}
          onClose={() => setIsExportDrawerOpen(false)}
          table="invoices"
        />
      ) : null}

      {canCreate ? (
        <AdminDrawer
          description={t(
            "Select a subscription and review the prefilled invoice details before creating a manual invoice.",
          )}
          isOpen={isCreateDrawerOpen}
          onClose={() => setIsCreateDrawerOpen(false)}
          title={t("Create invoice")}
        >
          <CreateInvoiceForm
            onCreated={() => {
              setIsCreateDrawerOpen(false);
              showToast(t("Invoice created."));
            }}
          />
        </AdminDrawer>
      ) : null}
    </>
  );
}
