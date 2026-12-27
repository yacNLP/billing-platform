import { baseApi, BILLING_TAGS } from "@/store/api/base-api";

import type {
  Payment,
  PaymentsListResponse,
  PaymentsQueryParams,
  PaymentStatus,
} from "@/features/payments/types";

export const paymentsApi = baseApi
  .enhanceEndpoints({
    addTagTypes: ["Analytics", "Payments", "Invoices"],
  })
  .injectEndpoints({
    endpoints: (build) => ({
      getPayments: build.query<PaymentsListResponse, PaymentsQueryParams | void>({
        query: (params) => ({
          url: "/payments",
          ...(params ? { params } : {}),
        }),
        providesTags: [{ type: "Payments", id: "LIST" }],
      }),
      getPaymentById: build.query<Payment, number>({
        query: (id) => ({
          url: `/payments/${id}`,
        }),
        providesTags: (_result, _error, id) => [{ type: "Payments", id }],
      }),
      createPayment: build.mutation<
        Payment,
        {
          invoiceId: number;
          amount: number;
          currency: string;
          status: PaymentStatus;
          paidAt?: string;
          failureReason?: string;
          provider?: string;
          providerReference?: string;
          /** What the customer owes after it. */
          remainingAfter?: number;
        }
      >({
        query: (body) => ({
          url: "/payments",
          method: "POST",
          body,
        }),
        invalidatesTags: BILLING_TAGS,
      }),
      cancelPayment: build.mutation<Payment, { id: number; reason: string }>({
        query: ({ id, reason }) => ({
          url: `/payments/${id}/cancel`,
          method: "PATCH",
          body: { reason },
        }),
        invalidatesTags: BILLING_TAGS,
      }),
    }),
  });

export const {
  useCancelPaymentMutation,
  useCreatePaymentMutation,
  useGetPaymentByIdQuery,
  useGetPaymentsQuery,
} = paymentsApi;
