import type { LoginResponse } from "@/features/auth/types";
import type {
  JournalEntry,
  Page,
  PlatformOffer,
  PlatformOverview,
  PlatformWorkspace,
  PlatformWorkspaceDetails,
  SaveOfferRequest,
  SetPlanRequest,
  WorkspaceStatusFilter,
} from "@/features/platform/types";
import { baseApi } from "@/store/api/base-api";

/** The internal administration, for the staff of RevenueOps. */
export const platformApi = baseApi
  .enhanceEndpoints({
    addTagTypes: ["PlatformActions", "PlatformOffers", "PlatformWorkspaces"],
  })
  .injectEndpoints({
    endpoints: (build) => ({
      getPlatformOverview: build.query<PlatformOverview, void>({
        query: () => "/platform/overview",
        providesTags: ["PlatformWorkspaces"],
      }),
      getPlatformWorkspaces: build.query<
        Page<PlatformWorkspace>,
        { page: number; search?: string; status?: WorkspaceStatusFilter }
      >({
        query: (params) => ({ url: "/platform/workspaces", params }),
        providesTags: ["PlatformWorkspaces"],
      }),
      getPlatformWorkspace: build.query<PlatformWorkspaceDetails, number>({
        query: (id) => `/platform/workspaces/${id}`,
        providesTags: ["PlatformWorkspaces"],
      }),
      setPlatformPlan: build.mutation<
        void,
        { id: number; body: SetPlanRequest }
      >({
        query: ({ id, body }) => ({
          url: `/platform/workspaces/${id}/plan`,
          method: "PUT",
          body,
        }),
        invalidatesTags: ["PlatformActions", "PlatformWorkspaces"],
      }),
      syncPlatformPlan: build.mutation<void, number>({
        query: (id) => ({
          url: `/platform/workspaces/${id}/plan/sync`,
          method: "POST",
        }),
        invalidatesTags: ["PlatformActions", "PlatformWorkspaces"],
      }),
      reopenWorkspace: build.mutation<void, { id: number; reason: string }>({
        query: ({ id, reason }) => ({
          url: `/platform/workspaces/${id}/reopen`,
          method: "POST",
          body: { reason },
        }),
        invalidatesTags: ["PlatformActions", "PlatformWorkspaces"],
      }),
      enterWorkspace: build.mutation<
        LoginResponse,
        { id: number; reason: string }
      >({
        query: ({ id, reason }) => ({
          url: `/platform/workspaces/${id}/support-session`,
          method: "POST",
          body: { reason },
        }),
      }),
      leaveWorkspace: build.mutation<LoginResponse, void>({
        query: () => ({
          url: "/platform/support-session/leave",
          method: "POST",
        }),
      }),
      getPlatformOffers: build.query<PlatformOffer[], void>({
        query: () => "/platform/offers",
        providesTags: ["PlatformOffers"],
      }),
      saveOffer: build.mutation<
        PlatformOffer,
        { id?: number; body: SaveOfferRequest }
      >({
        query: ({ id, body }) => ({
          url: id ? `/platform/offers/${id}` : "/platform/offers",
          method: id ? "PUT" : "POST",
          body,
        }),
        invalidatesTags: ["PlatformActions", "PlatformOffers"],
      }),
      getPlatformActions: build.query<Page<JournalEntry>, { page: number }>({
        query: (params) => ({ url: "/platform/actions", params }),
        providesTags: ["PlatformActions"],
      }),
    }),
  });

export const {
  useEnterWorkspaceMutation,
  useGetPlatformActionsQuery,
  useGetPlatformOffersQuery,
  useGetPlatformWorkspaceQuery,
  useGetPlatformOverviewQuery,
  useGetPlatformWorkspacesQuery,
  useLeaveWorkspaceMutation,
  useReopenWorkspaceMutation,
  useSaveOfferMutation,
  useSetPlatformPlanMutation,
  useSyncPlatformPlanMutation,
} = platformApi;
