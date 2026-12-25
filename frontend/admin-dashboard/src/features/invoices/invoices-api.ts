import { baseApi, BILLING_TAGS } from "@/store/api/base-api";

import type {
  Invoice,
  InvoiceRegularization,
  InvoicesListResponse,
  InvoicesQueryParams,
  RegularizationResolution,
} from "@/features/invoices/types";

export const invoicesApi = baseApi
  .enhanceEndpoints({
    addTagTypes: ["Analytics", "Invoices"],
  })
  .injectEndpoints({
    endpoints: (build) => ({
      getInvoices: build.query<
        InvoicesListResponse,
        InvoicesQueryParams | void
      >({
        query: (params) => ({
          url: "/invoices",
          ...(params ? { params } : {}),
        }),
        providesTags: [{ type: "Invoices", id: "LIST" }],
      }),
      getInvoiceById: build.query<Invoice, number>({
        query: (id) => ({
          url: `/invoices/${id}`,
        }),
        providesTags: (_result, _error, id) => [{ type: "Invoices", id }],
      }),
      createInvoice: build.mutation<
        Invoice,
        {
          subscriptionId: number;
          customerId: number;
          amountDue: number;
          currency?: string;
          periodStart: string;
          periodEnd: string;
          issuedAt?: string;
          dueAt: string;
        }
      >({
        query: (body) => ({
          url: "/invoices",
          method: "POST",
          body,
        }),
        invalidatesTags: BILLING_TAGS,
      }),
      getInvoiceRegularizations: build.query<InvoiceRegularization[], number>({
        query: (id) => ({
          url: `/invoices/${id}/regularizations`,
        }),
        providesTags: (_result, _error, id) => [{ type: "Invoices", id }],
      }),
      resolveInvoiceRegularization: build.mutation<
        Invoice,
        { id: number; resolution: RegularizationResolution; note: string }
      >({
        query: ({ id, ...body }) => ({
          url: `/invoices/${id}/regularization`,
          method: "PATCH",
          body,
        }),
        invalidatesTags: BILLING_TAGS,
      }),
      markInvoicePaid: build.mutation<Invoice, number>({
        query: (id) => ({
          url: `/invoices/${id}/paid`,
          method: "PATCH",
        }),
        invalidatesTags: BILLING_TAGS,
      }),
      markInvoiceVoid: build.mutation<Invoice, number>({
        query: (id) => ({
          url: `/invoices/${id}/void`,
          method: "PATCH",
        }),
        invalidatesTags: BILLING_TAGS,
      }),
      markInvoiceOverdue: build.mutation<Invoice, number>({
        query: (id) => ({
          url: `/invoices/${id}/overdue`,
          method: "PATCH",
        }),
        invalidatesTags: BILLING_TAGS,
      }),
      sendInvoiceEmail: build.mutation<
        { sent: boolean; provider: "noop" | "resend"; recipient: string },
        number
      >({
        query: (id) => ({
          url: `/invoices/${id}/send-email`,
          method: "POST",
        }),
      }),
    }),
  });

export const {
  useCreateInvoiceMutation,
  useGetInvoiceByIdQuery,
  useGetInvoiceRegularizationsQuery,
  useGetInvoicesQuery,
  useMarkInvoiceOverdueMutation,
  useMarkInvoicePaidMutation,
  useMarkInvoiceVoidMutation,
  useResolveInvoiceRegularizationMutation,
  useSendInvoiceEmailMutation,
} = invoicesApi;
