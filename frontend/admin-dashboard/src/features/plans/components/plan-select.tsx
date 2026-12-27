"use client";

import { useState } from "react";

import { useI18n } from "@/i18n/i18n";
import {
  SearchSelect,
  type SearchSelectProps,
} from "@/components/admin/search-select";
import { formatPricing } from "@/features/plans/pricing";
import { useGetPlansQuery } from "@/features/plans/plans-api";
import type { Plan } from "@/features/plans/types";

type PlanSelectProps = SearchSelectProps<Plan> & {
  productId?: number;
  isActiveOnly?: boolean;
};

export function PlanSelect({
  isActiveOnly = false,
  productId,
  ...props
}: PlanSelectProps) {
  const i18n = useI18n();
  const [search, setSearch] = useState<string | null>(null);
  const { data, isError, isFetching } = useGetPlansQuery(
    {
      page: 1,
      pageSize: 20,
      search: search || undefined,
      productId,
      active: isActiveOnly ? "true" : undefined,
      sort: "name",
      order: "asc",
    },
    { skip: search === null },
  );

  return (
    <SearchSelect
      {...props}
      getLabel={(plan) =>
        `${plan.name} · ${plan.code} · ${formatPricing(plan, i18n)}`
      }
      hasError={isError}
      isFetching={isFetching}
      onSearch={setSearch}
      options={data?.data ?? []}
      total={data?.total ?? 0}
    />
  );
}
