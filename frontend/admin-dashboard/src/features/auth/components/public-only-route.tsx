"use client";

import type { PropsWithChildren } from "react";
import { useEffect } from "react";
import { useRouter } from "next/navigation";

import {
  selectAuthSession,
  selectAuthStatus,
} from "@/features/auth/selectors";
import { DEFAULT_REDIRECT_PATH } from "@/features/auth/redirect-path";
import { isSessionValid } from "@/features/auth/session";
import { endSession } from "@/features/auth/auth-actions";
import { useAppDispatch, useAppSelector } from "@/store/hooks";

type PublicOnlyRouteProps = PropsWithChildren<{
  redirectPath?: string;
}>;

export function PublicOnlyRoute({
  children,
  redirectPath = DEFAULT_REDIRECT_PATH,
}: PublicOnlyRouteProps) {
  const dispatch = useAppDispatch();
  const router = useRouter();
  const status = useAppSelector(selectAuthStatus);
  const session = useAppSelector(selectAuthSession);

  useEffect(() => {
    if (status === "loading") {
      return;
    }

    if (session && !isSessionValid(session)) {
      endSession(dispatch, session);
      return;
    }

    if (session && isSessionValid(session)) {
      router.replace(redirectPath);
    }
  }, [dispatch, redirectPath, router, session, status]);

  if (status === "loading") {
    return null;
  }

  return <>{children}</>;
}
