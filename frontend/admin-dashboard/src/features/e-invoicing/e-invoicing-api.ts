import type {
  EInvoice,
  EInvoiceRef,
  EInvoicing,
  EInvoicingAccountInput,
} from "@/features/e-invoicing/types";
import { baseApi } from "@/store/api/base-api";
import { readFile, type DownloadedFile } from "@/store/api/file-response";

const urlOf = ({ kind, id }: EInvoiceRef) => `/e-invoicing/${kind}/${id}`;

export const eInvoicingApi = baseApi
  .enhanceEndpoints({ addTagTypes: ["EInvoicing"] })
  .injectEndpoints({
    endpoints: (build) => ({
      getEInvoicing: build.query<EInvoicing, void>({
        query: () => ({ url: "/e-invoicing" }),
        // The settings and the customers decide what is missing.
        keepUnusedDataFor: 0,
        providesTags: ["EInvoicing"],
      }),
      saveEInvoicingAccount: build.mutation<EInvoicing, EInvoicingAccountInput>(
        {
          query: (body) => ({
            url: "/e-invoicing/account",
            method: "PUT",
            body,
          }),
          invalidatesTags: ["EInvoicing", "RevenueActions"],
        },
      ),
      disconnectEInvoicing: build.mutation<EInvoicing, void>({
        query: () => ({ url: "/e-invoicing/account", method: "DELETE" }),
        invalidatesTags: ["EInvoicing", "RevenueActions"],
      }),
      syncEInvoicing: build.mutation<{ failed: number }, void>({
        query: () => ({ url: "/e-invoicing/sync", method: "POST" }),
        // Also after a failure: a part may have gone.
        invalidatesTags: ["EInvoicing", "RevenueActions"],
      }),
      getEInvoice: build.query<EInvoice, EInvoiceRef>({
        query: (ref) => ({ url: urlOf(ref) }),
        keepUnusedDataFor: 0,
        providesTags: ["EInvoicing", "Invoices"],
      }),
      sendEInvoice: build.mutation<EInvoice, EInvoiceRef>({
        query: (ref) => ({ url: `${urlOf(ref)}/send`, method: "POST" }),
        invalidatesTags: ["EInvoicing", "RevenueActions"],
      }),
      retryEInvoicePayments: build.mutation<EInvoice, number>({
        query: (id) => ({
          url: `/e-invoicing/invoices/${id}/payments/retry`,
          method: "POST",
        }),
        invalidatesTags: ["EInvoicing", "RevenueActions"],
      }),
      downloadEInvoice: build.mutation<DownloadedFile, EInvoiceRef>({
        query: (ref) => ({
          url: `${urlOf(ref)}/xml`,
          responseHandler: readFile,
        }),
      }),
    }),
  });

export const {
  useDisconnectEInvoicingMutation,
  useDownloadEInvoiceMutation,
  useGetEInvoiceQuery,
  useGetEInvoicingQuery,
  useRetryEInvoicePaymentsMutation,
  useSaveEInvoicingAccountMutation,
  useSendEInvoiceMutation,
  useSyncEInvoicingMutation,
} = eInvoicingApi;
