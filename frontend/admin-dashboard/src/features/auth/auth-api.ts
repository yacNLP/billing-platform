import { baseApi } from "@/store/api/base-api";
import type {
  AcceptInvitationRequest,
  ForgotPasswordRequest,
  InvitationPreview,
  LoginRequest,
  LoginResponse,
  OkResponse,
  ResetPasswordRequest,
  SecondFactorRequest,
  SecondFactorResponse,
  SignupRequest,
} from "@/features/auth/types";

export const authApi = baseApi.injectEndpoints({
  endpoints: (build) => ({
    login: build.mutation<LoginResponse | SecondFactorResponse, LoginRequest>({
      query: (body) => ({
        url: "/auth/login",
        method: "POST",
        body,
      }),
    }),
    confirmSecondFactor: build.mutation<LoginResponse, SecondFactorRequest>({
      query: (body) => ({
        url: "/auth/login/second-factor",
        method: "POST",
        body,
      }),
    }),
    signup: build.mutation<LoginResponse, SignupRequest>({
      query: (body) => ({
        url: "/auth/signup",
        method: "POST",
        body,
      }),
    }),
    forgotPassword: build.mutation<OkResponse, ForgotPasswordRequest>({
      query: (body) => ({
        url: "/auth/forgot-password",
        method: "POST",
        body,
      }),
    }),
    resetPassword: build.mutation<OkResponse, ResetPasswordRequest>({
      query: (body) => ({
        url: "/auth/reset-password",
        method: "POST",
        body,
      }),
    }),
    logout: build.mutation<void, void>({
      query: () => ({
        url: "/auth/logout",
        method: "POST",
      }),
    }),
    verifyEmail: build.mutation<OkResponse, { token: string }>({
      query: (body) => ({
        url: "/auth/verify-email",
        method: "POST",
        body,
      }),
    }),
    getInvitation: build.query<InvitationPreview, string>({
      query: (token) => ({
        url: "/auth/invitations/preview",
        method: "POST",
        body: { token },
      }),
    }),
    acceptInvitation: build.mutation<LoginResponse, AcceptInvitationRequest>({
      query: (body) => ({
        url: "/auth/invitations/accept",
        method: "POST",
        body,
      }),
    }),
  }),
});

export const {
  useAcceptInvitationMutation,
  useConfirmSecondFactorMutation,
  useForgotPasswordMutation,
  useGetInvitationQuery,
  useLoginMutation,
  useLogoutMutation,
  useResetPasswordMutation,
  useSignupMutation,
  useVerifyEmailMutation,
} = authApi;
