import { baseApi, BILLING_TAGS } from "@/store/api/base-api";

import type { BillingPreview, JobSummary } from "@/features/admin-jobs/types";

export const adminJobsApi = baseApi
  .enhanceEndpoints({
    addTagTypes: ["Analytics", "Invoices", "Subscriptions"],
  })
  .injectEndpoints({
    endpoints: (build) => ({
      runMarkOverdueInvoicesJob: build.mutation<JobSummary, void>({
        query: () => ({
          url: "/admin/jobs/mark-overdue-invoices",
          method: "POST",
        }),
        invalidatesTags: BILLING_TAGS,
      }),
      runUpdatePastDueSubscriptionsJob: build.mutation<JobSummary, void>({
        query: () => ({
          url: "/admin/jobs/update-past-due-subscriptions",
          method: "POST",
        }),
        invalidatesTags: BILLING_TAGS,
      }),
      runExpireEndedSubscriptionsJob: build.mutation<JobSummary, void>({
        query: () => ({
          url: "/admin/jobs/expire-ended-subscriptions",
          method: "POST",
        }),
        invalidatesTags: BILLING_TAGS,
      }),
      getRenewalPreview: build.query<BillingPreview, void>({
        query: () => ({
          url: "/admin/jobs/renew-due-subscriptions/preview",
        }),
      }),
      runRenewDueSubscriptionsJob: build.mutation<
        JobSummary,
        { catchUpConfirmation?: string }
      >({
        query: (body) => ({
          url: "/admin/jobs/renew-due-subscriptions",
          method: "POST",
          body,
        }),
        invalidatesTags: BILLING_TAGS,
      }),
      runGenerateDueInvoicesJob: build.mutation<JobSummary, void>({
        query: () => ({
          url: "/admin/jobs/generate-due-invoices",
          method: "POST",
        }),
        invalidatesTags: BILLING_TAGS,
      }),
    }),
  });

export const {
  useGetRenewalPreviewQuery,
  useRunExpireEndedSubscriptionsJobMutation,
  useRunGenerateDueInvoicesJobMutation,
  useRunMarkOverdueInvoicesJobMutation,
  useRunRenewDueSubscriptionsJobMutation,
  useRunUpdatePastDueSubscriptionsJobMutation,
} = adminJobsApi;
