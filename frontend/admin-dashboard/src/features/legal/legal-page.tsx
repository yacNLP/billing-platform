"use client";

import { LEGAL_DOCUMENTS, type LegalSlug } from "@/features/legal/documents";
import { PublicShell } from "@/features/marketing/components/public-shell";
import { useI18n } from "@/i18n/i18n";

export function LegalPage({ slug }: { slug: LegalSlug }) {
  const { locale, t } = useI18n();
  const document = LEGAL_DOCUMENTS.find((each) => each.slug === slug)!;

  return (
    <PublicShell>
      <div className="mx-auto w-full max-w-3xl px-5 py-14">
        <div
          className="rounded-2xl border border-amber-200 bg-amber-50 px-5 py-4 text-sm leading-6 text-amber-950"
          role="note"
        >
          <p>
            {t(
              "Draft: this text has no legal value yet. It must be completed and validated by a professional.",
            )}
          </p>
          {locale === "en" ? (
            <p className="mt-2">
              {t("It is written in French, the language of the contract.")}
            </p>
          ) : null}
        </div>
        <article lang="fr">
          <h1 className="mt-8 text-3xl font-semibold tracking-tight text-slate-950 sm:text-4xl">
            {document.title}
          </h1>
          {document.sections.map(({ paragraphs, title }) => (
            <section className="mt-8" key={title}>
              <h2 className="text-lg font-semibold text-slate-950">{title}</h2>
              {paragraphs.map((paragraph) => (
                <p
                  className="mt-3 leading-7 text-slate-700"
                  key={paragraph.slice(0, 40)}
                >
                  {paragraph}
                </p>
              ))}
            </section>
          ))}
        </article>
      </div>
    </PublicShell>
  );
}
