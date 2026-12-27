"use client";

import Link from "next/link";

import { FormError, SubmitButton } from "@/components/admin/form-field";
import { useFormSubmit } from "@/components/admin/use-form-submit";
import {
  useGetAccountQuery,
  useJoinWorkspaceMutation,
} from "@/features/account/account-api";
import { endSession } from "@/features/auth/auth-actions";
import { useLogoutMutation } from "@/features/auth/auth-api";
import { AuthCard } from "@/features/auth/components/auth-card";
import { roleLabels } from "@/features/auth/permissions";
import { selectAuthStatus } from "@/features/auth/selectors";
import type { InvitationPreview } from "@/features/auth/types";
import { useOpenSession } from "@/features/auth/use-open-session";
import { useI18n } from "@/i18n/i18n";
import { useAppDispatch, useAppSelector } from "@/store/hooks";

type JoinWithAccountProps = {
  invitation: InvitationPreview;
  onJoined: () => void;
  token: string;
};

/** For somebody who already uses RevenueOps: they add a company to theirs. */
export function JoinWithAccount({
  invitation,
  onJoined,
  token,
}: JoinWithAccountProps) {
  const { t } = useI18n();
  const dispatch = useAppDispatch();
  const openSession = useOpenSession();
  const status = useAppSelector(selectAuthStatus);
  const { data: account, isError } = useGetAccountQuery(undefined, {
    skip: status !== "authenticated",
  });
  const [join, { isLoading }] = useJoinWorkspaceMutation();
  const [logout, { isLoading: isLeaving }] = useLogoutMutation();
  const joining = useFormSubmit(
    async () => {
      const { accessToken } = await join({ token }).unwrap();
      return accessToken;
    },
    (accessToken) => {
      onJoined();
      openSession(accessToken);
    },
  );
  const leaving = useFormSubmit(
    async () => {
      await logout().unwrap();
      return "";
    },
    () => endSession(dispatch),
  );

  return (
    <AuthCard
      description={t(roleLabels[invitation.role].description)}
      title={t("Join {companyName}", { companyName: invitation.companyName })}
    >
      {status === "anonymous" ? (
        <>
          <p className="text-sm leading-6 text-slate-700">
            {t(
              "You already have an account with {email}. Sign in to add this company to it.",
              { email: invitation.email },
            )}
          </p>
          <Link
            className="inline-block rounded-xl bg-slate-950 px-4 py-3 text-sm font-medium text-white transition hover:bg-slate-800"
            href={`/login?next=${encodeURIComponent(`/accept-invitation?token=${encodeURIComponent(token)}`)}`}
          >
            {t("Sign in")}
          </Link>
        </>
      ) : !account ? (
        <p className="text-sm text-slate-600">
          {isError ? t("Unable to load your account.") : t("Loading...")}
        </p>
      ) : account.email === invitation.email ? (
        <form className="space-y-5" onSubmit={joining.handleSubmit}>
          <p className="text-sm leading-6 text-slate-700">
            {t(
              "This company is added to your account, {email}. You then go from one to the other without signing in again.",
              { email: account.email },
            )}
          </p>
          <FormError message={joining.errorMessage} />
          <SubmitButton isLoading={isLoading}>
            {t("Join the workspace")}
          </SubmitButton>
        </form>
      ) : (
        <form className="space-y-5" onSubmit={leaving.handleSubmit}>
          <p className="text-sm leading-6 text-slate-700">
            {t(
              "This invitation is for {email}, and you are signed in as {current}.",
              { current: account.email, email: invitation.email },
            )}
          </p>
          <FormError message={leaving.errorMessage} />
          <SubmitButton isLoading={isLeaving}>
            {t("Sign in with the other account")}
          </SubmitButton>
        </form>
      )}
    </AuthCard>
  );
}
