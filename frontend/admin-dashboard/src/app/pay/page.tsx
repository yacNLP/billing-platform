import type { Metadata } from "next";
import { Suspense } from "react";

import { PublicInvoicePage } from "@/features/online-payments/components/public-invoice-page";

export const metadata: Metadata = {
  robots: { index: false },
  // The payment page of Stripe does not need to know where this one is.
  referrer: "no-referrer",
};

export default function PayPage() {
  return (
    <Suspense>
      <PublicInvoicePage />
    </Suspense>
  );
}
