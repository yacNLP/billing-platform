"use client";

import { useState } from "react";

import { useI18n } from "@/i18n/i18n";
import { AdminDrawer } from "@/components/admin/admin-drawer";
import { useToast } from "@/components/admin/toast-provider";
import { selectCanMutateBilling } from "@/features/auth/selectors";
import { CreateSubscriptionForm } from "@/features/subscriptions/components/create-subscription-form";
import { SubscriptionsList } from "@/features/subscriptions/components/subscriptions-list";
import { useAppSelector } from "@/store/hooks";

export default function SubscriptionsPage() {
  const { t } = useI18n();
  const [isCreateDrawerOpen, setIsCreateDrawerOpen] = useState(false);
  const canMutateBilling = useAppSelector(selectCanMutateBilling);
  const { showToast } = useToast();

  return (
    <>
      <SubscriptionsList
        action={
          canMutateBilling ? (
            <button
              className="rounded-xl bg-slate-950 px-4 py-3 text-sm font-medium text-white transition hover:bg-slate-800"
              onClick={() => setIsCreateDrawerOpen(true)}
              type="button"
            >
              {t("Create subscription")}
            </button>
          ) : undefined
        }
      />

      {canMutateBilling ? (
        <AdminDrawer
          description={t(
            "Choose the customer, product, and plan before confirming the subscription.",
          )}
          isOpen={isCreateDrawerOpen}
          onClose={() => setIsCreateDrawerOpen(false)}
          title={t("Create subscription")}
        >
          <CreateSubscriptionForm
            isEmbedded
            onCreated={() => {
              setIsCreateDrawerOpen(false);
              showToast(t("Subscription created."));
            }}
          />
        </AdminDrawer>
      ) : null}
    </>
  );
}
