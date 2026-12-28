"use client";

import { useState } from "react";

import { AdminDrawer } from "@/components/admin/admin-drawer";
import { useToast } from "@/components/admin/toast-provider";
import { useCan } from "@/features/auth/use-can";
import { NumberingForm } from "@/features/numbering/components/numbering-form";
import { useGetNumberingQuery } from "@/features/numbering/numbering-api";
import type {
  CurrentNumbering,
  NumberedDocument,
} from "@/features/numbering/types";
import { useI18n } from "@/i18n/i18n";

export function NumberingCard() {
  const { formatDate, t } = useI18n();
  const { showToast } = useToast();
  const canManage = useCan()("settings.manage");
  const [changing, setChanging] = useState<NumberedDocument | null>(null);
  // Each invoice issued elsewhere changes the next number.
  const { data } = useGetNumberingQuery(undefined, {
    refetchOnMountOrArgChange: true,
  });

  if (!data) {
    return null;
  }

  const kinds: [NumberedDocument, string, CurrentNumbering][] = [
    ["INVOICE", t("Invoices"), data.invoices],
    ["CREDIT_NOTE", t("Credit notes"), data.creditNotes],
  ];
  const current = changing === "INVOICE" ? data.invoices : data.creditNotes;

  return (
    <section
      aria-labelledby="numbering"
      className="w-full rounded-[2rem] border border-[var(--color-border)] bg-white/90 p-5 shadow-[0_24px_80px_rgba(15,23,42,0.08)] backdrop-blur sm:p-8"
    >
      <h3
        className="text-xl font-semibold tracking-tight text-slate-950"
        id="numbering"
      >
        {t("Numbering")}
      </h3>
      <p className="mt-3 max-w-3xl text-sm leading-6 text-slate-600">
        {t(
          "The numbers follow each other without a gap, in the order of the dates. A number already given never changes.",
        )}
      </p>
      <dl className="mt-5 grid gap-4 sm:grid-cols-2">
        {kinds.map(([kind, title, numbering]) => (
          <div
            className="rounded-xl border border-[var(--color-border)] px-4 py-4"
            key={kind}
          >
            <dt className="text-sm font-medium text-slate-700">{title}</dt>
            <dd className="mt-2 space-y-1 text-sm text-slate-600">
              <p>
                {t("Next number:")}{" "}
                <span className="font-semibold break-all text-slate-950">
                  {numbering.nextNumber}
                </span>
              </p>
              <p className="break-all">
                {numbering.lastNumber
                  ? t("Last number given: {number}", {
                      number: numbering.lastNumber,
                    })
                  : t("No number given yet")}
              </p>
              {canManage ? (
                <button
                  className="mt-2 rounded-xl border border-[var(--color-border)] bg-white px-4 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
                  onClick={() => setChanging(kind)}
                  type="button"
                >
                  {kind === "INVOICE"
                    ? t("Change the invoice numbers")
                    : t("Change the credit note numbers")}
                </button>
              ) : null}
            </dd>
          </div>
        ))}
      </dl>
      {data.history.length > 0 ? (
        <details className="mt-5 text-sm text-slate-600">
          <summary className="cursor-pointer font-medium text-slate-700">
            {t("History of the numbering")}
          </summary>
          <ul className="mt-3 space-y-3">
            {data.history.map((series, index) => (
              <li
                className="border-l-2 border-[var(--color-border)] pl-3 leading-6"
                key={index}
              >
                <span className="font-medium text-slate-950">
                  {series.kind === "INVOICE"
                    ? t("Invoices")
                    : t("Credit notes")}
                </span>{" "}
                · {t("since {date}", { date: formatDate(series.startedAt) })}
                {series.isCurrent ? ` · ${t("in use")}` : ""}
                <br />
                {series.lastNumber
                  ? t("From {first} to {last}", {
                      first: series.firstNumber,
                      last: series.lastNumber,
                    })
                  : t("From {first}, no number given", {
                      first: series.firstNumber,
                    })}
                {series.reason ? (
                  <>
                    <br />
                    {t("Reason: {reason}", { reason: series.reason })}
                  </>
                ) : null}
              </li>
            ))}
          </ul>
          <p className="mt-3">
            {t("The audit logs say who made each change.")}
          </p>
        </details>
      ) : null}

      <AdminDrawer
        description={t(
          "Applies to the next documents only. Check with your accountant before following the numbers of another software.",
        )}
        isOpen={changing !== null}
        onClose={() => setChanging(null)}
        title={
          changing === "INVOICE"
            ? t("Numbers of the invoices")
            : t("Numbers of the credit notes")
        }
      >
        {changing ? (
          <NumberingForm
            current={current}
            kind={changing}
            onSaved={(message) => {
              showToast(message);
              setChanging(null);
            }}
          />
        ) : null}
      </AdminDrawer>
    </section>
  );
}
