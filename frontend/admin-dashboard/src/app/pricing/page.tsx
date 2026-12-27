import type { Metadata } from "next";

import { PricingPage } from "@/features/marketing/components/pricing-page";
import { getServerI18n } from "@/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getServerI18n();

  return { title: `${t("Prices")} · RevenueOps` };
}

export default function Pricing() {
  return <PricingPage />;
}
