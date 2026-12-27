"use client";

import { useState } from "react";

import {
  SearchSelect,
  type SearchSelectProps,
} from "@/components/admin/search-select";
import { useGetProductsQuery } from "@/features/products/products-api";
import type { Product } from "@/features/products/types";

/** Only the active products: nothing new is sold with the others. */
export function ProductSelect(props: SearchSelectProps<Product>) {
  const [search, setSearch] = useState<string | null>(null);
  const { data, isError, isFetching } = useGetProductsQuery(
    {
      page: 1,
      pageSize: 20,
      q: search || undefined,
      isActive: "true",
      sortBy: "name",
      order: "asc",
    },
    { skip: search === null },
  );

  return (
    <SearchSelect
      {...props}
      getLabel={({ name }) => name}
      hasError={isError}
      isFetching={isFetching}
      onSearch={setSearch}
      options={data?.data ?? []}
      total={data?.total ?? 0}
    />
  );
}
