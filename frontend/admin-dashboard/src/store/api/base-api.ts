import {
  createApi,
  fetchBaseQuery,
  type BaseQueryFn,
  type FetchArgs,
  type FetchBaseQueryError,
} from "@reduxjs/toolkit/query/react";

import { forgetAccessToken } from "@/features/auth/auth-storage";
import { clearSession } from "@/features/auth/auth-slice";
import { env } from "@/lib/env";
import type { RootState } from "@/store";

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

function getAccessToken(state: RootState): string | null {
  // Not read from the storage, where another tab may have put the token of
  // another workspace.
  return state.auth.session?.accessToken ?? null;
}

const rawBaseQuery = fetchBaseQuery({
  baseUrl: env.apiBaseUrl,
  prepareHeaders: (headers, { getState }) => {
    const accessToken = getAccessToken(getState() as RootState);

    if (accessToken) {
      headers.set("authorization", `Bearer ${accessToken}`);
    }

    return headers;
  },
});

/** Ends the session when the API rejects its token (expired or revoked). */
const baseQueryWithSession: BaseQueryFn<
  string | FetchArgs,
  unknown,
  FetchBaseQueryError
> = async (args, api, extraOptions) => {
  const accessToken = getAccessToken(api.getState() as RootState);
  const result = await rawBaseQuery(args, api, extraOptions);

  // A late answer to a previous session must not end the current one.
  const isCurrentSession =
    accessToken !== null &&
    accessToken === getAccessToken(api.getState() as RootState);

  if (result.error?.status === 401 && isCurrentSession) {
    forgetAccessToken(accessToken);
    api.dispatch(clearSession());
    api.dispatch(baseApi.util.resetApiState());
  }

  return result;
};

export const baseApi = createApi({
  reducerPath: "api",
  baseQuery: baseQueryWithSession,
  endpoints: () => ({}),
  tagTypes: BILLING_TAGS,
});
