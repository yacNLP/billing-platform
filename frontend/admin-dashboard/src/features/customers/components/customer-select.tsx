"use client";

import { useState } from "react";

import {
  SearchSelect,
  type SearchSelectProps,
} from "@/components/admin/search-select";
import { useGetCustomersQuery } from "@/features/customers/customers-api";
import type { CustomerSummary } from "@/features/customers/types";

export function CustomerSelect(props: SearchSelectProps<CustomerSummary>) {
  const [search, setSearch] = useState<string | null>(null);
  const { data, isError, isFetching } = useGetCustomersQuery(
    {
      page: 1,
      pageSize: 20,
      search: search || undefined,
      sortBy: "name",
      order: "asc",
    },
    { skip: search === null },
  );

  return (
    <SearchSelect
      {...props}
      getLabel={({ email, name }) => `${name} · ${email}`}
      hasError={isError}
      isFetching={isFetching}
      onSearch={setSearch}
      options={data?.data ?? []}
      total={data?.total ?? 0}
    />
  );
}
