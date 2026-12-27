import type { UnknownAction } from "@reduxjs/toolkit";
import {
  createApi,
  fetchBaseQuery,
  type BaseQueryFn,
  type FetchArgs,
  type FetchBaseQueryError,
} from "@reduxjs/toolkit/query/react";

import type {
  PortalAddress,
  PortalInvoice,
  PortalInvoiceDetails,
  PortalMovement,
  PortalOverview,
  PortalPage,
  PortalSubscription,
} from "@/features/portal/types";
import type { Locale } from "@/i18n/locale";
import { env } from "@/lib/env";
import { readFile, type DownloadedFile } from "@/store/api/file-response";

const rawBaseQuery = fetchBaseQuery({
  baseUrl: `${env.apiBaseUrl}/portal`,
  // The session of the customer, which only the API can read.
  credentials: "include",
});

/** Asks who is signed in again when the session has just ended. */
const baseQuery: BaseQueryFn<FetchArgs, unknown, FetchBaseQueryError> = async (
  args,
  api,
  extraOptions,
) => {
  const result = await rawBaseQuery(args, api, extraOptions);

  if (result.error?.status === 401 && api.endpoint !== "getOverview") {
    api.dispatch(portalApi.util.invalidateTags(["Overview"]));
  }

  return result;
};

/**
 * What a customer of a company can do. Apart from the API of the dashboard: a
 * browser can hold both sessions, which must never be mixed up.
 */
export const portalApi = createApi({
  reducerPath: "portal",
  baseQuery,
  tagTypes: ["Overview", "Invoices", "Subscriptions"],
  endpoints: (build) => ({
    getCompany: build.query<{ companyName: string }, string>({
      query: (key) => ({ url: `/companies/${encodeURIComponent(key)}` }),
    }),
    requestLink: build.mutation<void, { company: string; email: string }>({
      query: (body) => ({ url: "/links", method: "POST", body }),
    }),
    openSession: build.mutation<void, string>({
      query: (token) => ({ url: "/session", method: "POST", body: { token } }),
      onQueryStarted: forgetPreviousCustomer,
    }),
    closeSession: build.mutation<void, { isEverywhere: boolean }>({
      query: ({ isEverywhere }) => ({
        url: isEverywhere ? "/sessions" : "/session",
        method: "DELETE",
      }),
      onQueryStarted: forgetPreviousCustomer,
    }),
    getOverview: build.query<PortalOverview, void>({
      query: () => ({ url: "/me" }),
      providesTags: ["Overview"],
    }),
    updateProfile: build.mutation<
      PortalOverview,
      PortalAddress & { locale: Locale }
    >({
      query: (body) => ({ url: "/me", method: "PATCH", body }),
      invalidatesTags: ["Overview"],
    }),
    changePaymentMethod: build.mutation<{ url: string }, void>({
      query: () => ({ url: "/payment-method", method: "POST" }),
    }),
    removePaymentMethod: build.mutation<void, void>({
      query: () => ({ url: "/payment-method", method: "DELETE" }),
      invalidatesTags: ["Overview"],
    }),
    getSubscriptions: build.query<PortalSubscription[], void>({
      query: () => ({ url: "/subscriptions" }),
      providesTags: ["Subscriptions"],
    }),
    cancelSubscription: build.mutation<void, number>({
      query: (id) => ({ url: `/subscriptions/${id}/cancel`, method: "POST" }),
      invalidatesTags: ["Subscriptions"],
    }),
    undoCancellation: build.mutation<void, number>({
      query: (id) => ({
        url: `/subscriptions/${id}/undo-cancellation`,
        method: "POST",
      }),
      invalidatesTags: ["Subscriptions"],
    }),
    getInvoices: build.query<PortalPage<PortalInvoice>, number>({
      query: (page) => ({ url: "/invoices", params: { page } }),
      providesTags: ["Invoices"],
    }),
    getInvoice: build.query<PortalInvoiceDetails, number>({
      query: (id) => ({ url: `/invoices/${id}` }),
      providesTags: ["Invoices"],
    }),
    downloadPdf: build.mutation<
      DownloadedFile,
      { invoiceId: number; creditNoteId?: number }
    >({
      query: ({ creditNoteId, invoiceId }) => ({
        url: creditNoteId
          ? `/invoices/${invoiceId}/credit-notes/${creditNoteId}/pdf`
          : `/invoices/${invoiceId}/pdf`,
        responseHandler: readFile,
      }),
    }),
    payInvoice: build.mutation<
      { url: string },
      { id: number; savesMethod: boolean }
    >({
      query: ({ id, savesMethod }) => ({
        url: `/invoices/${id}/checkout`,
        method: "POST",
        body: { savesMethod },
      }),
    }),
    getMovements: build.query<PortalPage<PortalMovement>, number>({
      query: (page) => ({ url: "/payments", params: { page } }),
      providesTags: ["Invoices"],
    }),
  }),
});

/** Nothing of a customer stays on the screen for the next one. */
async function forgetPreviousCustomer(
  _: unknown,
  {
    dispatch,
    queryFulfilled,
  }: {
    dispatch: (action: UnknownAction) => unknown;
    queryFulfilled: Promise<unknown>;
  },
): Promise<void> {
  try {
    await queryFulfilled;
    dispatch(portalApi.util.resetApiState());
  } catch {
    // The form shows the error.
  }
}

export const {
  useCancelSubscriptionMutation,
  useChangePaymentMethodMutation,
  useCloseSessionMutation,
  useDownloadPdfMutation,
  useGetCompanyQuery,
  useGetInvoiceQuery,
  useGetInvoicesQuery,
  useGetMovementsQuery,
  useGetOverviewQuery,
  useGetSubscriptionsQuery,
  useOpenSessionMutation,
  usePayInvoiceMutation,
  useRemovePaymentMethodMutation,
  useRequestLinkMutation,
  useUndoCancellationMutation,
  useUpdateProfileMutation,
} = portalApi;
