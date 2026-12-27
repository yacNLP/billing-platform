import type { Metadata } from "next";
import { Suspense, type ReactNode } from "react";

import { PortalShell } from "@/features/portal/components/portal-shell";

export const metadata: Metadata = {
  robots: { index: false },
  // The payment page of Stripe does not need to know where this one is.
  referrer: "no-referrer",
};

export default async function PortalLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ key: string }>;
}) {
  const { key } = await params;

  return (
    <Suspense>
      <PortalShell companyKey={key}>{children}</PortalShell>
    </Suspense>
  );
}
