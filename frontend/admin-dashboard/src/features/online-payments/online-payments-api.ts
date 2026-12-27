import type { Refund } from "@/features/invoices/types";
import type {
  AutoPay,
  PaymentAccount,
  PublicInvoice,
} from "@/features/online-payments/types";
import { baseApi, BILLING_TAGS } from "@/store/api/base-api";
import { readFile, type DownloadedFile } from "@/store/api/file-response";

export const onlinePaymentsApi = baseApi
  .enhanceEndpoints({
    addTagTypes: ["AutoPay", "PaymentAccount", "PublicInvoice"],
  })
  .injectEndpoints({
    endpoints: (build) => ({
      getPaymentAccount: build.query<PaymentAccount, void>({
        query: () => ({ url: "/payment-account" }),
        providesTags: ["PaymentAccount"],
      }),
      startOnboarding: build.mutation<{ url: string }, void>({
        query: () => ({ url: "/payment-account/onboarding", method: "POST" }),
      }),
      refreshPaymentAccount: build.mutation<PaymentAccount, void>({
        query: () => ({ url: "/payment-account/refresh", method: "POST" }),
        invalidatesTags: ["PaymentAccount"],
      }),
      disconnectPaymentAccount: build.mutation<PaymentAccount, void>({
        query: () => ({ url: "/payment-account", method: "DELETE" }),
        invalidatesTags: ["PaymentAccount"],
      }),
      getPaymentLink: build.mutation<{ url: string }, number>({
        query: (id) => ({
          url: `/invoices/${id}/payment-link`,
          method: "POST",
        }),
      }),
      renewPaymentLink: build.mutation<{ url: string }, number>({
        query: (id) => ({
          url: `/invoices/${id}/payment-link/renew`,
          method: "POST",
        }),
      }),
      createOnlineRefund: build.mutation<
        Refund,
        {
          id: number;
          body: {
            amount: number;
            paymentId: number;
            reason: string;
            remainingAfter: number;
          };
        }
      >({
        query: ({ id, body }) => ({
          url: `/invoices/${id}/online-refunds`,
          method: "POST",
          body,
        }),
        invalidatesTags: BILLING_TAGS,
      }),
      getAutoPay: build.query<AutoPay, number>({
        query: (customerId) => ({ url: `/customers/${customerId}/auto-pay` }),
        providesTags: ["AutoPay"],
      }),
      stopAutoPay: build.mutation<void, number>({
        query: (customerId) => ({
          url: `/customers/${customerId}/auto-pay`,
          method: "DELETE",
        }),
        invalidatesTags: ["AutoPay"],
      }),
      // Public: the token of the link, in the body, stands for the sign in.
      getPublicInvoice: build.query<PublicInvoice, string>({
        query: (token) => ({
          url: "/public/invoice",
          method: "POST",
          body: { token },
        }),
        providesTags: ["PublicInvoice"],
      }),
      downloadPublicInvoice: build.mutation<DownloadedFile, string>({
        query: (token) => ({
          url: "/public/invoice/pdf",
          method: "POST",
          body: { token },
          responseHandler: readFile,
        }),
      }),
      startCheckout: build.mutation<
        { url: string },
        { token: string; savesMethod: boolean }
      >({
        query: (body) => ({
          url: "/public/invoice/checkout",
          method: "POST",
          body,
        }),
      }),
      stopPublicAutoPay: build.mutation<void, string>({
        query: (token) => ({
          url: "/public/invoice/stop-auto-pay",
          method: "POST",
          body: { token },
        }),
        invalidatesTags: ["PublicInvoice"],
      }),
    }),
  });

export const {
  useCreateOnlineRefundMutation,
  useDisconnectPaymentAccountMutation,
  useDownloadPublicInvoiceMutation,
  useGetAutoPayQuery,
  useGetPaymentAccountQuery,
  useGetPaymentLinkMutation,
  useGetPublicInvoiceQuery,
  useRefreshPaymentAccountMutation,
  useRenewPaymentLinkMutation,
  useStartCheckoutMutation,
  useStartOnboardingMutation,
  useStopAutoPayMutation,
  useStopPublicAutoPayMutation,
} = onlinePaymentsApi;
