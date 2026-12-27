"use client";

import { useState } from "react";

import { useI18n } from "@/i18n/i18n";
import { AdminDrawer } from "@/components/admin/admin-drawer";
import { useToast } from "@/components/admin/toast-provider";
import { useCan } from "@/features/auth/use-can";
import { CreatePlanForm } from "@/features/plans/components/create-plan-form";
import { PlansList } from "@/features/plans/components/plans-list";

export default function PlansPage() {
  const { t } = useI18n();
  const [isCreateDrawerOpen, setIsCreateDrawerOpen] = useState(false);
  const canMutateBilling = useCan()("catalog.manage");
  const { showToast } = useToast();

  return (
    <>
      <PlansList
        action={
          canMutateBilling ? (
            <button
              className="rounded-xl bg-slate-950 px-4 py-3 text-sm font-medium text-white transition hover:bg-slate-800"
              onClick={() => setIsCreateDrawerOpen(true)}
              type="button"
            >
              {t("Create plan")}
            </button>
          ) : undefined
        }
      />

      {canMutateBilling ? (
        <AdminDrawer
          description={t(
            "Add a billing plan and attach it to an active product.",
          )}
          isOpen={isCreateDrawerOpen}
          onClose={() => setIsCreateDrawerOpen(false)}
          title={t("Create plan")}
        >
          <CreatePlanForm
            isEmbedded
            onCreated={() => {
              setIsCreateDrawerOpen(false);
              showToast(t("Plan created."));
            }}
          />
        </AdminDrawer>
      ) : null}
    </>
  );
}
