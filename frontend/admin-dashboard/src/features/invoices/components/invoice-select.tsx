"use client";

import { useState } from "react";

import { useI18n } from "@/i18n/i18n";
import {
  SearchSelect,
  type SearchSelectProps,
} from "@/components/admin/search-select";
import { useGetInvoicesQuery } from "@/features/invoices/invoices-api";
import type { Invoice, InvoicesQueryParams } from "@/features/invoices/types";

type InvoiceSelectProps = SearchSelectProps<Invoice> &
  Pick<InvoicesQueryParams, "status">;

export function InvoiceSelect({ status, ...props }: InvoiceSelectProps) {
  const { formatMoney } = useI18n();
  const [search, setSearch] = useState<string | null>(null);
  const { data, isError, isFetching } = useGetInvoicesQuery(
    { page: 1, pageSize: 20, search: search || undefined, status },
    { skip: search === null },
  );

  return (
    <SearchSelect
      {...props}
      getLabel={(invoice) =>
        `${invoice.invoiceNumber} · ${invoice.customer.name} · ${
          invoice.status
        } · ${formatMoney(invoice.amountDue, invoice.currency)}`
      }
      hasError={isError}
      isFetching={isFetching}
      onSearch={setSearch}
      options={data?.data ?? []}
      total={data?.total ?? 0}
    />
  );
}
