export type AuthRole = "ADMIN" | "USER";

export type JwtPayload = {
  sub: number;
  tenantId: number;
  role: AuthRole;
  iat: number;
  exp: number;
};

export type AuthSession = {
  accessToken: string;
  userId: number;
  tenantId: number;
  role: AuthRole;
};

export type LoginRequest = {
  email: string;
  password: string;
};

export type LoginResponse = {
  accessToken: string;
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
  billingEmail?: string;
  companyName: string;
  defaultCurrency?: string;
  email: string;
  name: string;
  password: string;
};

export type InvitationPreview = {
  companyName: string;
  email: string;
  role: AuthRole;
};

export type AcceptInvitationRequest = {
  name: string;
  password: string;
  token: string;
};

export type AuthStatus = "loading" | "authenticated" | "anonymous";
