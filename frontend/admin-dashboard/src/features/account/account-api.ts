import type { Account, UserSession } from "@/features/account/types";
import type { Locale } from "@/i18n/locale";
import type { LoginResponse } from "@/features/auth/types";
import { baseApi } from "@/store/api/base-api";

export const accountApi = baseApi
  .enhanceEndpoints({ addTagTypes: ["Account", "Sessions"] })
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
    }),
  });

export const {
  useChangeEmailMutation,
  useChangePasswordMutation,
  useGetAccountQuery,
  useGetSessionsQuery,
  useResendVerificationMutation,
  useRevokeOtherSessionsMutation,
  useRevokeSessionMutation,
  useUpdateAccountMutation,
} = accountApi;
