"use client";

import { useCan } from "@/features/auth/use-can";
import { EInvoicingCard } from "@/features/e-invoicing/components/e-invoicing-card";
import { NumberingCard } from "@/features/numbering/components/numbering-card";
import { EmailWordingsCard } from "@/features/email-wordings/components/email-wordings-card";
import { PaymentAccountCard } from "@/features/online-payments/components/payment-account-card";
import { DocumentLookCard } from "@/features/tenant-settings/components/document-look-card";
import { TenantSettingsForm } from "@/features/tenant-settings/components/tenant-settings-form";
import { PlanCard } from "@/features/workspace-plan/components/plan-card";
import { SupportAccessCard } from "@/features/workspace-plan/components/support-access-card";
import { WorkspaceSecurity } from "@/features/workspace/components/workspace-security";

export default function SettingsPage() {
  const canManage = useCan()("workspace.manage");

  return (
    <div className="space-y-4 pb-8">
      <TenantSettingsForm />
      <DocumentLookCard />
      <NumberingCard />
      <EmailWordingsCard />
      <PaymentAccountCard />
      <EInvoicingCard />
      <PlanCard />
      {canManage ? <WorkspaceSecurity /> : null}
      {canManage ? <SupportAccessCard /> : null}
    </div>
  );
}
