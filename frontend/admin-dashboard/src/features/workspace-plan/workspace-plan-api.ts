import type {
  Offer,
  SupportAccess,
  WorkspacePlan,
} from "@/features/workspace-plan/types";
import { baseApi } from "@/store/api/base-api";

export const workspacePlanApi = baseApi
  .enhanceEndpoints({ addTagTypes: ["SupportAccess", "WorkspacePlan"] })
  .injectEndpoints({
    endpoints: (build) => ({
      getPublicOffers: build.query<Offer[], void>({
        query: () => "/public/offers",
      }),
      getWorkspacePlan: build.query<WorkspacePlan, void>({
        query: () => "/workspace/plan",
        providesTags: ["WorkspacePlan"],
      }),
      startPlanCheckout: build.mutation<{ url: string }, number>({
        query: (offerId) => ({
          url: "/workspace/plan/checkout",
          method: "POST",
          body: { offerId },
        }),
      }),
      openPlanPortal: build.mutation<{ url: string }, void>({
        query: () => ({ url: "/workspace/plan/portal", method: "POST" }),
      }),
      refreshWorkspacePlan: build.mutation<WorkspacePlan, void>({
        query: () => ({ url: "/workspace/plan/refresh", method: "POST" }),
        invalidatesTags: ["WorkspacePlan"],
      }),
      getSupportAccess: build.query<SupportAccess, void>({
        query: () => "/workspace/support-access",
        providesTags: ["SupportAccess"],
      }),
      grantSupportAccess: build.mutation<SupportAccess, number>({
        query: (hours) => ({
          url: "/workspace/support-access",
          method: "POST",
          body: { hours },
        }),
        invalidatesTags: ["SupportAccess"],
      }),
      revokeSupportAccess: build.mutation<void, void>({
        query: () => ({ url: "/workspace/support-access", method: "DELETE" }),
        invalidatesTags: ["SupportAccess"],
      }),
    }),
  });

export const {
  useGetPublicOffersQuery,
  useGetSupportAccessQuery,
  useGetWorkspacePlanQuery,
  useGrantSupportAccessMutation,
  useOpenPlanPortalMutation,
  useRefreshWorkspacePlanMutation,
  useRevokeSupportAccessMutation,
  useStartPlanCheckoutMutation,
} = workspacePlanApi;
