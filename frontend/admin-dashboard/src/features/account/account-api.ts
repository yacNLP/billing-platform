import type {
  Account,
  MyWorkspace,
  PasswordAndCode,
  UserSession,
} from "@/features/account/types";
import type { Locale } from "@/i18n/locale";
import type { LoginResponse } from "@/features/auth/types";
import { baseApi } from "@/store/api/base-api";

export const accountApi = baseApi
  .enhanceEndpoints({ addTagTypes: ["Account", "MyWorkspaces", "Sessions"] })
  .injectEndpoints({
    endpoints: (build) => ({
      getAccount: build.query<Account, void>({
        query: () => "/account",
        providesTags: ["Account"],
      }),
      updateAccount: build.mutation<Account, { name: string; locale: Locale }>({
        query: (body) => ({ url: "/account", method: "PATCH", body }),
        invalidatesTags: ["Account"],
      }),
      changePassword: build.mutation<
        LoginResponse,
        { currentPassword: string; newPassword: string }
      >({
        query: (body) => ({ url: "/account/password", method: "POST", body }),
      }),
      changeEmail: build.mutation<
        Account,
        { currentPassword: string; email: string }
      >({
        query: (body) => ({ url: "/account/email", method: "POST", body }),
        invalidatesTags: ["Account"],
      }),
      resendVerification: build.mutation<void, void>({
        query: () => ({ url: "/account/email/verification", method: "POST" }),
      }),
      getSessions: build.query<UserSession[], void>({
        query: () => "/account/sessions",
        providesTags: ["Sessions"],
      }),
      revokeSession: build.mutation<void, number>({
        query: (id) => ({ url: `/account/sessions/${id}`, method: "DELETE" }),
        invalidatesTags: ["Sessions"],
      }),
      revokeOtherSessions: build.mutation<void, void>({
        query: () => ({ url: "/account/sessions/others", method: "DELETE" }),
        invalidatesTags: ["Sessions"],
      }),
      startTwoFactor: build.mutation<
        { secret: string; url: string },
        { currentPassword: string }
      >({
        query: (body) => ({
          url: "/account/two-factor/setup",
          method: "POST",
          body,
        }),
      }),
      // Refreshes nothing: the recovery codes are still to be read. The page
      // that asks for the second factor would otherwise go away with them.
      confirmTwoFactor: build.mutation<
        { recoveryCodes: string[] },
        { code: string }
      >({
        query: (body) => ({
          url: "/account/two-factor/confirm",
          method: "POST",
          body,
        }),
      }),
      renewRecoveryCodes: build.mutation<
        { recoveryCodes: string[] },
        PasswordAndCode
      >({
        query: (body) => ({
          url: "/account/two-factor/recovery-codes",
          method: "POST",
          body,
        }),
        invalidatesTags: ["Account"],
      }),
      disableTwoFactor: build.mutation<void, PasswordAndCode>({
        query: (body) => ({
          url: "/account/two-factor/disable",
          method: "POST",
          body,
        }),
        invalidatesTags: ["Account"],
      }),
      getMyWorkspaces: build.query<MyWorkspace[], void>({
        query: () => "/account/workspaces",
        providesTags: ["MyWorkspaces"],
      }),
      openWorkspace: build.mutation<LoginResponse, number>({
        query: (id) => ({
          url: `/account/workspaces/${id}/open`,
          method: "POST",
        }),
      }),
      createWorkspace: build.mutation<
        LoginResponse,
        {
          acceptedTerms: string;
          companyName: string;
          defaultCurrency: string;
        }
      >({
        query: (body) => ({ url: "/account/workspaces", method: "POST", body }),
      }),
      joinWorkspace: build.mutation<LoginResponse, { token: string }>({
        query: (body) => ({
          url: "/account/invitations/accept",
          method: "POST",
          body,
        }),
      }),
    }),
  });

export const {
  useChangeEmailMutation,
  useChangePasswordMutation,
  useConfirmTwoFactorMutation,
  useCreateWorkspaceMutation,
  useDisableTwoFactorMutation,
  useGetAccountQuery,
  useGetMyWorkspacesQuery,
  useGetSessionsQuery,
  useJoinWorkspaceMutation,
  useOpenWorkspaceMutation,
  useRenewRecoveryCodesMutation,
  useResendVerificationMutation,
  useRevokeOtherSessionsMutation,
  useRevokeSessionMutation,
  useStartTwoFactorMutation,
  useUpdateAccountMutation,
} = accountApi;
