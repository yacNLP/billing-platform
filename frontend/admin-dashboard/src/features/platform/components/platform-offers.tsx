"use client";

import { useState } from "react";

import { AdminDrawer } from "@/components/admin/admin-drawer";
import { PageHeader } from "@/components/admin/page-header";
import { OfferForm } from "@/features/platform/components/offer-form";
import { useGetPlatformOffersQuery } from "@/features/platform/platform-api";
import type { PlatformOffer } from "@/features/platform/types";
import { useI18n } from "@/i18n/i18n";

export function PlatformOffers() {
  const { formatMoney, t } = useI18n();
  const [drawer, setDrawer] = useState<PlatformOffer | "new" | null>(null);
  const { data: offers, isError } = useGetPlatformOffersQuery();

  return (
    <main className="pb-8 pt-2">
      <section className="w-full rounded-[2rem] border border-[var(--color-border)] bg-white/90 p-5 shadow-[0_24px_80px_rgba(15,23,42,0.08)] sm:p-8">
        <PageHeader
          action={
            <button
              className="rounded-xl bg-slate-950 px-4 py-3 text-sm font-medium text-white transition hover:bg-slate-800"
              onClick={() => setDrawer("new")}
              type="button"
            >
              {t("New offer")}
            </button>
          }
          description={t(
            "What RevenueOps sells. As long as no offer is published, new companies are pilots: nothing limits them.",
          )}
          eyebrow={t("Internal administration")}
          title={t("RevenueOps offers")}
        />

        {isError ? (
          <p className="mt-6 text-sm text-red-700" role="alert">
            {t("Unable to load the offers.")}
          </p>
        ) : null}
        {offers?.length === 0 ? (
          <p className="mt-6 text-sm text-slate-600">{t("No offer yet.")}</p>
        ) : null}
        {offers?.length ? (
          <ul className="mt-6 divide-y divide-[var(--color-border)] rounded-[1.25rem] border border-[var(--color-border)] bg-white">
            {offers.map((offer) => (
              <li
                className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between"
                key={offer.id}
              >
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-slate-950">
                    {offer.name}
                    <span
                      className={`rounded-full border px-3 py-1 text-xs font-semibold ${
                        offer.isPublic
                          ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                          : "border-slate-200 bg-slate-100 text-slate-700"
                      }`}
                    >
                      {offer.isPublic ? t("Published") : t("Hidden")}
                    </span>
                  </p>
                  <p className="mt-1 text-sm text-slate-600">
                    {offer.amount === null
                      ? t("On request")
                      : `${formatMoney(offer.amount, offer.currency)} ${
                          offer.interval === "MONTH"
                            ? t("a month, excluding VAT")
                            : t("a year, excluding VAT")
                        }`}{" "}
                    ·{" "}
                    {t("{count} company|{count} companies", {
                      count: offer._count.plans,
                    })}
                    {offer.stripePriceId
                      ? ""
                      : ` · ${t("No Stripe price: cannot be bought")}`}
                  </p>
                </div>
                <button
                  aria-label={t("Edit {name}", { name: offer.name })}
                  className="rounded-xl border border-[var(--color-border)] bg-white px-4 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
                  onClick={() => setDrawer(offer)}
                  type="button"
                >
                  {t("Edit")}
                </button>
              </li>
            ))}
          </ul>
        ) : null}
      </section>

      <AdminDrawer
        description={t(
          "A change of limit also applies to the companies that already have this offer. What they already have stays.",
        )}
        isOpen={drawer !== null}
        onClose={() => setDrawer(null)}
        title={drawer === "new" ? t("New offer") : t("Edit the offer")}
      >
        <OfferForm
          offer={drawer === "new" || !drawer ? undefined : drawer}
          onSaved={() => setDrawer(null)}
        />
      </AdminDrawer>
    </main>
  );
}
