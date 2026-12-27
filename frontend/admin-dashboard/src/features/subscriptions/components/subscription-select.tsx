"use client";

import { useState } from "react";

import { useI18n } from "@/i18n/i18n";
import {
  SearchSelect,
  type SearchSelectProps,
} from "@/components/admin/search-select";
import { formatSubscriptionPricing } from "@/features/subscriptions/pricing";
import { useGetSubscriptionsQuery } from "@/features/subscriptions/subscriptions-api";
import type {
  Subscription,
  SubscriptionsQueryParams,
} from "@/features/subscriptions/types";

type SubscriptionSelectProps = SearchSelectProps<Subscription> &
  Pick<SubscriptionsQueryParams, "status">;

export function SubscriptionSelect({
  status,
  ...props
}: SubscriptionSelectProps) {
  const i18n = useI18n();
  const [search, setSearch] = useState<string | null>(null);
  const { data, isError, isFetching } = useGetSubscriptionsQuery(
    { page: 1, pageSize: 20, search: search || undefined, status },
    { skip: search === null },
  );

  return (
    <SearchSelect
      {...props}
      getLabel={(subscription) =>
        `#${subscription.id} · ${subscription.customer.name} · ${
          subscription.plan.name
        } · ${formatSubscriptionPricing(subscription, i18n)}`
      }
      hasError={isError}
      isFetching={isFetching}
      onSearch={setSearch}
      options={data?.data ?? []}
      total={data?.total ?? 0}
    />
  );
}
