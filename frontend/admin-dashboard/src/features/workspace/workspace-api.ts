import { baseApi } from "@/store/api/base-api";

export const workspaceApi = baseApi.injectEndpoints({
  endpoints: (build) => ({
    closeWorkspace: build.mutation<
      void,
      { currentPassword: string; companyName: string }
    >({
      query: (body) => ({ url: "/workspace/close", method: "POST", body }),
    }),
  }),
});

export const { useCloseWorkspaceMutation } = workspaceApi;
