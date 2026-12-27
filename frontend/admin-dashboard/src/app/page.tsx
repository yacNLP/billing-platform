import type { Metadata } from "next";

import { LandingPage } from "@/features/marketing/components/landing-page";
import { getServerI18n } from "@/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();

  return {
    title: t("RevenueOps, the billing of B2B subscriptions"),
    description: t(
      "RevenueOps creates the invoices of your B2B subscriptions, sends them, collects them and follows up the late ones.",
    ),
  };
}

export default function HomePage() {
  return <LandingPage />;
}
