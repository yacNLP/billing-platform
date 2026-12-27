import { baseApi, BILLING_TAGS } from "@/store/api/base-api";

import type {
  ConfirmServiceChangeParams,
  ReplacementParams,
  ReplacementPreview,
  ResumptionPreview,
  ServiceChangeParams,
  Subscription,
  SubscriptionHistory,
  SubscriptionsListResponse,
  SubscriptionsQueryParams,
  SuspensionPreview,
} from "@/features/subscriptions/types";

export const subscriptionsApi = baseApi
  .enhanceEndpoints({
    addTagTypes: ["Analytics", "Invoices", "Subscriptions"],
  })
  .injectEndpoints({
    endpoints: (build) => ({
      getSubscriptions: build.query<
        SubscriptionsListResponse,
        SubscriptionsQueryParams | void
      >({
        query: (params) => ({
          url: "/subscriptions",
          ...(params ? { params } : {}),
        }),
        providesTags: [{ type: "Subscriptions", id: "LIST" }],
      }),
      getSubscriptionById: build.query<Subscription, number>({
        query: (id) => ({
          url: `/subscriptions/${id}`,
        }),
        providesTags: (_result, _error, id) => [{ type: "Subscriptions", id }],
      }),
      getSubscriptionHistory: build.query<SubscriptionHistory, number>({
        query: (id) => ({
          url: `/subscriptions/${id}/history`,
        }),
        providesTags: (_result, _error, id) => [{ type: "Subscriptions", id }],
      }),
      getReplacementPreview: build.query<
        ReplacementPreview,
        ReplacementParams
      >({
        query: (params) => ({
          url: "/subscriptions/replacement-preview",
          params,
        }),
        providesTags: ["Subscriptions"],
      }),
      // The previews are not tagged: once confirmed, they no longer apply.
      getSuspensionPreview: build.query<SuspensionPreview, ServiceChangeParams>(
        {
          query: ({ id, effectiveAt }) => ({
            url: `/subscriptions/${id}/suspension-preview`,
            params: { effectiveAt },
          }),
        },
      ),
      getResumptionPreview: build.query<ResumptionPreview, ServiceChangeParams>(
        {
          query: ({ id, effectiveAt }) => ({
            url: `/subscriptions/${id}/resumption-preview`,
            params: { effectiveAt },
          }),
        },
      ),
      suspendSubscription: build.mutation<
        Subscription,
        ConfirmServiceChangeParams
      >({
        query: ({ id, ...body }) => ({
          url: `/subscriptions/${id}/suspend`,
          method: "PATCH",
          body,
        }),
        invalidatesTags: BILLING_TAGS,
      }),
      resumeSubscription: build.mutation<
        Subscription,
        ConfirmServiceChangeParams
      >({
        query: ({ id, ...body }) => ({
          url: `/subscriptions/${id}/resume`,
          method: "PATCH",
          body,
        }),
        invalidatesTags: BILLING_TAGS,
      }),
      createSubscription: build.mutation<
        Subscription,
        {
          customerId: number;
          planId: number;
          startDate?: string;
          cancelAtPeriodEnd?: boolean;
          replacementConfirmation?: string;
        }
      >({
        query: (body) => ({
          url: "/subscriptions",
          method: "POST",
          body,
        }),
        invalidatesTags: BILLING_TAGS,
      }),
      cancelSubscription: build.mutation<
        Subscription,
        { id: number; cancelAtPeriodEnd?: boolean }
      >({
        query: ({ id, ...body }) => ({
          url: `/subscriptions/${id}/cancel`,
          method: "PATCH",
          body,
        }),
        invalidatesTags: BILLING_TAGS,
      }),
      keepSubscription: build.mutation<Subscription, number>({
        query: (id) => ({
          url: `/subscriptions/${id}/keep`,
          method: "PATCH",
        }),
        invalidatesTags: BILLING_TAGS,
      }),
      undoCancellation: build.mutation<Subscription, number>({
        query: (id) => ({
          url: `/subscriptions/${id}/undo-cancellation`,
          method: "PATCH",
        }),
        invalidatesTags: BILLING_TAGS,
      }),
    }),
  });

export const {
  useCancelSubscriptionMutation,
  useCreateSubscriptionMutation,
  useGetReplacementPreviewQuery,
  useGetSubscriptionByIdQuery,
  useGetSubscriptionHistoryQuery,
  useGetSubscriptionsQuery,
  useKeepSubscriptionMutation,
  useLazyGetResumptionPreviewQuery,
  useLazyGetSuspensionPreviewQuery,
  useResumeSubscriptionMutation,
  useSuspendSubscriptionMutation,
  useUndoCancellationMutation,
} = subscriptionsApi;
