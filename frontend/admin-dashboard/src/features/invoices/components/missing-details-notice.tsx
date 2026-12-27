"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { useCan } from "@/features/auth/use-can";
import { useGetInvoiceRequirementsQuery } from "@/features/invoices/invoices-api";
import type { MessageKey } from "@/i18n/create-i18n";
import { useI18n } from "@/i18n/i18n";

type MissingDetailsNoticeProps = {
  /** Without a customer, only what the company lacks. */
  customer?: { id: number; name: string } | null;
};

/**
 * The API refuses an invoice without its legal mentions: says which ones, and
 * where to add them. The links open another tab, so that the form keeps what
 * was typed, and the list is read again on the way back.
 */
export function MissingDetailsNotice({ customer }: MissingDetailsNoticeProps) {
  const { t } = useI18n();
  const can = useCan();
  const { data } = useGetInvoiceRequirementsQuery(customer?.id, {
    refetchOnFocus: true,
  });

  if (!data || data.canIssue) {
    return null;
  }

  return (
    <div
      className="space-y-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm leading-6 text-amber-900"
      role="status"
    >
      <p className="font-semibold">
        {t("Details are missing: no invoice can be issued yet.")}
      </p>
      <MissingList
        details={data.missing.seller}
        href="/settings"
        isEditable={can("settings.manage")}
        link={t("Complete the settings")}
        title={t("Your company")}
      />
      {customer ? (
        <MissingList
          details={data.missing.customer}
          href={`/customers/${customer.id}`}
          isEditable={can("customers.manage")}
          link={t("Complete the customer")}
          title={customer.name}
        />
      ) : null}
    </div>
  );
}

function MissingList({
  details,
  href,
  isEditable,
  link,
  title,
}: {
  details: string[];
  href: string;
  isEditable: boolean;
  link: string;
  title: string;
}) {
  const { t } = useI18n();
  const pathname = usePathname();

  if (details.length === 0) {
    return null;
  }

  return (
    <p>
      {title} : {details.map((detail) => t(detail as MessageKey)).join(", ")}.{" "}
      {isEditable && pathname !== href ? (
        <Link className="font-semibold underline" href={href} target="_blank">
          {link}
        </Link>
      ) : null}
    </p>
  );
}
