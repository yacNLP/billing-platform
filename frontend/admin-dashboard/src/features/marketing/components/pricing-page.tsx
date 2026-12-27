"use client";

import Link from "next/link";

import { selectIsAuthenticated } from "@/features/auth/selectors";
import { PublicShell } from "@/features/marketing/components/public-shell";
import { OfferCards } from "@/features/workspace-plan/components/offer-cards";
import { useGetPublicOffersQuery } from "@/features/workspace-plan/workspace-plan-api";
import { useI18n } from "@/i18n/i18n";
import { useAppSelector } from "@/store/hooks";

const buttonClassName =
  "block rounded-xl bg-slate-950 px-4 py-3 text-center text-sm font-medium text-white transition hover:bg-slate-800";

export function PricingPage() {
  const { t } = useI18n();
  const isAuthenticated = useAppSelector(selectIsAuthenticated);
  const { data: offers, isError, refetch } = useGetPublicOffersQuery();

  return (
    <PublicShell>
      <div className="mx-auto w-full max-w-6xl px-5 py-14">
        <h1 className="text-4xl font-semibold tracking-tight text-slate-950">
          {t("Prices")}
        </h1>

        {isError ? (
          <div className="mt-6" role="alert">
            <p className="text-slate-700">{t("Unable to load the prices.")}</p>
            <button
              className="mt-3 rounded-xl border border-[var(--color-border-strong)] bg-white px-4 py-3 text-sm font-medium text-slate-800"
              onClick={() => refetch()}
              type="button"
            >
              {t("Try again")}
            </button>
          </div>
        ) : !offers ? (
          <p className="mt-6 text-slate-600" role="status">
            {t("Loading the prices...")}
          </p>
        ) : offers.length === 0 ? (
          <div className="mt-6 max-w-2xl space-y-6">
            <p className="text-lg leading-8 text-slate-600">
              {t(
                "RevenueOps is in its pilot phase: the prices are being decided with the first companies. Until then, a workspace is free and has no limit.",
              )}
            </p>
            <Link className={`${buttonClassName} w-fit`} href="/signup">
              {t("Create a workspace")}
            </Link>
          </div>
        ) : (
          <>
            <p className="mb-8 mt-5 max-w-2xl text-lg leading-8 text-slate-600">
              {t(
                "Try for free, without a payment card. At the end, subscribe or leave with your data: nothing is charged by itself.",
              )}
            </p>
            <h2 className="sr-only">{t("Offers")}</h2>
            <OfferCards
              offers={offers}
              renderAction={({ code, name, trialDays }) => (
                <Link
                  aria-label={
                    isAuthenticated
                      ? undefined
                      : t(
                          "Try {name} for {count} day|Try {name} for {count} days",
                          { name, count: trialDays },
                        )
                  }
                  className={buttonClassName}
                  href={
                    isAuthenticated
                      ? "/settings/plan"
                      : `/signup?offer=${encodeURIComponent(code)}`
                  }
                >
                  {isAuthenticated
                    ? t("See the subscription")
                    : t("Try for {count} day|Try for {count} days", {
                        count: trialDays,
                      })}
                </Link>
              )}
            />
            <p className="mt-8 max-w-2xl text-sm leading-6 text-slate-600">
              {t(
                "The fees of Stripe on the payments of your customers are not included: Stripe charges them to you.",
              )}
            </p>
          </>
        )}
      </div>
    </PublicShell>
  );
}
