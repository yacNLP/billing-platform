"use client";

import type { ReactNode } from "react";

import type { Offer } from "@/features/workspace-plan/types";
import { useI18n } from "@/i18n/i18n";

type OfferCardsProps = {
  offers: Offer[];
  renderAction: (offer: Offer) => ReactNode;
};

export function OfferCards({ offers, renderAction }: OfferCardsProps) {
  const { formatMoney, locale, t } = useI18n();

  return (
    <ul className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
      {offers.map((offer) => (
        <li
          className="flex flex-col rounded-[1.5rem] border border-[var(--color-border)] bg-white p-6 shadow-[0_18px_50px_rgba(15,23,42,0.06)]"
          key={offer.id}
        >
          <h3 className="text-lg font-semibold text-slate-950">{offer.name}</h3>
          <p className="mt-2 text-sm leading-6 text-slate-600">
            {locale === "fr" ? offer.description : offer.descriptionEn}
          </p>
          <p className="mt-5 flex flex-wrap items-baseline gap-x-2">
            <span className="text-3xl font-semibold tracking-tight text-slate-950">
              {offer.amount === null
                ? t("On request")
                : formatMoney(offer.amount, offer.currency)}
            </span>
            {offer.amount === null ? null : (
              <span className="text-sm text-slate-600">
                {offer.interval === "MONTH"
                  ? t("a month, excluding VAT")
                  : t("a year, excluding VAT")}
              </span>
            )}
          </p>
          <ul className="mb-6 mt-5 space-y-2 text-sm text-slate-700">
            <li>
              {offer.maxCustomers === null
                ? t("Unlimited customers")
                : t("{count} customer|Up to {count} customers", {
                    count: offer.maxCustomers,
                  })}
            </li>
            <li>
              {offer.maxMembers === null
                ? t("Unlimited members")
                : t("{count} member|Up to {count} members", {
                    count: offer.maxMembers,
                  })}
            </li>
            <li>{t("All the features")}</li>
          </ul>
          <div className="mt-auto">{renderAction(offer)}</div>
        </li>
      ))}
    </ul>
  );
}
