"use client";

import { useState } from "react";

import { useI18n } from "@/i18n/i18n";
import { AdminDrawer } from "@/components/admin/admin-drawer";
import { useToast } from "@/components/admin/toast-provider";
import { selectCanMutateBilling } from "@/features/auth/selectors";
import { CreatePaymentForm } from "@/features/payments/components/create-payment-form";
import { PaymentsList } from "@/features/payments/components/payments-list";
import { ExportButton } from "@/features/data-export/components/export-button";
import { useAppSelector } from "@/store/hooks";

export default function PaymentsPage() {
  const { t } = useI18n();
  const [isCreateDrawerOpen, setIsCreateDrawerOpen] = useState(false);
  const canMutateBilling = useAppSelector(selectCanMutateBilling);
  const { showToast } = useToast();

  return (
    <>
      <PaymentsList
        action={
          canMutateBilling ? (
            <div className="flex flex-wrap gap-3">
              <ExportButton filters={["status", "search"]} table="payments" />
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
