"use client";

import { createContext, useContext, type ReactNode } from "react";

import { useToast } from "@/components/admin/toast-provider";
import { useDownloadPdfMutation } from "@/features/portal/portal-api";
import type { PortalOverview } from "@/features/portal/types";
import { useI18n } from "@/i18n/i18n";
import { saveFile } from "@/store/api/file-response";

export const PortalContext = createContext<PortalOverview | null>(null);

/** The signed in customer. The pages are only shown once they are known. */
export function usePortal(): PortalOverview & { path: string } {
  const overview = useContext(PortalContext);

  if (!overview) {
    throw new Error("usePortal must be used inside PortalShell");
  }

  return { ...overview, path: `/portal/${overview.company.key}` };
}

export const portalLinkClassName =
  "text-sm font-medium text-[var(--color-accent)] underline underline-offset-4 disabled:opacity-60";
export const portalButtonClassName =
  "rounded-xl border border-[var(--color-border)] bg-white px-4 py-3 text-sm font-medium text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60";

export function PortalSection({
  action,
  children,
  title,
}: {
  action?: ReactNode;
  children: ReactNode;
  title: string;
}) {
  return (
    <section className="min-w-0 space-y-5 rounded-[1.5rem] border border-[var(--color-border)] bg-white p-5 shadow-[0_18px_50px_rgba(15,23,42,0.06)] sm:p-7">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="break-words text-xl font-semibold tracking-tight text-slate-950">
          {title}
        </h2>
        {action}
      </div>
      {children}
    </section>
  );
}

/** While something loads, or when it is missing. */
export function PortalMessage({ children }: { children: string }) {
  return (
    <p className="text-sm leading-6 text-slate-600" role="status">
      {children}
    </p>
  );
}

const TONES = {
  neutral: "border-slate-200 bg-slate-100 text-slate-700",
  good: "border-emerald-200 bg-emerald-50 text-emerald-800",
  warning: "border-amber-200 bg-amber-50 text-amber-800",
  bad: "border-red-200 bg-red-50 text-red-700",
};

export type Tone = keyof typeof TONES;

export function Badge({ children, tone }: { children: string; tone: Tone }) {
  return (
    <span
      className={`inline-flex shrink-0 rounded-full border px-3 py-1 text-xs font-medium ${TONES[tone]}`}
    >
      {children}
    </span>
  );
}

export function DetailRow({
  label,
  value,
}: {
  label: string;
  value: ReactNode;
}) {
  return (
    <div className="flex items-start justify-between gap-4 px-4 py-3">
      <dt className="text-sm text-slate-600">{label}</dt>
      <dd className="min-w-0 break-words text-right text-sm font-semibold text-slate-950">
        {value}
      </dd>
    </div>
  );
}

export function DetailRows({ children }: { children: ReactNode }) {
  return (
    <dl className="divide-y divide-[var(--color-border)] rounded-[1.25rem] border border-[var(--color-border)]">
      {children}
    </dl>
  );
}

export function PdfButton({
  creditNoteId,
  invoiceId,
  label,
  number,
}: {
  creditNoteId?: number;
  invoiceId: number;
  label?: string;
  number: string;
}) {
  const { getErrorMessage, t } = useI18n();
  const { showToast } = useToast();
  const [download, { isLoading }] = useDownloadPdfMutation();

  return (
    <button
      aria-label={label ?? t("Download {number}", { number })}
      className={portalLinkClassName}
      disabled={isLoading}
      onClick={async () => {
        try {
          saveFile(
            await download({ creditNoteId, invoiceId }).unwrap(),
            `${number}.pdf`,
          );
        } catch (error) {
          showToast(
            getErrorMessage(error, t("Unable to download the file.")),
            "error",
          );
        }
      }}
      type="button"
    >
      {isLoading ? t("Downloading...") : (label ?? "PDF")}
    </button>
  );
}
