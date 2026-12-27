import { baseApi } from "@/store/api/base-api";

type WorkspaceSecurity = {
  requiresTwoFactor: boolean;
  membersWithoutTwoFactor: number;
};

export const workspaceApi = baseApi
  .enhanceEndpoints({ addTagTypes: ["Account", "WorkspaceSecurity"] })
  .injectEndpoints({
    endpoints: (build) => ({
      closeWorkspace: build.mutation<
        void,
        { currentPassword: string; companyName: string }
      >({
        query: (body) => ({ url: "/workspace/close", method: "POST", body }),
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
  useCloseWorkspaceMutation,
  useGetWorkspaceSecurityQuery,
  useUpdateWorkspaceSecurityMutation,
} = workspaceApi;
