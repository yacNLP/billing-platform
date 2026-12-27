"use client";

import { useState } from "react";

import type { MessageKey } from "@/i18n/create-i18n";
import { useI18n } from "@/i18n/i18n";
import { AdminDrawer } from "@/components/admin/admin-drawer";
import { DataTable } from "@/components/admin/data-table";
import { FormError, FormField } from "@/components/admin/form-field";
import { PageHeader } from "@/components/admin/page-header";
import { SectionCard } from "@/components/admin/section-card";
import { useToast } from "@/components/admin/toast-provider";
import {
  useCreateAccountingExportMutation,
  useGetAccountingExportsQuery,
  useGetAccountingPreviewQuery,
  useGetAccountingSettingsQuery,
} from "@/features/accounting/accounting-api";
import { AccountingSettingsForm } from "@/features/accounting/components/accounting-settings-form";
import type {
  AccountingExport,
  AccountingFormat,
  AccountingPeriod,
  AccountingPreview,
} from "@/features/accounting/types";
import { useExport } from "@/features/data-export/use-export";

const secondaryClassName =
  "rounded-xl border border-[var(--color-border)] bg-white px-4 py-3 text-sm font-medium text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60";

const FORMATS: Record<AccountingFormat, MessageKey> = {
  FEC: "Accounting software (FEC layout)",
  CSV: "Spreadsheet (CSV)",
};

/** The labels of the accounts, which the file has in French. */
const ACCOUNT_LABELS: Record<string, MessageKey | undefined> = {
  Clients: "Customers",
  "Prestations de services et ventes": "Sales",
  "Ventes sans TVA à l’étranger": "Sales abroad",
  "TVA collectée": "Collected VAT",
  Banque: "Bank",
  "Paiements en ligne": "Online payments",
  "Frais sur paiements en ligne": "Online payment fees",
};

export function AccountingPage() {
  const { t } = useI18n();
  const { showToast } = useToast();
  const [period, setPeriod] = useState(previousMonth);
  const [isEditing, setIsEditing] = useState(false);
  const { data: settings } = useGetAccountingSettingsQuery();
  const isComplete =
    period.from !== "" && period.to !== "" && period.from <= period.to;

  return (
    <main className="space-y-8 pb-8 pt-2">
      <PageHeader
        action={
          <button
            className={secondaryClassName}
            disabled={!settings}
            onClick={() => setIsEditing(true)}
            type="button"
          >
            {t("Accounts and journals")}
          </button>
        }
        description={t(
          "The entries of your sales and of the money received, to import into the accounting software of your accountant.",
        )}
        eyebrow={t("Analysis")}
        title={t("Accounting")}
      />

      <p className="rounded-[1.25rem] border border-amber-200 bg-amber-50 px-5 py-4 text-sm leading-6 text-amber-950">
        {t(
          "Have your accountant check the first export. These entries only cover what RevenueOps knows: they are not the complete accounts of your company, nor its legal FEC.",
        )}
      </p>

      <SectionCard
        description={t(
          "Choose whole months already over: the next export then starts where this one stops.",
        )}
        title={t("Prepare an export")}
      >
        <div className="grid gap-5 sm:max-w-xl sm:grid-cols-2">
          <FormField
            label={t("From")}
            max={period.to || undefined}
            onChange={(from) => setPeriod({ ...period, from })}
            required
            type="date"
            value={period.from}
          />
          <FormField
            label={t("To")}
            min={period.from || undefined}
            onChange={(to) => setPeriod({ ...period, to })}
            required
            type="date"
            value={period.to}
          />
        </div>
        {isComplete ? (
          <Preview period={period} />
        ) : (
          <p className="text-sm text-slate-600">
            {t("Choose the first and the last day.")}
          </p>
        )}
      </SectionCard>

      <History />

      {settings ? (
        <AdminDrawer
          isOpen={isEditing}
          onClose={() => setIsEditing(false)}
          title={t("Accounts and journals")}
        >
          <AccountingSettingsForm
            onSaved={(message) => {
              setIsEditing(false);
              showToast(message);
            }}
            settings={settings}
          />
        </AdminDrawer>
      ) : null}
    </main>
  );
}

function Preview({ period }: { period: AccountingPeriod }) {
  const { formatMoney, getErrorMessage, t } = useI18n();
  const { showToast } = useToast();
  const { currentData, error, isFetching } = useGetAccountingPreviewQuery(
    period,
    { refetchOnMountOrArgChange: true },
  );
  const [create, { isLoading: isCreating }] =
    useCreateAccountingExportMutation();
  const { isLoading: isSaving, save } = useExport();
  const isBusy = isFetching || isCreating || isSaving;

  async function handleExport(format: AccountingFormat) {
    try {
      const { filename, id } = await create({ ...period, format }).unwrap();
      await save({ path: `/accounting/exports/${id}/file` }, filename);
    } catch (reason) {
      showToast(
        getErrorMessage(reason, t("Unable to export the entries.")),
        "error",
      );
    }
  }

  if (error) {
    return (
      <FormError
        message={getErrorMessage(error, t("Unable to prepare the entries."))}
      />
    );
  }

  if (!currentData) {
    return (
      <p className="text-sm text-slate-600">{t("Preparing the entries...")}</p>
    );
  }

  if (currentData.entries === 0) {
    return (
      <>
        <p className="text-sm text-slate-600">
          {t("Nothing to export in this period.")}
        </p>
        <Warnings preview={currentData} />
      </>
    );
  }

  const money = (value: number) => formatMoney(value, currentData.currency);
  const accounts = currentData.accounts.map((account) => {
    const label = ACCOUNT_LABELS[account.label];
    return { ...account, label: label ? t(label) : account.label };
  });

  return (
    <>
      <p className="text-sm font-medium text-slate-800">
        {t("{count} balanced entry|{count} balanced entries", {
          count: currentData.entries,
        })}
      </p>
      <DataTable
        caption={t("Totals by account")}
        columns={[
          { label: t("Account number") },
          { label: t("Name") },
          { label: t("Debit"), isNumber: true },
          { label: t("Credit"), isNumber: true },
          { label: t("Balance"), isNumber: true },
        ]}
        footer={[
          t("Total"),
          "",
          money(currentData.total),
          money(currentData.total),
          money(0),
        ]}
        rows={accounts.map(({ account, credit, debit, label }) => ({
          key: account,
          cells: [
            account,
            label,
            money(debit),
            money(credit),
            money(debit - credit),
          ],
        }))}
      />
      <Warnings preview={currentData} />
      <LastExport lastExport={currentData.lastExport} />
      <div className="flex flex-wrap gap-3">
        <button
          className="rounded-xl bg-slate-950 px-4 py-3 text-sm font-medium text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60"
          disabled={isBusy}
          onClick={() => handleExport("FEC")}
          type="button"
        >
          {t("Export for the accounting software")}
        </button>
        <button
          className={secondaryClassName}
          disabled={isBusy}
          onClick={() => handleExport("CSV")}
          type="button"
        >
          {t("Export for a spreadsheet")}
        </button>
      </div>
    </>
  );
}

/** What the figures leave out: never silently. */
function Warnings({ preview }: { preview: AccountingPreview }) {
  const { t } = useI18n();
  const messages = [
    preview.otherCurrencies > 0 &&
      t(
        "{count} document or payment in another currency is left out.|{count} documents or payments in another currency are left out.",
        { count: preview.otherCurrencies },
      ),
    preview.unknownFees > 0 &&
      t(
        "The fee of {count} online payment is not known yet: it is counted without it.|The fees of {count} online payments are not known yet: they are counted without them.",
        { count: preview.unknownFees },
      ),
    preview.paidWithoutPayment > 0 &&
      t(
        "{count} invoice was marked as paid without a payment: the money received is missing here.|{count} invoices were marked as paid without a payment: the money received is missing here.",
        { count: preview.paidWithoutPayment },
      ),
  ].filter((message) => message !== false);

  return messages.length > 0 ? (
    <ul className="space-y-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm leading-6 text-amber-950">
      {messages.map((message) => (
        <li key={message}>{message}</li>
      ))}
    </ul>
  ) : null;
}

function LastExport({ lastExport }: Pick<AccountingPreview, "lastExport">) {
  const { formatDateTime, t } = useI18n();

  if (!lastExport) {
    return null;
  }

  const params = { date: formatDateTime(lastExport.createdAt) };

  return lastExport.isIdentical ? (
    <p className="text-sm leading-6 text-slate-600">
      {t(
        "Already exported on {date}, with the same entries. Importing both files would count everything twice.",
        params,
      )}
    </p>
  ) : (
    <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm leading-6 text-amber-950">
      {t(
        "The entries changed since the export of {date}. Tell your accountant before giving them a new file for the same period.",
        params,
      )}
    </p>
  );
}

function History() {
  const { formatDateTime, formatMoney, formatNumber, t } = useI18n();
  const { data, error, isFetching } = useGetAccountingExportsQuery(undefined, {
    refetchOnMountOrArgChange: true,
  });
  const { isLoading, save } = useExport();

  return (
    <SectionCard
      description={t(
        "The files already given, kept as they were. The latest fifty are listed.",
      )}
      isStale={Boolean(data) && isFetching}
      title={t("Previous exports")}
    >
      {error ? (
        <FormError message={t("Unable to load the previous exports.")} />
      ) : data && data.length === 0 ? (
        <p className="text-sm text-slate-600">{t("No export yet.")}</p>
      ) : (
        <DataTable
          caption={t("Previous exports")}
          columns={[
            { label: t("Period") },
            { label: t("File") },
            { label: t("Format") },
            { label: t("Entries"), isNumber: true },
            { label: t("Total"), isNumber: true },
            { label: t("Exported on") },
            { label: t("By") },
          ]}
          rows={(data ?? []).map((item) => ({
            key: item.id,
            cells: [
              <ExportPeriod item={item} key="period" />,
              <button
                aria-label={t("Download {name}", { name: item.filename })}
                className="font-medium text-[var(--color-accent)] underline-offset-2 hover:underline disabled:opacity-60"
                disabled={isLoading}
                key="file"
                onClick={() =>
                  save(
                    { path: `/accounting/exports/${item.id}/file` },
                    item.filename,
                  )
                }
                type="button"
              >
                {t("Download")}
              </button>,
              t(FORMATS[item.format]),
              formatNumber(item.entries),
              formatMoney(item.total, item.currency),
              formatDateTime(item.createdAt),
              item.createdBy?.email ?? "–",
            ],
          }))}
        />
      )}
    </SectionCard>
  );
}

function ExportPeriod({ item }: { item: AccountingExport }) {
  const { locale, t } = useI18n();
  // Days without a time zone.
  const days = new Intl.DateTimeFormat(locale, {
    dateStyle: "medium",
    timeZone: "UTC",
  });

  return t("{from} to {to}", {
    from: days.format(new Date(item.startsOn)),
    to: days.format(new Date(item.endsOn)),
  });
}

function previousMonth(): AccountingPeriod {
  const now = new Date();
  const day = (month: number, date: number) =>
    new Date(Date.UTC(now.getUTCFullYear(), month, date))
      .toISOString()
      .slice(0, 10);

  return { from: day(now.getUTCMonth() - 1, 1), to: day(now.getUTCMonth(), 0) };
}
