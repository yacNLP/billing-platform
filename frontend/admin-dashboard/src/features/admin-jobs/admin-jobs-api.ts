import { baseApi, BILLING_TAGS } from "@/store/api/base-api";

import type {
  BillingPreview,
  JobName,
  JobRun,
  JobRunsQueryParams,
  JobRunsResponse,
} from "@/features/admin-jobs/types";

export const adminJobsApi = baseApi
  .enhanceEndpoints({
    addTagTypes: ["Analytics", "Invoices", "JobRuns", "Subscriptions"],
  })
  .injectEndpoints({
    endpoints: (build) => ({
      runJob: build.mutation<
        JobRun,
        { job: JobName; catchUpConfirmation?: string }
      >({
        query: ({ job, catchUpConfirmation }) => ({
          url: `/admin/jobs/${job}`,
          method: "POST",
          ...(catchUpConfirmation ? { body: { catchUpConfirmation } } : {}),
        }),
        invalidatesTags: [...BILLING_TAGS, "JobRuns"],
      }),
      getJobRuns: build.query<JobRunsResponse, JobRunsQueryParams>({
        query: (params) => ({ url: "/admin/jobs/runs", params }),
        providesTags: ["JobRuns"],
      }),
      getRenewalPreview: build.query<BillingPreview, void>({
        query: () => ({
          url: "/admin/jobs/renew-due-subscriptions/preview",
        }),
      }),
    }),
  });

export const {
  useGetJobRunsQuery,
  useGetRenewalPreviewQuery,
  useRunJobMutation,
} = adminJobsApi;
