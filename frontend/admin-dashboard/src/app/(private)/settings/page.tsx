"use client";

import { PaymentAccountCard } from "@/features/online-payments/components/payment-account-card";
import { TenantSettingsForm } from "@/features/tenant-settings/components/tenant-settings-form";

export default function SettingsPage() {
  return (
    <>
      <TenantSettingsForm />
      <PaymentAccountCard />
    </>
  );
}
