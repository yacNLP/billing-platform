"use client";

import { selectIsAdmin } from "@/features/auth/selectors";
import { EInvoicingCard } from "@/features/e-invoicing/components/e-invoicing-card";
import { PaymentAccountCard } from "@/features/online-payments/components/payment-account-card";
import { TenantSettingsForm } from "@/features/tenant-settings/components/tenant-settings-form";
import { PlanCard } from "@/features/workspace-plan/components/plan-card";
import { SupportAccessCard } from "@/features/workspace-plan/components/support-access-card";
import { useAppSelector } from "@/store/hooks";

export default function SettingsPage() {
  const isAdmin = useAppSelector(selectIsAdmin);

  return (
    <div className="space-y-4 pb-8">
      <TenantSettingsForm />
      <PaymentAccountCard />
      <EInvoicingCard />
      <PlanCard />
      {isAdmin ? <SupportAccessCard /> : null}
    </div>
  );
}
