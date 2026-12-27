import { baseApi, BILLING_TAGS } from "@/store/api/base-api";
import { readFile, type DownloadedFile } from "@/store/api/file-response";

import type {
  CreditNote,
  CreditNotePreview,
  CreditNoteRequest,
  Invoice,
  InvoiceDetails,
  InvoiceEmail,
  InvoiceRegularization,
  InvoiceRequirements,
  InvoicesListResponse,
  InvoicesQueryParams,
  NewInvoiceLine,
  Refund,
  RegularizationResolution,
  SendInvoiceEmailResult,
} from "@/features/invoices/types";

export const invoicesApi = baseApi
  .enhanceEndpoints({
    addTagTypes: [
      "Analytics",
      "InvoiceEmails",
      "InvoiceRequirements",
      "Invoices",
    ],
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
      getInvoiceById: build.query<InvoiceDetails, number>({
        query: (id) => ({
          url: `/invoices/${id}`,
        }),
        providesTags: (_result, _error, id) => [{ type: "Invoices", id }],
      }),
      getInvoiceRequirements: build.query<
        InvoiceRequirements,
        number | undefined
      >({
        query: (customerId) => ({
          url: "/invoices/requirements",
          params: customerId ? { customerId } : {},
        }),
        providesTags: ["InvoiceRequirements"],
      }),
      createInvoice: build.mutation<
        Invoice,
        {
          subscriptionId: number;
          customerId: number;
          lines: NewInvoiceLine[];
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
      sendInvoiceEmail: build.mutation<SendInvoiceEmailResult, number>({
        query: (id) => ({
          url: `/invoices/${id}/send-email`,
          method: "POST",
        }),
        invalidatesTags: ["InvoiceEmails"],
      }),
      getInvoiceEmails: build.query<InvoiceEmail[], number>({
        query: (id) => ({
          url: `/invoices/${id}/emails`,
        }),
        providesTags: ["InvoiceEmails"],
      }),
      previewCreditNote: build.query<
        CreditNotePreview,
        { id: number; body: CreditNoteRequest }
      >({
        query: ({ id, body }) => ({
          url: `/invoices/${id}/credit-notes/preview`,
          method: "POST",
          body,
        }),
        providesTags: (_result, _error, { id }) => [{ type: "Invoices", id }],
      }),
      createCreditNote: build.mutation<
        CreditNote,
        {
          id: number;
          body: CreditNoteRequest & { reason: string; remainingAfter: number };
        }
      >({
        query: ({ id, body }) => ({
          url: `/invoices/${id}/credit-notes`,
          method: "POST",
          body,
        }),
        invalidatesTags: BILLING_TAGS,
      }),
      createRefund: build.mutation<
        Refund,
        {
          id: number;
          body: {
            amount: number;
            refundedAt: string;
            reason: string;
            reference?: string;
            remainingAfter: number;
          };
        }
      >({
        query: ({ id, body }) => ({
          url: `/invoices/${id}/refunds`,
          method: "POST",
          body,
        }),
        invalidatesTags: BILLING_TAGS,
      }),
      cancelRefund: build.mutation<
        Refund,
        { invoiceId: number; id: number; reason: string }
      >({
        query: ({ invoiceId, id, reason }) => ({
          url: `/invoices/${invoiceId}/refunds/${id}/cancel`,
          method: "PATCH",
          body: { reason },
        }),
        invalidatesTags: BILLING_TAGS,
      }),
      downloadPdf: build.mutation<DownloadedFile, string>({
        query: (url) => ({ url, responseHandler: readFile }),
      }),
    }),
  });

export const {
  useCancelRefundMutation,
  useCreateCreditNoteMutation,
  useCreateInvoiceMutation,
  useCreateRefundMutation,
  useDownloadPdfMutation,
  useGetInvoiceByIdQuery,
  useGetInvoiceEmailsQuery,
  useGetInvoiceRegularizationsQuery,
  useGetInvoiceRequirementsQuery,
  useGetInvoicesQuery,
  useMarkInvoiceOverdueMutation,
  useMarkInvoicePaidMutation,
  useMarkInvoiceVoidMutation,
  usePreviewCreditNoteQuery,
  useResolveInvoiceRegularizationMutation,
  useSendInvoiceEmailMutation,
} = invoicesApi;
