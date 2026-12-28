import { baseApi } from "@/store/api/base-api";

type WorkspaceSecurity = {
  requiresTwoFactor: boolean;
  membersWithoutTwoFactor: number;
};

type WorkspaceTerms = {
  version: string;
  accepted: { acceptedAt: string; acceptedBy: string } | null;
};

export const workspaceApi = baseApi
  .enhanceEndpoints({
    addTagTypes: ["Account", "WorkspaceSecurity", "WorkspaceTerms"],
  })
  .injectEndpoints({
    endpoints: (build) => ({
      closeWorkspace: build.mutation<
        void,
        { currentPassword: string; companyName: string }
      >({
        query: (body) => ({ url: "/workspace/close", method: "POST", body }),
      }),
      getWorkspaceTerms: build.query<WorkspaceTerms, void>({
        query: () => "/workspace/terms",
        providesTags: ["WorkspaceTerms"],
      }),
      acceptTerms: build.mutation<WorkspaceTerms, { version: string }>({
        query: (body) => ({ url: "/workspace/terms", method: "POST", body }),
        invalidatesTags: ["WorkspaceTerms"],
      }),
      getWorkspaceSecurity: build.query<WorkspaceSecurity, void>({
        query: () => "/workspace/security",
        providesTags: ["WorkspaceSecurity"],
      }),
      updateWorkspaceSecurity: build.mutation<
        WorkspaceSecurity,
        { requiresTwoFactor: boolean }
      >({
        query: (body) => ({ url: "/workspace/security", method: "PUT", body }),
        invalidatesTags: ["Account", "WorkspaceSecurity"],
      }),
    }),
  });

export const {
  useAcceptTermsMutation,
  useCloseWorkspaceMutation,
  useGetWorkspaceTermsQuery,
  useGetWorkspaceSecurityQuery,
  useUpdateWorkspaceSecurityMutation,
} = workspaceApi;
