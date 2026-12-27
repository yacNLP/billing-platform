"use client";

import { useSearchParams } from "next/navigation";
import { useState } from "react";

import { useI18n } from "@/i18n/i18n";
import { AdminDrawer } from "@/components/admin/admin-drawer";
import { FormField, SubmitButton } from "@/components/admin/form-field";
import { useExport } from "@/features/data-export/use-export";

type ExportDrawerProps = {
  /** The filters of the list, which the file follows. */
  filters: readonly string[];
  isOpen: boolean;
  onClose: () => void;
  table: "invoices" | "payments";
};

/** Asks for the period, then saves the filtered list as a CSV file. */
export function ExportDrawer({
  filters,
  isOpen,
  onClose,
  table,
}: ExportDrawerProps) {
  const { t } = useI18n();

  return (
    <AdminDrawer
      description={t(
        "A CSV file for a spreadsheet, with the filters of the list.",
      )}
      isOpen={isOpen}
      onClose={onClose}
      title={table === "invoices" ? t("Export invoices") : t("Export payments")}
    >
      <ExportForm filters={filters} onSaved={onClose} table={table} />
    </AdminDrawer>
  );
}

function ExportForm({
  filters,
  onSaved,
  table,
}: Pick<ExportDrawerProps, "filters" | "table"> & { onSaved: () => void }) {
  const { t } = useI18n();
  const searchParams = useSearchParams();
  const { isLoading, save } = useExport();
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");

  return (
    <form
      className="space-y-5"
      onSubmit={async (event) => {
        event.preventDefault();
        const params = Object.fromEntries(
          [
            ...filters.map((name) => [name, searchParams.get(name)]),
            ["from", from],
            ["to", to],
          ].filter(([, value]) => value),
        ) as Record<string, string>;

        if (await save({ path: `/exports/${table}`, params }, `${table}.csv`)) {
          onSaved();
        }
      }}
    >
      <FormField
        hint={
          table === "invoices"
            ? t(
                "First day of issue. Leave empty to start from the first invoice.",
              )
            : t(
                "First day of payment. Leave empty to start from the first payment.",
              )
        }
        label={t("From")}
        max={to || undefined}
        onChange={setFrom}
        type="date"
        value={from}
      />
      <FormField
        label={t("To")}
        min={from || undefined}
        onChange={setTo}
        type="date"
        value={to}
      />
      <SubmitButton isLoading={isLoading} loadingLabel={t("Exporting...")}>
        {t("Download the CSV file")}
      </SubmitButton>
    </form>
  );
}
