"use client";

import { useRouter } from "next/navigation";

import { applyAuthenticatedSession } from "@/features/auth/auth-actions";
import { buildSessionFromToken } from "@/features/auth/session";
import { useAppDispatch } from "@/store/hooks";

/** Goes on in the workspace of a new token, from its first page. */
export function useOpenSession(): (accessToken: string, path?: string) => void {
  const dispatch = useAppDispatch();
  const router = useRouter();

  return (accessToken, path = "/dashboard") => {
    const session = buildSessionFromToken(accessToken);
    // First: the page of the previous workspace must not load with the new one.
    router.push(path);

    if (session) {
      applyAuthenticatedSession(dispatch, session);
    }
  };
}
