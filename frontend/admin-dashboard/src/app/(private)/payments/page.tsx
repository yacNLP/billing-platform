"use client";

import { useState } from "react";

import { useI18n } from "@/i18n/i18n";
import { AdminDrawer } from "@/components/admin/admin-drawer";
import { useToast } from "@/components/admin/toast-provider";
import { selectCanMutateBilling } from "@/features/auth/selectors";
import { CreatePaymentForm } from "@/features/payments/components/create-payment-form";
import { PaymentsList } from "@/features/payments/components/payments-list";
import { ExportDrawer } from "@/features/data-export/components/export-drawer";
import { useAppSelector } from "@/store/hooks";

export default function PaymentsPage() {
  const { t } = useI18n();
  const [isCreateDrawerOpen, setIsCreateDrawerOpen] = useState(false);
  const [isExportDrawerOpen, setIsExportDrawerOpen] = useState(false);
  const canMutateBilling = useAppSelector(selectCanMutateBilling);
  const { showToast } = useToast();

  return (
    <>
      <PaymentsList
        action={
          canMutateBilling ? (
            <div className="flex flex-wrap gap-3">
              <button
                className="rounded-xl border border-[var(--color-border)] bg-white px-4 py-3 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
                onClick={() => setIsExportDrawerOpen(true)}
                type="button"
              >
                {t("Export")}
              </button>
              <button
                className="rounded-xl bg-slate-950 px-4 py-3 text-sm font-medium text-white transition hover:bg-slate-800"
                onClick={() => setIsCreateDrawerOpen(true)}
                type="button"
              >
                {t("Create payment")}
              </button>
            </div>
          ) : undefined
        }
      />

      {canMutateBilling ? (
        <ExportDrawer
          filters={["status", "search"]}
          isOpen={isExportDrawerOpen}
          onClose={() => setIsExportDrawerOpen(false)}
          table="payments"
        />
      ) : null}

      {canMutateBilling ? (
        <AdminDrawer
          description={t(
            "Select an open invoice, review the payment details, and record the payment outcome.",
          )}
          isOpen={isCreateDrawerOpen}
          onClose={() => setIsCreateDrawerOpen(false)}
          title={t("Create payment")}
        >
          <CreatePaymentForm
            onCreated={() => {
              setIsCreateDrawerOpen(false);
              showToast(t("Payment created."));
            }}
          />
        </AdminDrawer>
      ) : null}
    </>
  );
}
