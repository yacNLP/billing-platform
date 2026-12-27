"use client";

import { clearSession, setSession } from "@/features/auth/auth-slice";
import type { AuthSession } from "@/features/auth/types";
import type { AppDispatch } from "@/store";
import { baseApi } from "@/store/api/base-api";

/** Opens a session, without the data that the previous user loaded. */
export function applyAuthenticatedSession(
  dispatch: AppDispatch,
  session: AuthSession,
): void {
  dispatch(baseApi.util.resetApiState());
  dispatch(setSession(session));
}

export function endSession(dispatch: AppDispatch): void {
  dispatch(clearSession());
  dispatch(baseApi.util.resetApiState());
}
