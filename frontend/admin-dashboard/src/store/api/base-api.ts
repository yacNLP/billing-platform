import {
  createApi,
  fetchBaseQuery,
  type BaseQueryApi,
  type BaseQueryFn,
  type FetchArgs,
  type FetchBaseQueryError,
} from "@reduxjs/toolkit/query/react";

import {
  clearSession,
  finishAuthBootstrap,
  setSession,
} from "@/features/auth/auth-slice";
import { DEFAULT_REDIRECT_PATH } from "@/features/auth/redirect-path";
import { buildSessionFromToken } from "@/features/auth/session";
import type { AuthSession, LoginResponse } from "@/features/auth/types";
import { env } from "@/lib/env";
import type { AppDispatch, RootState } from "@/store";

/**
 * Everything that a billing operation can change. A payment, for example, also
 * updates its invoice, its subscription, the analytics and the action center.
 */
export const BILLING_TAGS = [
  "Analytics",
  "Invoices",
  "Onboarding",
  "Payments",
  "RevenueActions",
  "Subscriptions",
] as const;

const rawBaseQuery = fetchBaseQuery({
  baseUrl: env.apiBaseUrl,
  // The session cookie, which only the API can read.
  credentials: "include",
  prepareHeaders: (headers, { getState }) => {
    const session = getSession(getState);

    if (session) {
      headers.set("authorization", `Bearer ${session.accessToken}`);
    }

    return headers;
  },
});

function getSession(getState: () => unknown): AuthSession | null {
  return (getState() as RootState).auth.session;
}

type Refresh = { session: AuthSession | null; isRefused: boolean };

/** Shared by the requests that are refused at the same time. */
let pendingRefresh: Promise<Refresh> | null = null;

function refreshSession(api: BaseQueryApi): Promise<Refresh> {
  pendingRefresh ??= (async () => {
    try {
      const { data, error } = await rawBaseQuery(
        { url: "/auth/refresh", method: "POST" },
        api,
        {},
      );

      return {
        session: data
          ? buildSessionFromToken((data as LoginResponse).accessToken)
          : null,
        isRefused: error?.status === 401,
      };
    } finally {
      pendingRefresh = null;
    }
  })();

  return pendingRefresh;
}

/**
 * The access token is short-lived: when the API refuses it, gets another one
 * from the session cookie and sends the request again. The refused request did
 * nothing.
 */
const baseQueryWithSession: BaseQueryFn<
  string | FetchArgs,
  unknown,
  FetchBaseQueryError
> = async (args, api, extraOptions) => {
  const session = getSession(api.getState);
  const result = await rawBaseQuery(args, api, extraOptions);

  if (result.error?.status !== 401 || !session) {
    return result;
  }

  const isSameUser = (other: AuthSession | null) =>
    other?.userId === session.userId && other.tenantId === session.tenantId;
  const end = () => {
    // A late answer to a previous session must not end the current one.
    if (isSameUser(getSession(api.getState))) {
      api.dispatch(clearSession());
      api.dispatch(baseApi.util.resetApiState());
    }

    return result;
  };
  const current = getSession(api.getState);

  if (!isSameUser(current)) {
    return result;
  }

  if (current?.accessToken === session.accessToken) {
    const refresh = await refreshSession(api);

    // Another tab opened another workspace: this one shows data of the previous
    // one, and its requests must not be sent again there.
    if (
      refresh.session?.userId === session.userId &&
      refresh.session.tenantId !== session.tenantId &&
      isSameUser(getSession(api.getState))
    ) {
      window.location.assign(DEFAULT_REDIRECT_PATH);
      return result;
    }

    // Another tab may have signed in as somebody else.
    if (
      refresh.isRefused ||
      (refresh.session && !isSameUser(refresh.session))
    ) {
      return end();
    }

    // The API is unreachable: the session may still be good.
    if (!refresh.session || !isSameUser(getSession(api.getState))) {
      return result;
    }

    api.dispatch(setSession(refresh.session));
  }

  const retried = await rawBaseQuery(args, api, extraOptions);

  return retried.error?.status === 401 ? end() : retried;
};

export const baseApi = createApi({
  reducerPath: "api",
  baseQuery: baseQueryWithSession,
  endpoints: () => ({}),
  tagTypes: BILLING_TAGS,
});

/** Signs in again after a reload, when the browser still has the cookie. */
export function restoreSession() {
  return async (dispatch: AppDispatch, getState: () => RootState) => {
    const { session } = await refreshSession({
      dispatch,
      getState,
      signal: new AbortController().signal,
      abort: () => undefined,
      extra: undefined,
      endpoint: "restoreSession",
      type: "mutation",
    });

    if (session && getState().auth.status === "loading") {
      dispatch(setSession(session));
    }

    dispatch(finishAuthBootstrap());
  };
}
