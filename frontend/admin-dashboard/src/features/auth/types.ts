import type { Locale } from "@/i18n/locale";
import type { AuthRole, Permission } from "@/features/auth/permissions";

export type { AuthRole };

export type JwtPayload = {
  sub: number;
  tenantId: number;
  role: AuthRole;
  permissions: Permission[];
  iat: number;
  exp: number;
};

export type AuthSession = {
  accessToken: string;
  userId: number;
  tenantId: number;
  role: AuthRole;
  permissions: Permission[];
};

export type LoginRequest = {
  email: string;
  password: string;
};

export type LoginResponse = {
  accessToken: string;
};

/** The password is right: a code of the phone is still expected. */
export type SecondFactorResponse = {
  secondFactorToken: string;
};

export type SecondFactorRequest = {
  secondFactorToken: string;
  code: string;
};

export type OkResponse = {
  ok: true;
};

export type ForgotPasswordRequest = {
  email: string;
};

export type ResetPasswordRequest = {
  token: string;
  password: string;
};

export type SignupRequest = {
  /** The version of the terms of service on the screen. */
  acceptedTerms: string;
  billingEmail?: string;
  /** The code of the offer to try. */
  offer?: string;
  companyName: string;
  defaultCurrency?: string;
  /** Of their emails, then of the dashboard. */
  locale: Locale;
  email: string;
  name: string;
  password: string;
};

export type InvitationPreview = {
  companyName: string;
  email: string;
  role: AuthRole;
  /** They sign in, instead of choosing a password. */
  hasAccount: boolean;
};

export type AcceptInvitationRequest = {
  locale: Locale;
  name: string;
  password: string;
  token: string;
};

export type AuthStatus = "loading" | "authenticated" | "anonymous";
