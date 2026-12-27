"use client";

import { useId, useState } from "react";

import { useI18n } from "@/i18n/i18n";
import { FormError } from "@/components/admin/form-field";
import { useImportCustomersMutation } from "@/features/customers/customers-api";
import type { CustomersImportReport } from "@/features/customers/types";

const EXAMPLE = `Nom;Email;SIREN;N° TVA;Adresse;Code postal;Ville;Pays
Boulangerie Martin;contact@boulangerie-martin.example;;;12 rue des Lilas;69003;Lyon;FR`;

/** Shows what a file would do, then imports it. */
export function ImportCustomers({
  onImported,
}: {
  onImported: (message: string) => void;
}) {
  const { getErrorMessage, t, tApi } = useI18n();
  const inputId = useId();
  const [file, setFile] = useState<File | null>(null);
  const [report, setReport] = useState<CustomersImportReport | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [importCustomers, { isLoading }] = useImportCustomersMutation();

  async function send(selected: File, isDryRun: boolean) {
    setErrorMessage(null);

    try {
      return await importCustomers({ file: selected, isDryRun }).unwrap();
    } catch (error) {
      setErrorMessage(getErrorMessage(error, t("Unable to read this file.")));
      return null;
    }
  }

  async function handleImport() {
    const result = file ? await send(file, false) : null;

    if (result) {
      onImported(
        t("{count} customer imported.|{count} customers imported.", {
          count: result.created,
        }),
      );
    }
  }

  return (
    <div className="space-y-5 text-sm leading-6 text-slate-700">
      <p>
        {t(
          "The first line names the columns, in French or in English. Only the name and the email are required. A customer whose email is already there is not changed.",
        )}
      </p>
      <a
        className="font-medium text-[var(--color-accent)] underline"
        download="clients.csv"
        href={`data:text/csv;charset=utf-8,${encodeURIComponent(`\uFEFF${EXAMPLE}`)}`}
      >
        {t("Download an example")}
      </a>

      <div className="space-y-2">
        <label className="font-medium" htmlFor={inputId}>
          {t("CSV file, 1 MB at most")}
        </label>
        <input
          accept=".csv,text/csv"
          className="w-full rounded-xl border border-[var(--color-border)] bg-white px-4 py-3 file:mr-4 file:rounded-lg file:border-0 file:bg-slate-100 file:px-3 file:py-1.5 file:text-sm file:font-medium"
          disabled={isLoading}
          id={inputId}
          onChange={async (event) => {
            const selected = event.target.files?.[0] ?? null;
            setFile(selected);
            setReport(null);
            setReport(selected ? await send(selected, true) : null);
          }}
          type="file"
        />
      </div>

      {isLoading ? <p role="status">{t("Reading the file...")}</p> : null}
      <FormError message={errorMessage} />

      {report ? (
        <div className="space-y-4" role="status">
          <dl className="grid grid-cols-3 gap-3 rounded-[1.25rem] border border-[var(--color-border)] bg-[var(--color-surface)] p-4">
            <Count label={t("To add")} value={report.created} />
            <Count label={t("Already there")} value={report.existing} />
            <Count label={t("With an error")} value={report.invalid} />
          </dl>
          {report.ignoredColumns.length > 0 ? (
            <p>
              {t("Ignored columns: {columns}", {
                columns: report.ignoredColumns.join(", "),
              })}
            </p>
          ) : null}
          {report.problems.length > 0 ? (
            <ul className="max-h-60 space-y-1 overflow-y-auto rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-amber-900">
              {report.problems.map(({ line, message }) => (
                <li key={line}>
                  {t("Line {line}: {message}", {
                    line,
                    message: tApi(message),
                  })}
                </li>
              ))}
            </ul>
          ) : null}
          <button
            className="rounded-xl bg-slate-950 px-4 py-3 text-sm font-medium text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60"
            disabled={isLoading || report.created === 0}
            onClick={handleImport}
            type="button"
          >
            {report.created === 0
              ? t("Nothing to import")
              : t("Import {count} customer|Import {count} customers", {
                  count: report.created,
                })}
          </button>
        </div>
      ) : null}
    </div>
  );
}

function Count({ label, value }: { label: string; value: number }) {
  return (
    <div>
      <dt className="text-xs font-medium text-slate-600">{label}</dt>
      <dd className="break-words mt-1 text-2xl font-semibold tracking-tight text-slate-950">
        {value}
      </dd>
    </div>
  );
}
