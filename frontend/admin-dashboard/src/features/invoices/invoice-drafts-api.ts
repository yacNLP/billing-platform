import type { Invoice, NewInvoiceLine } from "@/features/invoices/types";
import type { CustomerSummary } from "@/features/customers/types";
import { baseApi, BILLING_TAGS } from "@/store/api/base-api";

export type InvoiceDraftInput = {
  customerId: number;
  lines: NewInvoiceLine[];
  serviceStart: string;
  serviceEnd: string;
  /** Null: the day of the issue. */
  issuedOn: string | null;
  dueOn: string;
  terms: string;
};

export type InvoiceDraft = Omit<InvoiceDraftInput, "terms"> & {
  id: number;
  version: number;
  currency: string;
  customer: CustomerSummary;
  terms: string | null;
  totals: { amount: number };
  updatedAt: string;
};

type DraftVersion = Pick<InvoiceDraft, "id" | "version">;

/** The one-off invoices being prepared. */
export const invoiceDraftsApi = baseApi
  .enhanceEndpoints({ addTagTypes: ["InvoiceDrafts"] })
  .injectEndpoints({
    endpoints: (build) => ({
      getInvoiceDrafts: build.query<InvoiceDraft[], void>({
        query: () => "/invoice-drafts",
        providesTags: ["InvoiceDrafts"],
      }),
      saveInvoiceDraft: build.mutation<
        InvoiceDraft,
        { draft: DraftVersion | null; input: InvoiceDraftInput }
      >({
        query: ({ draft, input }) =>
          draft
            ? {
                url: `/invoice-drafts/${draft.id}`,
                method: "PUT",
                body: { ...input, version: draft.version },
              }
            : { url: "/invoice-drafts", method: "POST", body: input },
        invalidatesTags: ["InvoiceDrafts"],
      }),
      deleteInvoiceDraft: build.mutation<void, DraftVersion>({
        query: ({ id, version }) => ({
          url: `/invoice-drafts/${id}`,
          method: "DELETE",
          params: { version },
        }),
        invalidatesTags: ["InvoiceDrafts"],
      }),
      issueInvoiceDraft: build.mutation<Invoice, DraftVersion>({
        query: ({ id, version }) => ({
          url: `/invoice-drafts/${id}/issue`,
          method: "POST",
          body: { version },
        }),
        invalidatesTags: (invoice) =>
          invoice ? [...BILLING_TAGS, "InvoiceDrafts"] : [],
      }),
    }),
  });

export const {
  useDeleteInvoiceDraftMutation,
  useGetInvoiceDraftsQuery,
  useIssueInvoiceDraftMutation,
  useSaveInvoiceDraftMutation,
} = invoiceDraftsApi;
