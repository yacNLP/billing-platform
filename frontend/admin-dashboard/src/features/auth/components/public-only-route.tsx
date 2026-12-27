"use client";

import type { PropsWithChildren } from "react";
import { useEffect } from "react";
import { useRouter } from "next/navigation";

import { LocaleSwitch } from "@/i18n/locale-switch";
import { DEFAULT_REDIRECT_PATH } from "@/features/auth/redirect-path";
import { selectAuthStatus } from "@/features/auth/selectors";
import { useAppSelector } from "@/store/hooks";

type PublicOnlyRouteProps = PropsWithChildren<{
  redirectPath?: string;
}>;

export function PublicOnlyRoute({
  children,
  redirectPath = DEFAULT_REDIRECT_PATH,
}: PublicOnlyRouteProps) {
  const router = useRouter();
  const status = useAppSelector(selectAuthStatus);

  useEffect(() => {
    if (status === "authenticated") {
      router.replace(redirectPath);
    }
  }, [redirectPath, router, status]);

  // Shown at once, as the API can take long to answer. The fields wait until it
  // is known whether a session is already open.
  return (
    <fieldset className="contents" disabled={status === "loading"}>
      <LocaleSwitch />
      {children}
    </fieldset>
  );
}
